import { getDb } from '../../db/connection'
import type { Message, MessageRole, ToolCall } from './types'

function createId(): string {
  return crypto.randomUUID()
}

function timestamp(): string {
  return new Date().toISOString()
}

function rowToMessage(row: Record<string, unknown>): Message {
  let toolCalls: ToolCall[] = []
  if (row.toolCall && typeof row.toolCall === 'string') {
    try {
      const parsed = JSON.parse(row.toolCall)
      toolCalls = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : [])
    } catch {
      toolCalls = []
    }
  }

  return {
    id: row.id as string,
    conversationId: row.conversationId as string,
    role: row.role as MessageRole,
    content: row.content as string,
    reasoning: row.reasoning as string | null,
    toolCalls,
    createdAt: row.createdAt as string,
  }
}

export function getMessages(conversationId: string): Message[] {
  const db = getDb()
  const rows = db.prepare(
    'SELECT * FROM messages WHERE conversationId = ? ORDER BY createdAt ASC'
  ).all(conversationId) as Record<string, unknown>[]
  return rows.map(rowToMessage)
}

export function addMessage(
  conversationId: string,
  role: MessageRole,
  content: string,
  reasoning?: string,
  toolCalls?: ToolCall[],
): Message {
  const db = getDb()
  const message: Message = {
    id: createId(),
    conversationId,
    role,
    content,
    reasoning: reasoning ?? null,
    toolCalls: toolCalls ?? [],
    createdAt: timestamp(),
  }
  db.prepare(
    'INSERT INTO messages (id, conversationId, role, content, reasoning, toolCall, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    message.id, message.conversationId, message.role, message.content,
    message.reasoning, message.toolCalls.length > 0 ? JSON.stringify(message.toolCalls) : null,
    message.createdAt,
  )
  return message
}

export function appendChunk(
  conversationId: string,
  messageId: string,
  content: string,
  reasoning?: string,
): void {
  const db = getDb()
  const message = db.prepare(
    'SELECT * FROM messages WHERE id = ? AND conversationId = ?'
  ).get(messageId, conversationId) as Record<string, unknown> | undefined

  if (!message) return
  if (message.role !== 'assistant') return

  const newContent = (message.content as string) + content
  const newReasoning = reasoning !== undefined
    ? ((message.reasoning as string) ?? '') + reasoning
    : message.reasoning

  db.prepare(
    'UPDATE messages SET content = ?, reasoning = ? WHERE id = ?'
  ).run(newContent, newReasoning, messageId)
}

export function setToolCalls(conversationId: string, messageId: string, toolCalls: ToolCall[]): void {
  const db = getDb()
  db.prepare(
    'UPDATE messages SET toolCall = ? WHERE id = ? AND conversationId = ?'
  ).run(JSON.stringify(toolCalls), messageId, conversationId)
}

export function updateToolCallStatus(conversationId: string, messageId: string, status: string, toolIndex?: number): void {
  const db = getDb()
  const message = db.prepare(
    'SELECT * FROM messages WHERE id = ? AND conversationId = ?'
  ).get(messageId, conversationId) as Record<string, unknown> | undefined

  if (!message) return
  if (message.role !== 'assistant') return

  let toolCalls: any[] = []
  try {
    const parsed = JSON.parse(message.toolCall as string)
    toolCalls = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : [])
  } catch { /* empty */ }

  if (toolIndex !== undefined && toolIndex >= 0 && toolIndex < toolCalls.length) {
    toolCalls[toolIndex] = { ...toolCalls[toolIndex], status }
  } else {
    toolCalls = toolCalls.map((t: any) => ({ ...t, status }))
  }

  db.prepare('UPDATE messages SET toolCall = ? WHERE id = ?').run(JSON.stringify(toolCalls), messageId)
}

export function updateToolCallMeta(conversationId: string, messageId: string, toolIndex: number, meta: Record<string, unknown>): void {
  const db = getDb()
  const message = db.prepare(
    'SELECT * FROM messages WHERE id = ? AND conversationId = ?'
  ).get(messageId, conversationId) as Record<string, unknown> | undefined

  if (!message) return
  if (message.role !== 'assistant') return

  let toolCalls: any[] = []
  try {
    const parsed = JSON.parse(message.toolCall as string)
    toolCalls = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : [])
  } catch { /* empty */ }

  if (toolIndex >= 0 && toolIndex < toolCalls.length) {
    toolCalls[toolIndex] = { ...toolCalls[toolIndex], ...meta }
    db.prepare('UPDATE messages SET toolCall = ? WHERE id = ?').run(JSON.stringify(toolCalls), messageId)
  }
}

export function deleteMessage(conversationId: string, messageId: string): boolean {
  const db = getDb()
  const result = db.prepare(
    'DELETE FROM messages WHERE id = ? AND conversationId = ?'
  ).run(messageId, conversationId)
  return result.changes > 0
}
