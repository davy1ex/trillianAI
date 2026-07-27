import { Router } from 'express'
import * as sandbox from './manager'

const router = Router()

function getFileName(req: any): string {
  const parts = req.params.path as string[] | undefined
  if (!parts || parts.length === 0) return ''
  return parts.join('/')
}

router.get('/:conversationId/artifacts', (req, res) => {
  try {
    const files = sandbox.listFiles(req.params.conversationId)
    res.json({ files })
  } catch (e: any) {
    res.status(400).json({ error: e.message })
  }
})

router.get('/:conversationId/artifacts/*path', (req, res) => {
  try {
    const fileName = getFileName(req)
    if (!fileName) return res.status(400).json({ error: 'path is required' })
    const result = sandbox.readFile(req.params.conversationId, fileName)
    res.json(result)
  } catch (e: any) {
    if (e.message === 'File not found') return res.status(404).json({ error: 'File not found' })
    res.status(400).json({ error: e.message })
  }
})

router.put('/:conversationId/artifacts/*path', (req, res) => {
  try {
    const fileName = getFileName(req)
    const { content } = req.body
    if (!fileName) return res.status(400).json({ error: 'path is required' })
    if (typeof content !== 'string') return res.status(400).json({ error: 'content is required' })
    const result = sandbox.writeFile(req.params.conversationId, fileName, content)
    res.status(201).json(result)
  } catch (e: any) {
    res.status(400).json({ error: e.message })
  }
})

router.patch('/:conversationId/artifacts/*path', (req, res) => {
  try {
    const fileName = getFileName(req)
    const { oldString, newString } = req.body
    if (!fileName) return res.status(400).json({ error: 'path is required' })
    if (typeof oldString !== 'string' || typeof newString !== 'string') {
      return res.status(400).json({ error: 'oldString and newString are required' })
    }
    const result = sandbox.editFile(req.params.conversationId, fileName, oldString, newString)
    res.json(result)
  } catch (e: any) {
    if (e.message === 'File not found') return res.status(404).json({ error: 'File not found' })
    res.status(400).json({ error: e.message })
  }
})

router.delete('/:conversationId/artifacts/*path', (req, res) => {
  try {
    const fileName = getFileName(req)
    if (!fileName) return res.status(400).json({ error: 'path is required' })
    sandbox.deleteFile(req.params.conversationId, fileName)
    res.status(204).end()
  } catch (e: any) {
    if (e.message === 'File not found') return res.status(404).json({ error: 'File not found' })
    res.status(400).json({ error: e.message })
  }
})

export { router as sandboxRoutes }
