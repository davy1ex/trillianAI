import { OpenRouter } from '@openrouter/sdk'
import * as conversationStore from '../../entities/conversation/store'
import * as messageStore from '../../entities/message/store'
import { setSSEHeaders, sendError } from './lmstudio'

function ts() {
  return new Date().toLocaleTimeString('ru-RU', { hour12: false })
}
function elapsed(rel: number, start: number) {
  return `+${((rel - start)).toFixed(0).padStart(4, ' ')}ms`
}

const reasoningToOR: Record<string, string> = {
  off: 'none',
  low: 'low',
  medium: 'medium',
  high: 'high',
  on: 'high',
}

function buildMessages(cid: string, systemPrompt?: string): Array<Record<string, unknown>> {
  const msgs: Array<Record<string, unknown>> = []

  if (systemPrompt && typeof systemPrompt === 'string') {
    msgs.push({ role: 'system', content: systemPrompt })
  }

  const conversationMessages = messageStore.getMessages(cid)

  for (const msg of conversationMessages) {
    msgs.push({ role: msg.role, content: msg.content })
  }

  return msgs
}

export async function handleOpenRouterChat(req: any, res: any): Promise<void> {
  const { prompt, conversationId, reasoningLevel = 'on', modelName, systemPrompt } = req.body
  const startTime = Date.now()

  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt is required' })
  }

  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    return res.status(500).json({ error: 'OPENROUTER_API_KEY is not configured' })
  }

  try {
    const modelKey = modelName || process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini'

    if (conversationId && !conversationStore.getConversation(conversationId)) {
      return res.status(404).json({ error: 'Conversation not found' })
    }

    const cid = conversationId ?? conversationStore.createConversation('New chat').id

    messageStore.addMessage(cid, 'user', prompt)
    const messages = buildMessages(cid, systemPrompt)
    const assistantMessage = messageStore.addMessage(cid, 'assistant', '')

    const conv = conversationStore.getConversation(cid)
    if (conv && systemPrompt !== undefined) {
      conversationStore.updateConversationSystemPrompt(cid, systemPrompt)
    }

    if (!res.headersSent) setSSEHeaders(res)
    await streamOpenRouterChat(res, messages as any, cid, assistantMessage.id, modelKey, reasoningLevel, startTime)
  } catch (error: any) {
    sendError(res, error)
  }
}

export async function streamOpenRouterChat(
  res: any,
  messages: Array<{ role: string; content: string }>,
  cid: string,
  assistantMessageId: string,
  modelName?: string,
  reasoningLevel?: string,
  requestStart?: number,
): Promise<void> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not configured')

  const modelKey = modelName || process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini'

  const now = Date.now()
  const startRef = requestStart ?? now
  console.log(`[${ts()}] ${elapsed(now, startRef)}   LLM generation start │ model=${modelKey} reasoning=${reasoningLevel ?? 'on'}`)

  const client = new OpenRouter({ apiKey })

  const reasoningEffort = reasoningToOR[reasoningLevel ?? 'on'] || undefined

  const result = await client.chat.send({
    chatRequest: {
      model: modelKey,
      messages: messages as any,
      stream: true,
      ...(reasoningEffort ? { reasoningEffort: reasoningEffort as any } : {}),
    },
  })

  if (!('getReader' in result)) {
    throw new Error('Expected streaming response from OpenRouter')
  }

  let hadReasoning = false
  let hadContent = false

  for await (const chunk of result) {
    if (res.destroyed) break

    const delta = (chunk as any).choices?.[0]?.delta
    if (!delta) continue

    if (delta.reasoning) {
      if (!hadReasoning) {
        hadReasoning = true
        console.log(`[${ts()}] ${elapsed(Date.now(), startRef)}   reasoning received`)
      }
      messageStore.appendChunk(cid, assistantMessageId, '', delta.reasoning)
      res.write(`event: reasoning\ndata: ${JSON.stringify({ content: delta.reasoning })}\n\n`)
    }

    if (delta.content) {
      if (!hadContent) {
        hadContent = true
        console.log(`[${ts()}] ${elapsed(Date.now(), startRef)}   content start`)
      }
      messageStore.appendChunk(cid, assistantMessageId, delta.content, undefined)
      res.write(`event: content\ndata: ${JSON.stringify({ content: delta.content })}\n\n`)
    }
  }

  console.log(`[${ts()}] ${elapsed(Date.now(), startRef)}   generation done, sent to user │ reasoning=${hadReasoning}`)
  res.write(`event: done\ndata: ${JSON.stringify({ conversationId: cid, messageId: assistantMessageId })}\n\n`)
  res.end()
}
