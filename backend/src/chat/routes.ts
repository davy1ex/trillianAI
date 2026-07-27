import { Router } from 'express'
import { handleLmStudioChat, streamLmStudioChat, setSSEHeaders } from './providers/lmstudio'
import { handleOpenRouterChat, streamOpenRouterChat } from './providers/openrouter'
import * as conversationStore from '../entities/conversation/store'
import * as messageStore from '../entities/message/store'
import { getSettings } from '../entities/settings/store'
import { searchDuckDuckGo } from '../tools/search'
import { scrapeUrls } from '../tools/scrape'
import { formatContext } from '../tools/rag'

function ts() {
  return new Date().toLocaleTimeString('ru-RU', { hour12: false })
}

function elapsed(start: number) {
  return `+${(Date.now() - start).toFixed(0).padStart(4, ' ')}ms`
}

const router = Router()

const WEB_SEARCH_TOOL = {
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
}

async function detectToolCall(
  prompt: string,
  historyMessages: { role: string; content: string }[],
  systemPrompt: string | undefined,
  settings: { provider: string; baseUrl: string; modelName: string },
): Promise<{ query: string } | null> {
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
        tools: [WEB_SEARCH_TOOL],
        stream: false,
      })
    } else {
      const apiBase = settings.baseUrl || 'http://localhost:1234'
      url = `${apiBase}/v1/chat/completions`
      headers = { 'Content-Type': 'application/json' }
      body = JSON.stringify({
        model: settings.modelName || 'qwen/qwen3.5-9b',
        messages,
        tools: [WEB_SEARCH_TOOL],
        stream: false,
      })
    }

    const resp = await fetch(url, { method: 'POST', headers, body })
    if (!resp.ok) return null

    const data = await resp.json() as any
    const choice = data.choices?.[0]

    if (choice?.finish_reason === 'tool_calls') {
      const toolCall = choice.message?.tool_calls?.[0]
      if (toolCall?.function?.name === 'web_search') {
        const args = JSON.parse(toolCall.function.arguments || '{}')
        if (args.query) {
          return { query: args.query }
        }
      }
    }

    return null
  } catch {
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

  const toolCall = await detectToolCall(
    prompt,
    historyMessages,
    systemPrompt ?? settings.systemPrompt,
    { provider: activeProvider, baseUrl: baseUrl || settings.baseUrl, modelName: modelName || settings.modelName },
  )

  if (!toolCall) {
    console.log(`[${ts()}] ${elapsed(startTime)} → no tool, delegating to ${activeProvider}`)
    if (activeProvider === 'openrouter') {
      return handleOpenRouterChat(req, res)
    }
    return handleLmStudioChat(req, res)
  }

  // --- Tool call path: execute search, then stream final answer ---

  console.log(`[${ts()}] ${elapsed(startTime)} → tool detected: "${toolCall.query}"`)

  const cid = conversationId ?? conversationStore.createConversation('New chat').id

  messageStore.addMessage(cid, 'user', prompt)
  const assistantMessage = messageStore.addMessage(cid, 'assistant', '', undefined, { tool: 'web_search', query: toolCall.query, status: 'searching' })

  setSSEHeaders(res)
  res.write(`event: tool_call\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query })}\n\n`)

  // Execute search pipeline
  let context = ''
  try {
    const searchResults = await searchDuckDuckGo({ query: toolCall.query, limit: 10 })

    const results = searchResults.map(r => ({ title: r.title, url: r.url, snippet: r.snippet }))
    res.write(`event: searching_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query, total: results.length, results })}\n\n`)

    const topUrls = searchResults.slice(0, 5).map(r => r.url)
    messageStore.updateToolCallStatus(cid, assistantMessage.id, 'scraping')
    res.write(`event: scraping_start\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query, urls: topUrls })}\n\n`)

    const scrapeResults = await scrapeUrls(topUrls)

    const scraped = scrapeResults.filter(s => s.content && !s.error).map(s => ({ url: s.url, title: s.title, textLength: s.textLength }))
    res.write(`event: scraping_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query, pages: scraped.length, results: scraped })}\n\n`)

    for (const sr of searchResults) {
      const sc = scrapeResults.find(s => s.url === sr.url)
      if (sc && sc.content) {
        sr.content = sc.content
      }
    }

    messageStore.updateToolCallStatus(cid, assistantMessage.id, 'rag')
    res.write(`event: rag_start\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query, chunks: 0 })}\n\n`)

    const { context: ragContext, totalChunks, keptChunks, method } = await formatContext({ query: toolCall.query, results: searchResults })
    context = ragContext

    res.write(`event: rag_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query, totalChunks, keptChunks, method })}\n\n`)
  } catch (err: any) {
    console.log(`[${ts()}] ${elapsed(startTime)} ✗ search pipeline error: ${err.message}`)
    res.write(`event: searching_done\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query, total: 0, results: [] })}\n\n`)
    context = `Search results for "${toolCall.query}" could not be retrieved (${err.message}). Answer based on your own knowledge.`
  }

  messageStore.updateToolCallStatus(cid, assistantMessage.id, 'inferencing')
  res.write(`event: tool_result\ndata: ${JSON.stringify({ tool: 'web_search', query: toolCall.query, status: 'inferencing' })}\n\n`)
  console.log(`[${ts()}] ${elapsed(startTime)} → search done, starting LLM stream`)

  // Stream final answer with search context
  try {
    const finalSystemPrompt = (systemPrompt ?? settings.systemPrompt ?? 'You are a helpful AI assistant.')
      + `\n\nUse the following web search results to answer the user's question. Always cite sources when using information from search results.\n\n${context}`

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
})

export { router as chatRoutes }