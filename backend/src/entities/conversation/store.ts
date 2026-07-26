import { getDb } from '../../db/connection'
import type { Conversation } from './types'

function timestamp(): string {
  return new Date().toISOString()
}

function rowToConversation(row: Record<string, unknown>): Conversation {
  return {
    id: row.id as string,
    title: row.title as string,
    systemPrompt: row.systemPrompt as string | null,
    createdAt: row.createdAt as string,
    updatedAt: row.updatedAt as string,
  }
}

export function listConversations(): Conversation[] {
  const db = getDb()
  const rows = db.prepare('SELECT * FROM conversations ORDER BY updatedAt DESC').all() as Record<string, unknown>[]
  return rows.map(rowToConversation)
}

export function getConversation(id: string): Conversation | undefined {
  const db = getDb()
  const row = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return row ? rowToConversation(row) : undefined
}

export function createConversation(title: string): Conversation {
  const db = getDb()
  const now = timestamp()
  const conversation: Conversation = {
    id: crypto.randomUUID(),
    title,
    systemPrompt: null,
    createdAt: now,
    updatedAt: now,
  }
  db.prepare(
    'INSERT INTO conversations (id, title, systemPrompt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)'
  ).run(conversation.id, conversation.title, conversation.systemPrompt, conversation.createdAt, conversation.updatedAt)
  return conversation
}

export function updateConversation(id: string, data: Partial<Pick<Conversation, 'title'>>): Conversation | null {
  const db = getDb()
  const existing = getConversation(id)
  if (!existing) return null
  const updated = {
    ...existing,
    ...data,
    updatedAt: timestamp(),
  }
  db.prepare(
    'UPDATE conversations SET title = ?, updatedAt = ? WHERE id = ?'
  ).run(updated.title, updated.updatedAt, id)
  return updated
}

export function updateConversationSystemPrompt(id: string, systemPrompt: string | null): void {
  const db = getDb()
  const now = timestamp()
  db.prepare(
    'UPDATE conversations SET systemPrompt = ?, updatedAt = ? WHERE id = ?'
  ).run(systemPrompt, now, id)
}

export function deleteConversation(id: string): boolean {
  const db = getDb()
  const result = db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
  return result.changes > 0
}
