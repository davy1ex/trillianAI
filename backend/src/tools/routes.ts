import { Router } from 'express'
import { searchDuckDuckGo } from './search'
import { formatContext } from './rag'
import { scrapeUrls } from './scrape'
import type { SearchResult, ScrapeResult } from './types'

const router = Router()

router.post('/search', async (req, res) => {
  const { query, limit } = req.body

  if (!query || typeof query !== 'string' || query.length < 2) {
    return res.status(400).json({ error: 'query is required (min 2 chars)' })
  }

  try {
    const results = await searchDuckDuckGo({ query, limit })
    res.json({ results })
  } catch (e: any) {
    res.status(502).json({ error: e.message ?? 'Search failed' })
  }
})

router.post('/rag', async (req, res) => {
  const { query, results, maxTokens } = req.body

  if (!query || typeof query !== 'string') {
    return res.status(400).json({ error: 'query is required' })
  }
  if (!Array.isArray(results) || results.length === 0) {
    return res.status(400).json({ error: 'results array is required' })
  }

  const validResults: SearchResult[] = results.filter(
    (r: any) => r.title && r.url && (r.snippet || r.content),
  )
  try {
    const { context } = await formatContext({ query, results: validResults, maxTokens })
    res.json({ context })
  } catch (e: any) {
    res.status(502).json({ error: e.message ?? 'RAG failed' })
  }
})


router.post('/scrape', async (req, res) => {
  let urls: string[] = req.body.urls || (req.body.url ? [req.body.url] : [])

  if (!Array.isArray(urls) || urls.length === 0) {
    return res.status(400).json({ error: 'urls array or url string is required' })
  }

  try {
    const results = await scrapeUrls(urls)
    res.json({ results })
  } catch (e: any) {
    res.status(502).json({ error: e.message ?? 'Scrape failed' })
  }
})

export { router as toolRoutes }
