import type { ToolCall } from '../../entities/message/model/types'

export interface DonePayload {
  conversationId: string
  messageId: string
}

export interface ChatEventHandlers {
  onContent: (content: string) => void
  onReasoning: (content: string) => void
  onThinking: (data: { phase: string }) => void
  onPlan: (data: { tasks: { description: string; status: string }[] }) => void
  onPlanUpdate: (data: { completedTaskIndex: number; status: string }) => void
  onToolCall: (toolCall: ToolCall) => void
  onSearchingDone: (data: { results: { title: string; url: string; snippet: string }[] }) => void
  onScrapingStart: (data: { urls: string[] }) => void
  onScrapingDone: (data: { pages: number; results: { url: string; title: string; textLength: number }[] }) => void
  onRagStart: (data: { chunks: number }) => void
  onRagDone: (data: { totalChunks: number; keptChunks: number; method: string }) => void
  onToolResult: (toolCall: ToolCall) => void
  onFileOp: (data: { id?: string; tool: string; path?: string; size?: number; content?: string; language?: string; changes?: number; files?: { path: string; language: string }[] }) => void
  onFileContent: (data: { id?: string; tool: string; path: string; content: string; done: boolean; total: number; streamed: number }) => void
  onSkillActivated: (data: { name: string; description: string }) => void
  onDone: (payload: DonePayload) => void
  onError: (error: string) => void
}

export function sendChatMessageSSE(
  prompt: string,
  conversationId: string,
  handlers: ChatEventHandlers,
  reasoningLevel = 'on',
  baseUrl?: string,
  modelName?: string,
  systemPrompt?: string,
  provider: 'lmstudio' | 'openrouter' = 'lmstudio',
): () => void {
  const controller = new AbortController()

  const body = JSON.stringify({ prompt, conversationId, reasoningLevel, baseUrl, modelName, systemPrompt, provider })

  fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: controller.signal,
  }).then(async (response) => {
    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Request failed' }))
      handlers.onError(err.error ?? 'Unknown error')
      return
    }

    const reader = response.body?.getReader()
    if (!reader) {
      handlers.onError('No response body')
      return
    }

    const decoder = new TextDecoder()
    let buffer = ''
    let currentEvent = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        if (line.startsWith('event: ')) {
          currentEvent = line.slice(7).trim()
          continue
        }
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim()
          try {
            const parsed = JSON.parse(data)
            if (currentEvent === 'content') {
              handlers.onContent(parsed.content)
            } else if (currentEvent === 'reasoning') {
              handlers.onReasoning(parsed.content)
            } else if (currentEvent === 'thinking') {
              handlers.onThinking(parsed)
            } else if (currentEvent === 'plan') {
              handlers.onPlan({ tasks: parsed.tasks ?? [] })
            } else if (currentEvent === 'plan_update') {
              handlers.onPlanUpdate({ completedTaskIndex: parsed.completedTaskIndex, status: parsed.status })
            } else if (currentEvent === 'tool_call') {
              handlers.onToolCall({ id: parsed.id, tool: parsed.tool, query: parsed.query, turn: parsed.turn, maxTurn: parsed.maxTurn, status: parsed.status })
            } else if (currentEvent === 'searching_done') {
              handlers.onSearchingDone({ results: parsed.results ?? [] })
            } else if (currentEvent === 'scraping_start') {
              handlers.onScrapingStart({ urls: parsed.urls })
            } else if (currentEvent === 'scraping_done') {
              handlers.onScrapingDone({ pages: parsed.pages, results: parsed.results ?? [] })
            } else if (currentEvent === 'rag_start') {
              handlers.onRagStart({ chunks: parsed.chunks ?? 0 })
            } else if (currentEvent === 'rag_done') {
              handlers.onRagDone({ totalChunks: parsed.totalChunks ?? 0, keptChunks: parsed.keptChunks ?? 0, method: parsed.method ?? '' })
            } else if (currentEvent === 'tool_result') {
              handlers.onToolResult({ id: parsed.id, tool: parsed.tool, query: parsed.query, ...(parsed.path ? { path: parsed.path, size: parsed.size, language: parsed.language, changes: parsed.changes, files: parsed.files } : {}), status: parsed.status ?? 'inferencing' })
            } else if (currentEvent === 'file_content') {
              handlers.onFileContent(parsed)
            } else if (currentEvent === 'file_written' || currentEvent === 'file_read' || currentEvent === 'file_edited' || currentEvent === 'file_deleted' || currentEvent === 'file_listed') {
              handlers.onFileOp({ id: parsed.id, tool: parsed.tool, path: parsed.path, size: parsed.size, content: parsed.content, language: parsed.language, changes: parsed.changes, files: parsed.files })
            } else if (currentEvent === 'skill_activated') {
              handlers.onSkillActivated({ name: parsed.name, description: parsed.description })
            } else if (currentEvent === 'done') {
              handlers.onDone(parsed as DonePayload)
            } else if (currentEvent === 'error') {
              handlers.onError(parsed.error)
            }
          } catch {
            // skip malformed JSON
          }
        }
      }
    }
  }).catch((err) => {
    if (err.name !== 'AbortError') {
      handlers.onError(err.message)
    }
  })

  return () => controller.abort()
}
