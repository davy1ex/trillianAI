import { getDb } from '../../db/connection'
import type { Message, MessageRole } from './types'

function createId(): string {
  return crypto.randomUUID()
}

function timestamp(): string {
  return new Date().toISOString()
}

function rowToMessage(row: Record<string, unknown>): Message {
  return {
    id: row.id as string,
    conversationId: row.conversationId as string,
    role: row.role as MessageRole,
    content: row.content as string,
    reasoning: row.reasoning as string | null,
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
): Message {
  const db = getDb()
  const message: Message = {
    id: createId(),
    conversationId,
    role,
    content,
    reasoning: reasoning ?? null,
    createdAt: timestamp(),
  }
  db.prepare(
    'INSERT INTO messages (id, conversationId, role, content, reasoning, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(message.id, message.conversationId, message.role, message.content, message.reasoning, message.createdAt)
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

export function deleteMessage(conversationId: string, messageId: string): boolean {
  const db = getDb()
  const result = db.prepare(
    'DELETE FROM messages WHERE id = ? AND conversationId = ?'
  ).run(messageId, conversationId)
  return result.changes > 0
}
