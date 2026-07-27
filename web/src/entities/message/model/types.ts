export type MessageRole = 'user' | 'assistant'

export type ToolCallStatus = 'searching' | 'scraping' | 'rag' | 'inferencing' | 'done'

export interface ToolCall {
  tool: string
  query: string
  status: ToolCallStatus
  results?: { title: string; url: string; snippet: string }[]
  urls?: string[]
  scrapedPages?: { url: string; title: string; textLength: number }[]
  totalChunks?: number
  keptChunks?: number
  method?: string
}

export interface Message {
  id: string
  role: MessageRole
  content: string
  reasoning: string | null
  toolCall: ToolCall | null
  createdAt: string
}
