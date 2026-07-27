export type MessageRole = 'user' | 'assistant'

export type ToolCallStatus = 'searching' | 'scraping' | 'rag' | 'inferencing' | 'done'

export interface ToolCall {
  tool: string
  query: string
  status: ToolCallStatus
}

export interface Message {
  id: string
  role: MessageRole
  content: string
  reasoning: string | null
  toolCall: ToolCall | null
  createdAt: string
}
