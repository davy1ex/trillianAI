import { Router } from 'express'

const OPENROUTER_MODELS = [
  { key: 'openai/gpt-4o', provider: 'openrouter' },
  { key: 'openai/gpt-4o-mini', provider: 'openrouter' },
  { key: 'openai/gpt-5', provider: 'openrouter' },
  { key: 'openai/o3-mini', provider: 'openrouter' },
  { key: 'openai/o4-mini', provider: 'openrouter' },
  { key: 'anthropic/claude-sonnet-4', provider: 'openrouter' },
  { key: 'anthropic/claude-haiku-4', provider: 'openrouter' },
  { key: 'google/gemini-2.5-flash', provider: 'openrouter' },
  { key: 'google/gemini-2.5-pro', provider: 'openrouter' },
  { key: 'meta-llama/llama-4', provider: 'openrouter' },
  { key: 'deepseek/deepseek-chat', provider: 'openrouter' },
  { key: 'deepseek/deepseek-v4-flash', provider: 'openrouter' },
  { key: 'mistral/mistral-large', provider: 'openrouter' },
]

const router = Router()

router.get('/', async (req, res) => {
  const provider = (req.query.provider as string) || 'lmstudio'

  if (provider === 'openrouter') {
    return res.json(OPENROUTER_MODELS)
  }

  const apiBase = process.env.LM_STUDIO_URL || 'http://localhost:1234'
  try {
    const response = await fetch(`${apiBase}/api/v1/models`)
    if (!response.ok) {
      return res.json([])
    }
    const data = await response.json() as any
    const models = (data.data ?? []).map((m: any) => ({
      key: m.id || m.model,
      provider: 'lmstudio',
    }))
    res.json(models)
  } catch {
    res.json([])
  }
})

router.get('/active', async (req, res) => {
  const provider = (req.query.provider as string) || 'lmstudio'

  if (provider === 'openrouter') {
    return res.json({
      key: process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
      provider: 'openrouter',
      status: 'loaded',
    })
  }

  res.json({
    key: process.env.MODEL_KEY || 'qwen/qwen3-4b-2507',
    provider: 'lmstudio',
    status: 'loaded',
  })
})

export { router as modelRoutes }
