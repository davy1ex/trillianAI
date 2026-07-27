import * as conversationStore from '../../entities/conversation/store'
import * as messageStore from '../../entities/message/store'

const responseIds: Record<string, string> = {}

export async function handleLmStudioChat(req: any, res: any): Promise<void> {
  const { prompt, conversationId, reasoningLevel = 'on', baseUrl, modelName, systemPrompt } = req.body
  const startTime = Date.now()

  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt is required' })
  }

  try {
    if (conversationId && !conversationStore.getConversation(conversationId)) {
      return res.status(404).json({ error: 'Conversation not found' })
    }

    const cid = conversationId ?? conversationStore.createConversation('New chat').id

    messageStore.addMessage(cid, 'user', prompt)
    const assistantMessage = messageStore.addMessage(cid, 'assistant', '')

    const conv = conversationStore.getConversation(cid)
    const newSystemPrompt = systemPrompt && typeof systemPrompt === 'string' ? systemPrompt : undefined
    if (conv && systemPrompt !== undefined) {
      conversationStore.updateConversationSystemPrompt(cid, systemPrompt)
    }

    if (!res.headersSent) setSSEHeaders(res)
    await streamLmStudioChat(res, prompt, cid, assistantMessage.id, newSystemPrompt, baseUrl, modelName, reasoningLevel, true, startTime)
  } catch (error: any) {
    sendError(res, error)
  }
}

function ts() {
  return new Date().toLocaleTimeString('ru-RU', { hour12: false })
}
function elapsed(rel: number, start: number) {
  return `+${((rel - start)).toFixed(0).padStart(4, ' ')}ms`
}

export async function streamLmStudioChat(
  res: any,
  prompt: string,
  cid: string,
  assistantMessageId: string,
  systemPrompt?: string,
  baseUrl?: string,
  modelName?: string,
  reasoningLevel?: string,
  usePreviousResponseId = true,
  requestStart?: number,
): Promise<void> {
  const modelKey = modelName || process.env.MODEL_KEY || 'qwen/qwen3-4b-2507'
  const apiBase = baseUrl || process.env.LM_STUDIO_URL || 'http://localhost:1234'
  const prevResponseId = usePreviousResponseId ? responseIds[cid] : undefined

  async function callLmStudio(level: string | null) {
    const body: Record<string, any> = {
      model: modelKey,
      input: prompt,
      stream: true,
      store: true,
    }
    if (level !== null) body.reasoning = level
    if (systemPrompt) body.system_prompt = systemPrompt
    if (prevResponseId) body.previous_response_id = prevResponseId

    return await fetch(`${apiBase}/api/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  const now = Date.now()
  const startRef = requestStart ?? now
  console.log(`[${ts()}] ${elapsed(now, startRef)}   LLM generation start │ model=${modelKey} reasoning=${reasoningLevel ?? 'on'}`)

  const validLevels = ['off', 'low', 'medium', 'high', 'on']
  let currentLevel = validLevels.includes(reasoningLevel ?? 'on') ? reasoningLevel ?? 'on' : 'on'

  let response = await callLmStudio(currentLevel)

  if (!response.ok) {
    const errText = await response.text().catch(() => 'Unknown error')
    const isReasoningError = /reasoning/i.test(errText) && /(not supported|does not expose|not available|invalid)/i.test(errText)
    if (isReasoningError && currentLevel !== 'on') {
      response = await callLmStudio('on')
    }
    if (!response.ok && isReasoningError) {
      response = await callLmStudio(null)
    }
    if (!response.ok) {
      const finalErr = await response.text().catch(() => 'Unknown error')
      throw new Error(`LM Studio API error: ${finalErr}`)
    }
  }

  const reader = response.body?.getReader()
  if (!reader) {
    throw new Error('No response body from LM Studio')
  }

  const decoder = new TextDecoder()
  let buf = ''
  let currentEvent = ''
  let hadReasoning = false
  let hadContent = false

  const flushableEvents = new Set([
    'reasoning.delta',
    'message.delta',
  ])

  while (true) {
    if (res.destroyed) break
    const { done, value } = await reader.read()
    if (done) break

    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''

    for (const line of lines) {
      if (line.startsWith('event: ')) {
        currentEvent = line.slice(7).trim()
        continue
      }
      if (line.startsWith('data: ')) {
        const data = line.slice(6).trim()
        if (!data) continue
        try {
          const parsed = JSON.parse(data)

          if (currentEvent === 'chat.end' && parsed.result?.response_id) {
            responseIds[cid] = parsed.result.response_id
          }

          if (!flushableEvents.has(currentEvent)) continue

          const text = parsed.content
          if (!text) continue

          if (currentEvent === 'reasoning.delta') {
            if (!hadReasoning) {
              hadReasoning = true
              console.log(`[${ts()}] ${elapsed(Date.now(), startRef)}   reasoning received`)
            }
            messageStore.appendChunk(cid, assistantMessageId, '', text)
            res.write(`event: reasoning\ndata: ${JSON.stringify({ content: text })}\n\n`)
          } else {
            if (!hadContent) {
              hadContent = true
              console.log(`[${ts()}] ${elapsed(Date.now(), startRef)}   content start`)
            }
            messageStore.appendChunk(cid, assistantMessageId, text, undefined)
            res.write(`event: content\ndata: ${JSON.stringify({ content: text })}\n\n`)
          }
        } catch {
          // skip malformed JSON
        }
      }
    }
  }

  console.log(`[${ts()}] ${elapsed(Date.now(), startRef)}   generation done, sent to user │ reasoning=${hadReasoning}`)
  res.write(`event: done\ndata: ${JSON.stringify({ conversationId: cid, messageId: assistantMessageId })}\n\n`)
  res.end()
}

export function setSSEHeaders(res: any): void {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
}

export function sendError(res: any, error: any): void {
  if (res.headersSent) {
    res.write(`event: error\ndata: ${JSON.stringify({ error: error.message })}\n\n`)
    res.end()
  } else {
    res.status(500).json({ error: error.message })
  }
}
