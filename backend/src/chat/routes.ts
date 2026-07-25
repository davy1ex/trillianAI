import { Router } from 'express'
import { handleLmStudioChat } from './providers/lmstudio'
import { handleOpenRouterChat } from './providers/openrouter'

const router = Router()

router.post('/', async (req, res) => {
  const { provider = 'lmstudio' } = req.body

  if (provider === 'openrouter') {
    return handleOpenRouterChat(req, res)
  }

  return handleLmStudioChat(req, res)
})

export { router as chatRoutes }
