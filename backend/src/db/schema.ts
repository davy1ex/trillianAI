import { getDb } from './connection'

export function initDatabase(): void {
  const db = getDb()

  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      systemPrompt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversationId TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      reasoning TEXT,
      toolCall TEXT,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (conversationId) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)

  try {
    db.exec('ALTER TABLE messages ADD COLUMN toolCall TEXT')
  } catch {
    // column already exists
  }

  const count = db.prepare('SELECT COUNT(*) as cnt FROM conversations').get() as { cnt: number }
  if (count.cnt === 0) {
    const now = new Date().toISOString()
    db.prepare(
      'INSERT INTO conversations (id, title, systemPrompt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)'
    ).run('default', 'Новый чат', null, now, now)
  }

  const settingsCount = db.prepare('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }
  if (settingsCount.cnt === 0) {
    const defaultSettings: Record<string, string> = {
      provider: 'openrouter',
      baseUrl: 'http://localhost:1234',
      modelName: 'openai/gpt-4o-mini',
      reasoningLevel: 'on',
      systemPrompt: 'You are a helpful assistant.',
    }
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
    for (const [key, value] of Object.entries(defaultSettings)) {
      insert.run(key, value)
    }
  }
}
