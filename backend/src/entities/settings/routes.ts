import { Router } from 'express'
import * as store from './store'

const router = Router()

router.get('/', (_req, res) => {
  res.json(store.getSettings())
})

router.put('/', (req, res) => {
  const allowedKeys = ['provider', 'baseUrl', 'modelName', 'reasoningLevel', 'systemPrompt']
  const body: Record<string, unknown> = {}
  for (const key of allowedKeys) {
    if (req.body[key] !== undefined) {
      body[key] = req.body[key]
    }
  }
  if (Object.keys(body).length === 0) {
    return res.status(400).json({ error: 'No valid settings provided' })
  }
  const settings = store.updateSettings(body)
  res.json(settings)
})

export { router as settingsRoutes }
