import { getDb } from '../../db/connection'
import type { Message, MessageRole, ToolCall } from './types'

function createId(): string {
  return crypto.randomUUID()
}

function timestamp(): string {
  return new Date().toISOString()
}

function rowToMessage(row: Record<string, unknown>): Message {
  let toolCall: ToolCall | null = null
  if (row.toolCall && typeof row.toolCall === 'string') {
    try {
      toolCall = JSON.parse(row.toolCall) as ToolCall
    } catch {
      toolCall = null
    }
  }

  return {
    id: row.id as string,
    conversationId: row.conversationId as string,
    role: row.role as MessageRole,
    content: row.content as string,
    reasoning: row.reasoning as string | null,
    toolCall,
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
  toolCall?: ToolCall | null,
): Message {
  const db = getDb()
  const message: Message = {
    id: createId(),
    conversationId,
    role,
    content,
    reasoning: reasoning ?? null,
    toolCall: toolCall ?? null,
    createdAt: timestamp(),
  }
  db.prepare(
    'INSERT INTO messages (id, conversationId, role, content, reasoning, toolCall, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    message.id, message.conversationId, message.role, message.content,
    message.reasoning, message.toolCall ? JSON.stringify(message.toolCall) : null,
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

export function setToolCall(conversationId: string, messageId: string, toolCall: ToolCall): void {
  const db = getDb()
  db.prepare(
    'UPDATE messages SET toolCall = ? WHERE id = ? AND conversationId = ?'
  ).run(JSON.stringify(toolCall), messageId, conversationId)
}

export function updateToolCallStatus(conversationId: string, messageId: string, status: string, extra?: Record<string, unknown>): void {
  const db = getDb()
  const message = db.prepare(
    'SELECT * FROM messages WHERE id = ? AND conversationId = ?'
  ).get(messageId, conversationId) as Record<string, unknown> | undefined

  if (!message) return
  if (message.role !== 'assistant') return

  const toolCall: any = message.toolCall ? JSON.parse(message.toolCall as string) : {}
  toolCall.status = status
  if (extra) {
    Object.assign(toolCall, extra)
  }

  db.prepare('UPDATE messages SET toolCall = ? WHERE id = ?').run(JSON.stringify(toolCall), messageId)
}

export function deleteMessage(conversationId: string, messageId: string): boolean {
  const db = getDb()
  const result = db.prepare(
    'DELETE FROM messages WHERE id = ? AND conversationId = ?'
  ).run(messageId, conversationId)
  return result.changes > 0
}
