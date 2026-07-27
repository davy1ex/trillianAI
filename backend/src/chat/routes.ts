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

function flush(res: any) {
  if (typeof res.flush === 'function') res.flush()
  else if (res.socket?.writable) res.socket.setNoDelay(true)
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

const ROUTER_PROMPT = `You are a precise tool router for the Trillian AI assistant. Your job is to decide the next action: call a tool or respond directly.

Rules:
- Call a tool when you need info (web_search) or to create/read/edit files (file_write/read/edit/delete/list)
- If user asks to write code, create a file — call file_write, do NOT output code in your response
- If user asks a simple factual question you know, respond directly
- Be decisive. Never explain your decision, just make it.
- Do NOT start writing code or long text in your response — either call a tool or keep it short`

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
  id: string
}

async function detectToolCall(
  messages: any[],
  settings: { provider: string; baseUrl: string; modelName: string },
): Promise<DetectedTool[]> {
  try {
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
        tools: TOOL_DEFINITIONS,
        temperature: 0.3,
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
        temperature: 0.3,
        stream: false,
      })
    }

    const resp = await fetch(url, { method: 'POST', headers, body })
    if (!resp.ok) return []

    const data = await resp.json() as any
    const choice = data.choices?.[0]

    if (choice?.finish_reason === 'tool_calls' && choice.message?.tool_calls?.length > 0) {
      const tools: DetectedTool[] = []
      for (const tc of choice.message.tool_calls) {
        if (tc?.function?.name && tc?.function?.arguments) {
          const args = JSON.parse(tc.function.arguments || '{}')
          tools.push({ name: tc.function.name, args, id: tc.id || `call_${Date.now()}_${tools.length}` })
        }
      }
      return tools
    }

    return []
  } catch (err) {
    console.log(`[${ts()}] detectToolCall error: ${err}`)
    return []
  }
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

  // --- Sandbox tools ---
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

    default:
      throw new Error(`Unknown tool: ${toolCall.name}`)
  }

  return { context, toolMeta }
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
  const historyMessages = conversationId
    ? messageStore.getMessages(conversationId).map(m => ({ role: m.role, content: m.content }))
    : []

  // --- First decision: tool or no tool? ---
  const routerMessages: any[] = []
  const sysMsg = systemPrompt ?? settings.systemPrompt ?? 'You are a helpful AI assistant.'
  routerMessages.push({ role: 'system', content: ROUTER_PROMPT + '\n\n' + sysMsg })
  routerMessages.push(...historyMessages)
  routerMessages.push({ role: 'user', content: prompt })

  res.write(`event: thinking\ndata: ${JSON.stringify({ phase: 'deciding' })}\n\n`)
  flush(res)
  const firstTools = await detectToolCall(
    routerMessages,
    { provider: activeProvider, baseUrl: baseUrl || settings.baseUrl, modelName: modelName || settings.modelName },
  )

  // --- No tool path: delegate to provider (no plan, no loop) ---
  if (firstTools.length === 0) {
    console.log(`[${ts()}] ${elapsed(startTime)} → no tool needed, delegating to ${activeProvider}`)
    if (activeProvider === 'openrouter') {
      return handleOpenRouterChat(req, res)
    }
    return handleLmStudioChat(req, res)
  }

  // --- Tool call path: agent loop ---
  console.log(`[${ts()}] ${elapsed(startTime)} → ${firstTools.length} tool(s) detected: "${firstTools[0].name}" ${firstTools.length > 1 ? `+${firstTools.length - 1} more` : ''}`)

  const cid = conversationId ?? conversationStore.createConversation('Новый чат').id
  messageStore.addMessage(cid, 'user', prompt)

  // Generate plan only for multi-tool or non-search tasks
  const plan: PlanTask[] = []
  const needsPlan = firstTools.length > 1 || !firstTools.some(t => t.name === 'web_search')
  if (needsPlan) {
    res.write(`event: thinking\ndata: ${JSON.stringify({ phase: 'planning' })}\n\n`)
    flush(res)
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
      const fallback = fallbackPlan(firstTools[0].name, firstTools[0].args)
      plan.push(...fallback.map(t => ({ ...t, status: 'pending' as const })))
      console.log(`[${ts()}] ${elapsed(startTime)} → plan (fallback): ${plan.map(t => t.description).join(' | ')}`)
    }
    res.write(`event: plan\ndata: ${JSON.stringify({ tasks: plan })}\n\n`)
    flush(res)
  }

  // --- Agent loop ---
  const MAX_TURNS = 10
  const toolCallHistory: any[] = []
  let turnCount = 0
  let planIndex = 0
  let accumulatedContext = ''
  let currentTools: DetectedTool[] = firstTools

  while (turnCount < MAX_TURNS && currentTools.length > 0) {
    turnCount++
    const turnStart = Date.now()
    const toolNames = currentTools.map(t => `${t.name}(${Object.keys(t.args).join(',')})`).join(', ')
    console.log(`[${ts()}] ${elapsed(startTime)} ── TURN ${turnCount}/${MAX_TURNS} ── ${currentTools.length} tool(s) ──────────────────────`)
    console.log(`[${ts()}] ${elapsed(startTime)}   LLM → ${toolNames}`)

    // Build tool calls list for persistence
    const toolCallEntries: any[] = currentTools.map((t, i) => {
      const entry: any = { id: t.id, tool: t.name, status: 'inferencing', turn: turnCount, maxTurn: MAX_TURNS }
      if (t.name === 'file_write') {
        entry.path = t.args.path
      } else if (t.name === 'web_search') {
        entry.query = t.args.query
        entry.status = 'searching'
      } else {
        Object.assign(entry, t.args)
      }
      return entry
    })
    const assistantMessage = messageStore.addMessage(cid, 'assistant', '', undefined, toolCallEntries)

    // Emit tool_call SSE for each tool (without content payload for file_write)
    for (const t of currentTools) {
      const meta: any = { id: t.id, tool: t.name, turn: turnCount, maxTurn: MAX_TURNS, status: 'inferencing' }
      if (t.name === 'file_write') {
        meta.path = t.args.path
      } else if (t.name === 'web_search') {
        meta.query = t.args.query
        meta.status = 'searching'
      } else {
        Object.assign(meta, t.args)
      }
      res.write(`event: tool_call\ndata: ${JSON.stringify(meta)}\n\n`)
    }

    // Execute each tool in sequence
    for (const [toolIdx, t] of currentTools.entries()) {
      if (res.destroyed) {
        console.log(`[${ts()}] ${elapsed(startTime)} ✗ client disconnected during turn ${turnCount}`)
        return
      }

      const result = await executeTool(res, t, cid, startTime)
      if (res.destroyed) return

      if (result.context) {
        accumulatedContext += (accumulatedContext ? '\n\n' : '') + result.context
      }

      // Store result metadata for persistence in this tool's entry
      if (result.toolMeta) {
        messageStore.updateToolCallMeta(cid, assistantMessage.id, toolIdx, result.toolMeta)
      }

      // Save to toolCallHistory for next LLM turn
      toolCallHistory.push({
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: t.id,
          type: 'function',
          function: { name: t.name, arguments: JSON.stringify(t.args) },
        }],
      })
      toolCallHistory.push({
        role: 'tool',
        content: result.context,
        tool_call_id: t.id,
      })
    }

    // Update UI: mark all tool call statuses to done
    messageStore.updateToolCallStatus(cid, assistantMessage.id, 'done')
    for (const t of currentTools) {
      const meta: any = { id: t.id, tool: t.name, status: 'done' }
      if (t.name === 'file_write') {
        meta.path = t.args.path
      } else if (t.name === 'web_search') {
        meta.query = t.args.query
      } else {
        Object.assign(meta, t.args)
      }
      res.write(`event: tool_result\ndata: ${JSON.stringify(meta)}\n\n`)
    }

    // Mark as many plan tasks as tools executed in this turn
    const tasksToComplete = Math.min(currentTools.length, plan.length - planIndex)
    for (let i = 0; i < tasksToComplete; i++) {
      res.write(`event: plan_update\ndata: ${JSON.stringify({ completedTaskIndex: planIndex + i, status: 'completed' })}\n\n`)
    }
    planIndex += tasksToComplete

    const turnDuration = Date.now() - turnStart
    console.log(`[${ts()}] ${elapsed(startTime)}   → ${toolNames} done (${turnDuration}ms)`)

    // --- Detect next action (only if we might continue) ---
    if (turnCount < MAX_TURNS) {
      const remainingTasks = plan.slice(planIndex).map(t => t.description)
      const remindRemaining = planIndex < plan.length

      const nextMessages: any[] = []
      nextMessages.push({ role: 'system', content: ROUTER_PROMPT + '\n\n' + sysMsg })
      nextMessages.push(...historyMessages)
      nextMessages.push(...toolCallHistory)
      if (remindRemaining) {
        nextMessages.push({ role: 'user', content: `You still need to complete: ${remainingTasks.join(', ')}. Continue working.` })
      }

      currentTools = await detectToolCall(
        nextMessages,
        { provider: activeProvider, baseUrl: baseUrl || settings.baseUrl, modelName: modelName || settings.modelName },
      )

      if (remindRemaining && currentTools.length === 0) {
        const retryMessages: any[] = []
        retryMessages.push({ role: 'system', content: ROUTER_PROMPT + '\n\n' + sysMsg })
        retryMessages.push(...historyMessages)
        retryMessages.push(...toolCallHistory)

        currentTools = await detectToolCall(
          retryMessages,
          { provider: activeProvider, baseUrl: baseUrl || settings.baseUrl, modelName: modelName || settings.modelName },
        )
      }

      if (currentTools.length === 0) {
        console.log(`[${ts()}] ${elapsed(startTime)}   LLM → respond with final answer`)
      }
    } else {
      currentTools = []
    }
  }

  if (turnCount >= MAX_TURNS && toolCallHistory.length > 0 && currentTools.length > 0) {
    console.log(`[${ts()}] ${elapsed(startTime)} ✗ max turns (${MAX_TURNS}) reached`)
    res.write(`event: error\ndata: ${JSON.stringify({ error: `Reached maximum of ${MAX_TURNS} tool calls per request` })}\n\n`)
    res.end()
    return
  }

  // Mark unexecuted plan tasks as cancelled
  for (let i = planIndex; i < plan.length; i++) {
    res.write(`event: plan_update\ndata: ${JSON.stringify({ completedTaskIndex: i, status: 'cancelled' })}\n\n`)
  }

  // --- Final response streaming ---
  const lastAssistantMessage = toolCallHistory.length > 0
    ? (() => {
        const msgs = messageStore.getMessages(cid)
        return msgs[msgs.length - 1]
      })()
    : null

  if (!lastAssistantMessage) {
    const assistantMessage = messageStore.addMessage(cid, 'assistant', '')
    if (activeProvider === 'openrouter') {
      const contextMessages = [{ role: 'system', content: sysMsg }, ...historyMessages, { role: 'user', content: prompt }]
      await streamOpenRouterChat(res, contextMessages as any, cid, assistantMessage.id, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel)
    } else {
      await streamLmStudioChat(res, prompt, cid, assistantMessage.id, sysMsg, baseUrl || settings.baseUrl, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel, false, startTime)
    }
    return
  }

  console.log(`[${ts()}] ${elapsed(startTime)} → starting LLM stream`)

  const hasFileOps = toolCallHistory.some((m: any) =>
    m.role === 'tool' && (m.content?.includes('written') || m.content?.includes('edited') || m.content?.includes('deleted'))
  )

  // When tools were already executed, reframe the prompt to avoid code repetition
  const finalUserPrompt = toolCallHistory.length > 0
    ? `I asked: "${prompt}"\n\nThe following files were actually created/modified: ${toolCallHistory.filter(m => m.role === 'tool').map(m => m.content).join('; ')}. Acknowledge concisely without repeating file contents or code. Just summarize what was actually done.`
    : prompt

  const finalInstructions = hasFileOps
    ? '\n\nThe files have already been saved to disk. Do NOT output file contents in your response. Just acknowledge what was done and summarize.'
    : ''

  try {
    if (activeProvider === 'openrouter') {
      const contextMessages: any[] = []
      const enhancedSysPrompt = sysMsg
        + finalInstructions
        + (accumulatedContext ? `\n\n${accumulatedContext}` : '')
      contextMessages.push({ role: 'system', content: enhancedSysPrompt })
      contextMessages.push(...historyMessages)

      if (toolCallHistory.length > 0) {
        const orToolHistory = toolCallHistory.map((m: any) => {
          if (m.role === 'tool') {
            return { role: 'tool', content: m.content, toolCallId: m.tool_call_id }
          }
          if (m.role === 'assistant' && m.tool_calls) {
            return { role: 'assistant', content: null, toolCalls: m.tool_calls }
          }
          return m
        })
        contextMessages.push(...orToolHistory)
      }

      contextMessages.push({ role: 'user', content: finalUserPrompt })
      await streamOpenRouterChat(res, contextMessages as any, cid, lastAssistantMessage.id, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel)
    } else {
      const enhancedSysPrompt = sysMsg
        + finalInstructions
        + (accumulatedContext ? `\n\n${accumulatedContext}` : '')
      await streamLmStudioChat(res, finalUserPrompt, cid, lastAssistantMessage.id, enhancedSysPrompt, baseUrl || settings.baseUrl, modelName || settings.modelName, reasoningLevel || settings.reasoningLevel, false, startTime)
    }
  } catch (error: any) {
    console.log(`[${ts()}] ${elapsed(startTime)} ✗ ERROR: ${error.message}`)
    res.write(`event: error\ndata: ${JSON.stringify({ error: error.message })}\n\n`)
    res.end()
  }
})

export { router as chatRoutes }
