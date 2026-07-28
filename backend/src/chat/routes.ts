import { Router } from 'express'
import { setSSEHeaders } from './providers/lmstudio'
import * as conversationStore from '../entities/conversation/store'
import * as messageStore from '../entities/message/store'
import { getSettings } from '../entities/settings/store'
import { searchDuckDuckGo } from '../tools/search'
import { scrapeUrls } from '../tools/scrape'
import { formatContext } from '../tools/rag'
import * as sandbox from '../sandbox/manager'
import { buildSystemPrompt, getSkill } from '../skills/manager'

function ts() {
  return new Date().toLocaleTimeString('ru-RU', { hour12: false })
}

function elapsed(start: number) {
  return `+${(Date.now() - start).toFixed(0).padStart(4, ' ')}ms`
}

function flush(res: any) {
  if (typeof res.flush === 'function') res.flush()
  else if (res.socket?.writable) res.socket.setNoDelay(true)
}

const router = Router()

const TOOL_DEFINITIONS = [
  {
    type: 'function' as const,
    function: {
      name: 'web_search',
      description: 'Search the web for current information. Use this when you need up-to-date facts, news, or data you are not confident about.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The search query in English',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'file_write',
      description: 'Create or overwrite a text file in the conversation sandbox (~/.trillian/sessions/<id>/artifacts/).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Filename (e.g. index.ts, notes.md)' },
          content: { type: 'string', description: 'Full file content' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'file_read',
      description: 'Read a text file from the conversation sandbox.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Filename to read' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'file_edit',
      description: 'Edit a file by replacing exact text (like sed). The oldString must exist in the file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Filename to edit' },
          oldString: { type: 'string', description: 'Exact text to replace' },
          newString: { type: 'string', description: 'Replacement text' },
        },
        required: ['path', 'oldString', 'newString'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'file_delete',
      description: 'Delete a file from the conversation sandbox.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Filename to delete' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'file_list',
      description: 'List all files in the conversation sandbox.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'skill_load',
      description: 'Load a skill by name to get its full instructions. Call this when a task matches a skill from Available Skills.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Skill name from Available Skills' },
        },
        required: ['name'],
      },
    },
  },
]

interface DetectedTool {
  name: string
  args: Record<string, any>
  id: string
}

interface ExecuteToolResult {
  context: string
  toolMeta?: Record<string, unknown>
}

async function executeTool(
  res: any,
  toolCall: DetectedTool,
  cid: string,
  startTime: number,
): Promise<ExecuteToolResult> {
  if (toolCall.name === 'web_search') {
    let context = ''
    try {
      const searchResults = await searchDuckDuckGo({ query: toolCall.args.query, limit: 10 })

      const results = searchResults.map(r => ({ title: r.title, url: r.url, snippet: r.snippet }))
      res.write(`event: searching_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, total: results.length, results })}\n\n`)

      const topUrls = searchResults.slice(0, 5).map(r => r.url)
      res.write(`event: scraping_start\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, urls: topUrls })}\n\n`)

      const scrapeResults = await scrapeUrls(topUrls)

      const scraped = scrapeResults.filter(s => s.content && !s.error).map(s => ({ url: s.url, title: s.title, textLength: s.textLength }))
      res.write(`event: scraping_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, pages: scraped.length, results: scraped })}\n\n`)

      for (const sr of searchResults) {
        const sc = scrapeResults.find(s => s.url === sr.url)
        if (sc && sc.content) {
          sr.content = sc.content
        }
      }

      res.write(`event: rag_start\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, chunks: 0 })}\n\n`)

      const { context: ragContext, totalChunks, keptChunks, method } = await formatContext({ query: toolCall.args.query, results: searchResults })
      context = ragContext

      res.write(`event: rag_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, totalChunks, keptChunks, method })}\n\n`)
    } catch (err: any) {
      console.log(`[${ts()}] ${elapsed(startTime)} ✗ search pipeline error: ${err.message}`)
      res.write(`event: searching_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, total: 0, results: [] })}\n\n`)
      context = `Search for "${toolCall.args.query}" failed: ${err.message}. Answer from your own knowledge.`
    }

    return { context, toolMeta: {} }
  }

  let context = ''
  let toolMeta: Record<string, unknown> = {}

  switch (toolCall.name) {
    case 'file_write': {
      const { path: fpath, content: fcontent } = toolCall.args
      if (!fpath || typeof fcontent !== 'string') throw new Error('path and content are required')
      const chunkSize = 20
      let streamedLen = 0
      for (let i = 0; i < fcontent.length; i += chunkSize) {
        const chunk = fcontent.slice(i, i + chunkSize)
        streamedLen += chunk.length
        res.write(`event: file_content\ndata: ${JSON.stringify({ id: toolCall.id, tool: 'file_write', path: fpath, content: chunk, done: false, total: fcontent.length, streamed: streamedLen })}\n\n`)
        flush(res)
        if (streamedLen < fcontent.length) await new Promise(r => setTimeout(r, 8))
      }
      const result = sandbox.writeFile(cid, fpath, fcontent)
      toolMeta = { path: fpath, size: result.size }
      context = `File "${fpath}" written (${result.size} bytes) — do NOT output this file's contents in your response, it's already saved on disk.`
      res.write(`event: file_content\ndata: ${JSON.stringify({ id: toolCall.id, tool: 'file_write', path: fpath, content: '', done: true, total: fcontent.length, streamed: fcontent.length })}\n\n`)
      flush(res)
      res.write(`event: file_written\ndata: ${JSON.stringify({ id: toolCall.id, tool: 'file_write', ...toolMeta })}\n\n`)
      break
    }

    case 'file_read': {
      const { path: fpath } = toolCall.args
      if (!fpath) throw new Error('path is required')
      const result = sandbox.readFile(cid, fpath)
      toolMeta = { path: fpath, content: result.content, language: result.language }
      context = `Content of "${fpath}" (${result.language}):\n\n\`\`\`${result.language}\n${result.content}\n\`\`\``
      res.write(`event: file_read\ndata: ${JSON.stringify({ id: toolCall.id, tool: 'file_read', ...toolMeta })}\n\n`)
      break
    }

    case 'file_edit': {
      const { path: fpath, oldString, newString } = toolCall.args
      if (!fpath || !oldString || newString === undefined) throw new Error('path, oldString, and newString are required')
      const result = sandbox.editFile(cid, fpath, oldString, newString)
      toolMeta = { path: fpath, changes: result.changes }
      context = `File "${fpath}" edited (${result.changes} change).`
      res.write(`event: file_edited\ndata: ${JSON.stringify({ id: toolCall.id, tool: 'file_edit', ...toolMeta })}\n\n`)
      break
    }

    case 'file_delete': {
      const { path: fpath } = toolCall.args
      if (!fpath) throw new Error('path is required')
      sandbox.deleteFile(cid, fpath)
      toolMeta = { path: fpath }
      context = `File "${fpath}" deleted.`
      res.write(`event: file_deleted\ndata: ${JSON.stringify({ id: toolCall.id, tool: 'file_delete', ...toolMeta })}\n\n`)
      break
    }

    case 'file_list': {
      const files = sandbox.listFiles(cid)
      toolMeta = { files }
      context = files.length
        ? `Files in sandbox:\n${files.map(f => `  - ${f.path} (${f.language})`).join('\n')}`
        : 'No files in sandbox.'
      res.write(`event: file_listed\ndata: ${JSON.stringify({ id: toolCall.id, tool: 'file_list', ...toolMeta })}\n\n`)
      break
    }

    case 'skill_load': {
      const skillName: string = toolCall.args.name
      if (!skillName) throw new Error('Skill name is required')
      const skill = getSkill(skillName)
      if (!skill) throw new Error(`Skill "${skillName}" not found`)
      context = `Loaded skill: ${skill.name}\n\n${skill.body}`
      res.write(`event: skill_activated\ndata: ${JSON.stringify({ name: skill.name, description: skill.description })}\n\n`)
      break
    }

    default:
      throw new Error(`Unknown tool: ${toolCall.name}`)
  }

  return { context, toolMeta }
}

async function streamChat(
  res: any,
  messages: any[],
  cid: string,
  assistantMessageId: string,
  settings: { provider: string; baseUrl: string; modelName: string; reasoningLevel: string },
  startTime: number,
): Promise<{ toolCalls: DetectedTool[] }> {
  const apiBase = settings.baseUrl || 'http://localhost:1234'

  let url: string
  let headers: Record<string, string>

  if (settings.provider === 'openrouter') {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is not configured')
    url = 'https://openrouter.ai/api/v1/chat/completions'
    headers = {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    }
  } else {
    url = `${apiBase}/v1/chat/completions`
    headers = { 'Content-Type': 'application/json' }
  }

  const body: Record<string, any> = {
    model: settings.modelName,
    messages,
    tools: TOOL_DEFINITIONS,
    stream: true,
    temperature: 0.3,
  }

  if (settings.reasoningLevel) {
    if (settings.provider === 'openrouter') {
      if (settings.reasoningLevel !== 'off') {
        body.reasoning = { effort: settings.reasoningLevel === 'on' ? 'medium' : settings.reasoningLevel }
      }
    } else {
      body.reasoning = settings.reasoningLevel
    }
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  if (!resp.ok) {
    const errText = await resp.text().catch(() => 'Unknown error')
    throw new Error(`API error (${resp.status}): ${errText}`)
  }

  const reader = resp.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let hadReasoning = false
  let hadContent = false
  const toolCallsAccum = new Map<number, { name: string; arguments: string; id: string }>()


  while (true) {
    if (res.destroyed) break
    const { done, value } = await reader.read()
    if (done) break

    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = line.slice(6).trim()
      if (!data || data === '[DONE]') continue

      try {
        const parsed = JSON.parse(data)
        const choice = parsed.choices?.[0]
        if (!choice) continue

        const delta = choice.delta || {}
        const finishReason = choice.finish_reason

        if (delta.reasoning_content) {
          if (!hadReasoning) {
            hadReasoning = true
            console.log(`[${ts()}] ${elapsed(startTime)}   reasoning received`)
          }
          messageStore.appendChunk(cid, assistantMessageId, '', delta.reasoning_content)
          res.write(`event: reasoning\ndata: ${JSON.stringify({ content: delta.reasoning_content })}\n\n`)
        }

        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index
            if (!toolCallsAccum.has(idx)) {
              toolCallsAccum.set(idx, { name: '', arguments: '', id: tc.id || '' })
            }
            const acc = toolCallsAccum.get(idx)!
            if (tc.id) acc.id = tc.id
            if (tc.function?.name) acc.name = tc.function.name
            if (tc.function?.arguments) acc.arguments += tc.function.arguments
          }
        }

        if (delta.content) {
          if (!hadContent) {
            hadContent = true
            console.log(`[${ts()}] ${elapsed(startTime)}   content start`)
          }
          messageStore.appendChunk(cid, assistantMessageId, delta.content, undefined)
          res.write(`event: content\ndata: ${JSON.stringify({ content: delta.content })}\n\n`)
        }

        if (finishReason === 'tool_calls') {
          const toolCalls: DetectedTool[] = []
          for (const [idx, acc] of toolCallsAccum) {
            try {
              const args = JSON.parse(acc.arguments || '{}')
              toolCalls.push({
                name: acc.name,
                args,
                id: acc.id || `call_${Date.now()}_${idx}`,
              })
            } catch { /* skip invalid */ }
          }

          if (toolCalls.length > 0) {
            messageStore.setToolCalls(cid, assistantMessageId, toolCalls.map(t => ({
              id: t.id,
              tool: t.name,
              query: '',
              status: 'inferencing',
            })))
          }

          return { toolCalls }
        }
      } catch { /* skip malformed */ }
    }
  }

  console.log(`[${ts()}] ${elapsed(startTime)}   generation done │ reasoning=${hadReasoning}`)
  return { toolCalls: [] }
}

router.post('/', async (req, res) => {
  const { prompt, conversationId, provider = 'lmstudio', systemPrompt, reasoningLevel, baseUrl, modelName } = req.body
  const startTime = Date.now()
  const activeProvider = provider === 'openrouter' ? 'openrouter' : 'lmstudio'
  const pShort = prompt?.slice(0, 60).replace(/\n/g, '\\n') ?? '?'

  console.log(`[${ts()}] ── REQUEST ── ${activeProvider} │ "${pShort}" │ model=${modelName || 'default'} reasoning=${reasoningLevel ?? 'on'}`)

  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt is required' })
  }

  setSSEHeaders(res)
  res.write(`event: thinking\ndata: ${JSON.stringify({ phase: 'loading' })}\n\n`)
  flush(res)

  const settings = getSettings()

  const sysMsg = systemPrompt ?? settings.systemPrompt ?? 'You are a helpful AI assistant.'
  const baseSysMsg = buildSystemPrompt(sysMsg, conversationId ?? '')
  let preScrapedContent = ''

  const cid = conversationId ?? conversationStore.createConversation('Новый чат').id
  messageStore.addMessage(cid, 'user', prompt)

  const urlRegex = /https?:\/\/[^\s,;)]+/g
  const urls = prompt.match(urlRegex) ?? []
  const preScrapedParts: string[] = []
  if (urls.length > 0) {
    const results = await scrapeUrls(urls.slice(0, 3))
    for (const r of results) {
      if (r.content && !r.error) {
        preScrapedParts.push(`Content from ${r.url}:\n\n${r.content.slice(0, 8000)}`)
      }
    }
    if (preScrapedParts.length > 0) {
      preScrapedContent = `\n\n## Pre-loaded content from URLs in request\n\n${preScrapedParts.join('\n\n---\n\n')}`
    }
  }

  const historyMessages = cid
    ? messageStore.getMessages(cid).map(m => ({ role: m.role, content: m.content }))
    : []

  const providerSettings = {
    provider: activeProvider,
    baseUrl: baseUrl || settings.baseUrl || 'http://localhost:1234',
    modelName: modelName || settings.modelName || (activeProvider === 'openrouter' ? 'openai/gpt-4o-mini' : 'qwen/qwen3.5-9b'),
    reasoningLevel: reasoningLevel || settings.reasoningLevel || 'on',
  }

  const MAX_TURNS = 10
  const MAX_SEARCHES = 2
  const toolCallHistory: any[] = []
  let turnCount = 0
  let searchCount = 0

  while (turnCount < MAX_TURNS) {
    turnCount++

    if (searchCount >= MAX_SEARCHES) {
      const lastMsg = toolCallHistory[toolCallHistory.length - 1]
      if (lastMsg && lastMsg.role === 'tool' && lastMsg.content && !lastMsg.content.includes('[You have already searched')) {
        lastMsg.content += '\n\n[You have already searched enough. STOP searching and answer based on what you already know.]'
      }
    }

    const messages: any[] = [
      { role: 'system', content: baseSysMsg + (turnCount === 1 && preScrapedContent ? preScrapedContent : '') },
      ...historyMessages,
      ...toolCallHistory,
    ]

    const toolNames = toolCallHistory.length === 0 ? '' : toolCallHistory
      .filter(m => m.role === 'tool')
      .map(m => m.content?.split('\n')[0])
      .filter(Boolean)
      .join(', ')

    console.log(`[${ts()}] ${elapsed(startTime)} ── TURN ${turnCount}/${MAX_TURNS} ── ${turnCount === 1 ? 'initial' : `tools: ${toolNames}`}`)

    res.write(`event: thinking\ndata: ${JSON.stringify({ phase: 'inferencing', turn: turnCount, maxTurn: MAX_TURNS })}\n\n`)
    flush(res)

    const assistantMessage = messageStore.addMessage(cid, 'assistant', '')

    const { toolCalls } = await streamChat(
      res, messages, cid, assistantMessage.id, providerSettings, startTime,
    )

    if (!toolCalls || toolCalls.length === 0) {
      console.log(`[${ts()}] ${elapsed(startTime)}   → text response`)
      break
    }

    console.log(`[${ts()}] ${elapsed(startTime)}   LLM → ${toolCalls.map(t => `${t.name}(${Object.keys(t.args).join(',')})`).join(', ')}`)

    for (const [idx, tc] of toolCalls.entries()) {
      const toolCallEntry: any = { id: tc.id, tool: tc.name, status: 'inferencing', turn: turnCount, maxTurn: MAX_TURNS }
      if (tc.name === 'file_write') toolCallEntry.path = tc.args.path
      else if (tc.name === 'web_search') { toolCallEntry.query = tc.args.query; toolCallEntry.status = 'searching'; searchCount++ }
      else Object.assign(toolCallEntry, tc.args)
      res.write(`event: tool_call\ndata: ${JSON.stringify(toolCallEntry)}\n\n`)

      const result = await executeTool(res, tc, cid, startTime)
      if (res.destroyed) return

      if (result.toolMeta) {
        messageStore.updateToolCallMeta(cid, assistantMessage.id, idx, result.toolMeta)
      }

      toolCallHistory.push({
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
        }],
      })
      toolCallHistory.push({
        role: 'tool',
        content: result.context,
        tool_call_id: tc.id,
      })

      res.write(`event: tool_result\ndata: ${JSON.stringify({ id: tc.id, tool: tc.name, status: 'done' })}\n\n`)
    }

    messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done')
  }

  if (turnCount >= MAX_TURNS) {
    console.log(`[${ts()}] ${elapsed(startTime)} ✗ max turns (${MAX_TURNS}) reached`)
    res.write(`event: error\ndata: ${JSON.stringify({ error: `Reached maximum of ${MAX_TURNS} turns` })}\n\n`)
    res.end()
    return
  }

  console.log(`[${ts()}] ${elapsed(startTime)} → done`)
  res.write(`event: done\ndata: ${JSON.stringify({ conversationId: cid })}\n\n`)
  res.end()
})

export { router as chatRoutes }
