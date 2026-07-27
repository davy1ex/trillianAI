export type MessageRole = 'user' | 'assistant'

export interface ToolCall {
  tool: string
  query: string
  status: string
  path?: string
  content?: string
  language?: string
  size?: number
  changes?: number
  files?: { path: string; language: string }[]
}

export interface Message {
  id: string
  conversationId: string
  role: MessageRole
  content: string
  reasoning: string | null
  toolCall: ToolCall | null
  createdAt: string
}
