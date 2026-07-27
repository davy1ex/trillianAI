export type MessageRole = 'user' | 'assistant'

export type ToolCallStatus = 'searching' | 'scraping' | 'rag' | 'inferencing' | 'done'

export interface PlanTask {
  description: string
  status: 'pending' | 'completed' | 'cancelled'
}

export interface ToolCall {
  id?: string
  tool: string
  query: string
  status: ToolCallStatus
  turn?: number
  maxTurn?: number
  path?: string
  content?: string
  language?: string
  size?: number
  changes?: number
  files?: { path: string; language: string }[]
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
  toolCalls: ToolCall[]
  plan: PlanTask[] | null
  createdAt: string
}
