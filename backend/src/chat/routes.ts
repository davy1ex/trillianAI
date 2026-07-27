import { Router } from 'express'
import { handleLmStudioChat, streamLmStudioChat, setSSEHeaders } from './providers/lmstudio'
import { handleOpenRouterChat, streamOpenRouterChat } from './providers/openrouter'
import * as conversationStore from '../entities/conversation/store'
import * as messageStore from '../entities/message/store'
import { getSettings } from '../entities/settings/store'
import { searchDuckDuckGo } from '../tools/search'
import { scrapeUrls } from '../tools/scrape'
import { formatContext } from '../tools/rag'
import * as sandbox from '../sandbox/manager'

function ts() {
  return new Date().toLocaleTimeString('ru-RU', { hour12: false })
}

function elapsed(start: number) {
  return `+${(Date.now() - start).toFixed(0).padStart(4, ' ')}ms`
}

const router = Router()

const PLAN_GENERATION_PROMPT = `You are a task planning assistant. Break down the user's request into a sequence of clear, actionable steps that an AI assistant would follow.

Rules:
- Return ONLY a JSON array of objects with a "description" field
- Each description must be concise (5-15 words)
- List 2-5 steps maximum
- Steps must be sequential and logical
- No markdown, no explanations, ONLY valid JSON

Example:
[{"description": "Search for relevant information"}, {"description": "Analyze and extract key facts"}, {"description": "Formulate the final answer"}]`

interface PlanTask {
  description: string
}

async function generatePlan(
  prompt: string,
  historyMessages: { role: string; content: string }[],
  systemPrompt: string | undefined,
  settings: { provider: string; baseUrl: string; modelName: string },
): Promise<PlanTask[]> {
  try {
    const messages: { role: string; content: string }[] = [
      { role: 'system', content: PLAN_GENERATION_PROMPT },
    ]
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
    messages.push(...historyMessages)
    messages.push({ role: 'user', content: prompt })

    let url: string
    let headers: Record<string, string>
    let body: string

    if (settings.provider === 'openrouter') {
      const apiKey = process.env.OPENROUTER_API_KEY
      if (!apiKey) return []
      url = 'https://openrouter.ai/api/v1/chat/completions'
      headers = { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
      body = JSON.stringify({
        model: settings.modelName || 'openai/gpt-4o-mini',
        messages,
        stream: false,
      })
    } else {
      const apiBase = settings.baseUrl || 'http://localhost:1234'
      url = `${apiBase}/v1/chat/completions`
      headers = { 'Content-Type': 'application/json' }
      body = JSON.stringify({
        model: settings.modelName || 'qwen/qwen3.5-9b',
        messages,
        stream: false,
      })
    }

    const resp = await fetch(url, { method: 'POST', headers, body })
    if (!resp.ok) return []

    const data = await resp.json() as any
    const content = data.choices?.[0]?.message?.content?.trim()
    if (!content) return []

    const jsonStr = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim()
    const tasks = JSON.parse(jsonStr)
    if (Array.isArray(tasks)) {
      return tasks
        .map((t: any) => ({ description: String(t.description || t.task || t.step || '') }))
        .filter(t => t.description.length > 0)
        .slice(0, 5)
    }
    return []
  } catch (err) {
    console.log(`[${ts()}] generatePlan error: ${err}`)
    return []
  }
}

function fallbackPlan(toolName: string, args: Record<string, any>): PlanTask[] {
  switch (toolName) {
    case 'web_search':
      return [
        { description: `Search for: "${args.query}"` },
        { description: 'Extract and analyze relevant content' },
        { description: 'Rank context with embeddings' },
        { description: 'Generate answer with citations' },
      ]
    case 'file_write':
      return [
        { description: `Write file "${args.path || 'document'}"` },
        { description: 'Confirm the result' },
      ]
    case 'file_read':
      return [
        { description: `Read file "${args.path}"` },
        { description: 'Present the content' },
      ]
    case 'file_edit':
      return [
        { description: `Edit file "${args.path}"` },
        { description: 'Confirm the change' },
      ]
    case 'file_delete':
      return [
        { description: `Delete file "${args.path}"` },
        { description: 'Confirm deletion' },
      ]
    case 'file_list':
      return [
        { description: 'List files in sandbox' },
        { description: 'Present the file list' },
      ]
    default:
      return [
        { description: `Execute ${toolName}` },
        { description: 'Generate response' },
      ]
  }
}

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
]

interface DetectedTool {
  name: string
  args: Record<string, any>
}

async function detectToolCall(
  prompt: string,
  historyMessages: { role: string; content: string }[],
  systemPrompt: string | undefined,
  settings: { provider: string; baseUrl: string; modelName: string },
): Promise<DetectedTool | null> {
  try {
    const messages: { role: string; content: string }[] = []
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
    messages.push(...historyMessages)
    messages.push({ role: 'user', content: prompt })

    let url: string
    let headers: Record<string, string>
    let body: string

    if (settings.provider === 'openrouter') {
      const apiKey = process.env.OPENROUTER_API_KEY
      if (!apiKey) return null
      url = 'https://openrouter.ai/api/v1/chat/completions'
      headers = { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
      body = JSON.stringify({
        model: settings.modelName || 'openai/gpt-4o-mini',
        messages,
        tools: TOOL_DEFINITIONS,
        stream: false,
      })
    } else {
      const apiBase = settings.baseUrl || 'http://localhost:1234'
      url = `${apiBase}/v1/chat/completions`
      headers = { 'Content-Type': 'application/json' }
      body = JSON.stringify({
        model: settings.modelName || 'qwen/qwen3.5-9b',
        messages,
        tools: TOOL_DEFINITIONS,
        stream: false,
      })
    }

    const resp = await fetch(url, { method: 'POST', headers, body })
    if (!resp.ok) return null

    const data = await resp.json() as any
    const choice = data.choices?.[0]

    if (choice?.finish_reason === 'tool_calls') {
      const toolCall = choice.message?.tool_calls?.[0]
      if (toolCall?.function?.name && toolCall?.function?.arguments) {
        const args = JSON.parse(toolCall.function.arguments || '{}')
        return { name: toolCall.function.name, args }
      }
    }

    return null
  } catch (err) {
    console.log(`[${ts()}] detectToolCall error: ${err}`)
    return null
  }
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

  const settings = getSettings()
  const historyMessages = conversationId
    ? messageStore.getMessages(conversationId).map(m => ({ role: m.role, content: m.content }))
    : []

  // --- Detect tool first, then decide if plan is needed ---
  const toolCall = await detectToolCall(
    prompt,
    historyMessages,
    systemPrompt ?? settings.systemPrompt,
    { provider: activeProvider, baseUrl: baseUrl || settings.baseUrl, modelName: modelName || settings.modelName },
  )

  // --- No tool path: delegate to provider (no plan) ---
  if (!toolCall) {
    console.log(`[${ts()}] ${elapsed(startTime)} → no tool, delegating to ${activeProvider}`)
    if (activeProvider === 'openrouter') {
      return handleOpenRouterChat(req, res)
    }
    return handleLmStudioChat(req, res)
  }

  // --- Tool call path ---
  console.log(`[${ts()}] ${elapsed(startTime)} → tool detected: "${toolCall.name}"`)

  const cid = conversationId ?? conversationStore.createConversation('Новый чат').id
  const toolStatus = toolCall.name === 'web_search' ? 'searching' : 'inferencing'
  const toolPayload: any = { tool: toolCall.name, status: toolStatus, ...toolCall.args }

  messageStore.addMessage(cid, 'user', prompt)
  const assistantMessage = messageStore.addMessage(cid, 'assistant', '', undefined, toolPayload)

  setSSEHeaders(res)

  // --- Shared helpers ---
  function planToContext(planTasks: PlanTask[]): string {
    if (planTasks.length === 0) return ''
    return '\n\nPlan to follow:\n' + planTasks.map((t, i) => `  ${i + 1}. ${t.description}`).join('\n')
  }
  function emitPlanUpdate(planTasks: PlanTask[], fromIndex: number) {
    for (let i = fromIndex; i < planTasks.length; i++) {
      res.write(`event: plan_update\ndata: ${JSON.stringify({ completedTaskIndex: i, status: 'completed' })}\n\n`)
    }
  }

  // --- Generate and emit plan (todo list) ---
  const plan: PlanTask[] = []
  const generated = await generatePlan(
    prompt,
    historyMessages,
    systemPrompt ?? settings.systemPrompt,
    { provider: activeProvider, baseUrl: baseUrl || settings.baseUrl, modelName: modelName || settings.modelName },
  )
  if (generated.length > 0) {
    plan.push(...generated.map(t => ({ ...t, status: 'pending' as const })))
    console.log(`[${ts()}] ${elapsed(startTime)} → plan (LLM): ${plan.map(t => t.description).join(' | ')}`)
  } else {
    const fallback = fallbackPlan(toolCall.name, toolCall.args)
    plan.push(...fallback.map(t => ({ ...t, status: 'pending' as const })))
    console.log(`[${ts()}] ${elapsed(startTime)} → plan (fallback): ${plan.map(t => t.description).join(' | ')}`)
  }
  // Replace the initial "Analyzing..." plan with the real one
  res.write(`event: plan\ndata: ${JSON.stringify({ tasks: plan })}\n\n`)

  res.write(`event: tool_call\ndata: ${JSON.stringify({ tool: toolCall.name, ...toolCall.args })}\n\n`)

  if (toolCall.name === 'web_search') {
    // --- Web search pipeline ---
    let context = ''
    try {
      const searchResults = await searchDuckDuckGo({ query: toolCall.args.query, limit: 10 })

      const results = searchResults.map(r => ({ title: r.title, url: r.url, snippet: r.snippet }))
      res.write(`event: searching_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, total: results.length, results })}\n\n`)
      res.write(`event: plan_update\ndata: ${JSON.stringify({ completedTaskIndex: 0, status: 'completed' })}\n\n`)

      const topUrls = searchResults.slice(0, 5).map(r => r.url)
      messageStore.updateToolCallStatus(cid, assistantMessage.id, 'scraping')
      res.write(`event: scraping_start\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, urls: topUrls })}\n\n`)

      const scrapeResults = await scrapeUrls(topUrls)

      const scraped = scrapeResults.filter(s => s.content && !s.error).map(s => ({ url: s.url, title: s.title, textLength: s.textLength }))
      res.write(`event: scraping_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, pages: scraped.length, results: scraped })}\n\n`)
      res.write(`event: plan_update\ndata: ${JSON.stringify({ completedTaskIndex: 1, status: 'completed' })}\n\n`)

      for (const sr of searchResults) {
        const sc = scrapeResults.find(s => s.url === sr.url)
        if (sc && sc.content) {
          sr.content = sc.content
        }
      }

      messageStore.updateToolCallStatus(cid, assistantMessage.id, 'rag')
      res.write(`event: rag_start\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, chunks: 0 })}\n\n`)

      const { context: ragContext, totalChunks, keptChunks, method } = await formatContext({ query: toolCall.args.query, results: searchResults })
      context = ragContext

      res.write(`event: rag_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, totalChunks, keptChunks, method })}\n\n`)
      res.write(`event: plan_update\ndata: ${JSON.stringify({ completedTaskIndex: 2, status: 'completed' })}\n\n`)
    } catch (err: any) {
      console.log(`[${ts()}] ${elapsed(startTime)} ✗ search pipeline error: ${err.message}`)
      res.write(`event: searching_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, total: 0, results: [] })}\n\n`)
      context = `Search results for "${toolCall.args.query}" could not be retrieved (${err.message}). Answer based on your own knowledge.`
    }

    messageStore.updateToolCallStatus(cid, assistantMessage.id, 'inferencing')
    res.write(`event: tool_result\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.args.query, status: 'inferencing' })}\n\n`)
    emitPlanUpdate(plan, 3)
    console.log(`[${ts()}] ${elapsed(startTime)} → search done, starting LLM stream`)

    try {
      const finalSystemPrompt = (systemPrompt ?? settings.systemPrompt ?? 'You are a helpful AI assistant.')
        + `\n\nUse the following web search results to answer the user's question. Always cite sources when using information from search results.\n\n${context}`
        + planToContext(plan)

      if (activeProvider === 'openrouter') {
        const contextMessages: { role: string; content: string }[] = []
        if (finalSystemPrompt) contextMessages.push({ role: 'system', content: finalSystemPrompt })
        contextMessages.push(...historyMessages)
        contextMessages.push({ role: 'user', content: prompt })
        await streamOpenRouterChat(res, contextMessages, cid, assistantMessage.id, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel)
      } else {
        await streamLmStudioChat(res, prompt, cid, assistantMessage.id, finalSystemPrompt, baseUrl || settings.baseUrl, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel, false, startTime)
      }
    } catch (error: any) {
      console.log(`[${ts()}] ${elapsed(startTime)} ✗ ERROR: ${error.message}`)
      res.write(`event: error\ndata: ${JSON.stringify({ error: error.message })}\n\n`)
      res.end()
    }
  } else {
    // --- Sandbox tool pipeline ---
    try {
      let resultContext = ''
      let eventType = ''
      let toolMeta: Record<string, unknown> = {}

      switch (toolCall.name) {
        case 'file_write': {
          const { path: fpath, content: fcontent } = toolCall.args
          if (!fpath || typeof fcontent !== 'string') throw new Error('path and content are required')
          const result = sandbox.writeFile(cid, fpath, fcontent)
          const contentPreview = fcontent.length > 100 ? fcontent.slice(0, 100) + '…' : fcontent
          toolMeta = { path: fpath, size: result.size, content: contentPreview }
          messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done', toolMeta)
          eventType = 'file_written'
          resultContext = `File "${fpath}" written (${result.size} bytes).`
          res.write(`event: file_written\ndata: ${JSON.stringify({ tool: 'file_write', ...toolMeta })}\n\n`)
          break
        }

        case 'file_read': {
          const { path: fpath } = toolCall.args
          if (!fpath) throw new Error('path is required')
          const result = sandbox.readFile(cid, fpath)
          toolMeta = { path: fpath, content: result.content, language: result.language }
          messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done', toolMeta)
          eventType = 'file_read'
          resultContext = `Content of "${fpath}" (${result.language}):\n\n\`\`\`${result.language}\n${result.content}\n\`\`\``
          res.write(`event: file_read\ndata: ${JSON.stringify({ tool: 'file_read', ...toolMeta })}\n\n`)
          break
        }

        case 'file_edit': {
          const { path: fpath, oldString, newString } = toolCall.args
          if (!fpath || !oldString || newString === undefined) throw new Error('path, oldString, and newString are required')
          const result = sandbox.editFile(cid, fpath, oldString, newString)
          toolMeta = { path: fpath, changes: result.changes }
          messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done', toolMeta)
          eventType = 'file_edited'
          resultContext = `File "${fpath}" edited (${result.changes} change).`
          res.write(`event: file_edited\ndata: ${JSON.stringify({ tool: 'file_edit', ...toolMeta })}\n\n`)
          break
        }

        case 'file_delete': {
          const { path: fpath } = toolCall.args
          if (!fpath) throw new Error('path is required')
          sandbox.deleteFile(cid, fpath)
          toolMeta = { path: fpath }
          messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done', toolMeta)
          eventType = 'file_deleted'
          resultContext = `File "${fpath}" deleted.`
          res.write(`event: file_deleted\ndata: ${JSON.stringify({ tool: 'file_delete', ...toolMeta })}\n\n`)
          break
        }

        case 'file_list': {
          const files = sandbox.listFiles(cid)
          toolMeta = { files }
          messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done', toolMeta)
          eventType = 'file_listed'
          resultContext = files.length
            ? `Files in sandbox:\n${files.map(f => `  - ${f.path} (${f.language})`).join('\n')}`
            : 'No files in sandbox.'
          res.write(`event: file_listed\ndata: ${JSON.stringify({ tool: 'file_list', ...toolMeta })}\n\n`)
          break
        }

        default:
          throw new Error(`Unknown tool: ${toolCall.name}`)
      }

      messageStore.updateToolCallStatus(cid, assistantMessage.id, 'inferencing')
      res.write(`event: tool_result\ndata: ${JSON.stringify({ tool: toolCall.name, ...toolMeta, status: 'inferencing' })}\n\n`)
      console.log(`[${ts()}] ${elapsed(startTime)} → ${eventType}, starting LLM stream`)

      const finalSystemPrompt = (systemPrompt ?? settings.systemPrompt ?? 'You are a helpful AI assistant.')
        + `\n\nThe user asked you to perform a file operation. Here is the result:\n${resultContext}\n\nAcknowledge the result and assist the user further if needed.`
        + planToContext(plan)

      if (activeProvider === 'openrouter') {
        const contextMessages: { role: string; content: string }[] = []
        if (finalSystemPrompt) contextMessages.push({ role: 'system', content: finalSystemPrompt })
        contextMessages.push(...historyMessages)
        contextMessages.push({ role: 'user', content: prompt })
        await streamOpenRouterChat(res, contextMessages, cid, assistantMessage.id, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel)
      } else {
        await streamLmStudioChat(res, prompt, cid, assistantMessage.id, finalSystemPrompt, baseUrl || settings.baseUrl, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel, false, startTime)
      }
    } catch (error: any) {
      console.log(`[${ts()}] ${elapsed(startTime)} ✗ sandbox error: ${error.message}`)
      messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done')
      res.write(`event: error\ndata: ${JSON.stringify({ error: error.message })}\n\n`)
      res.end()
    }
  }
})

export { router as chatRoutes }