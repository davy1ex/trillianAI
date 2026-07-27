import { getDb } from '../../db/connection'

export interface Settings {
  provider: string
  baseUrl: string
  modelName: string
  reasoningLevel: string
  systemPrompt: string
}

const SETTING_KEYS = ['provider', 'baseUrl', 'modelName', 'reasoningLevel', 'systemPrompt'] as const

export function getSettings(): Settings {
  const db = getDb()
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const map: Record<string, string> = {}
  for (const row of rows) {
    map[row.key] = row.value
  }
  return {
    provider: map.provider ?? 'openrouter',
    baseUrl: map.baseUrl ?? 'http://localhost:1234',
    modelName: map.modelName ?? 'deepseek/deepseek-v4-flash',
    reasoningLevel: map.reasoningLevel ?? 'on',
    systemPrompt: map.systemPrompt ?? 'You are a helpful assistant.',
  }
}

export function updateSettings(settings: Partial<Settings>): Settings {
  const db = getDb()
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
  for (const key of SETTING_KEYS) {
    if (key in settings) {
      upsert.run(key, (settings as any)[key])
    }
  }
  return getSettings()
}
