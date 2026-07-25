export interface ModelInfo {
  key: string
  provider: 'lmstudio' | 'openrouter'
}

export async function fetchModels(provider: string): Promise<ModelInfo[]> {
  const res = await fetch(`/api/models?provider=${encodeURIComponent(provider)}`)
  if (!res.ok) return []
  return res.json()
}

export async function fetchActiveModel(provider: string): Promise<ModelInfo | null> {
  const res = await fetch(`/api/models/active?provider=${encodeURIComponent(provider)}`)
  if (!res.ok) return null
  return res.json()
}
