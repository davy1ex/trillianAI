import type { SearchResult, RagOptions } from './types'
import { embedWithTimeout, cosineSimilarity } from './embeddings'

const MAX_CHUNKS = 30
const CHUNK_HARD_MAX = 5000
const YIELD_EVERY = 20

function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function ts() {
  return new Date().toLocaleTimeString('ru-RU', { hour12: false })
}

function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-zа-яё0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
}

function chunkText(text: string): string[] {
  const raw = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
  const chunks: string[] = []
  for (const p of raw) {
    if (p.length <= CHUNK_HARD_MAX) {
      chunks.push(p)
    } else {
      for (let i = 0; i < p.length; i += CHUNK_HARD_MAX) {
        chunks.push(p.slice(i, i + CHUNK_HARD_MAX))
      }
    }
  }
  return chunks.slice(0, MAX_CHUNKS)
}

function computeTF(words: string[], queryToken: string): number {
  let count = 0
  for (const w of words) {
    if (w === queryToken) count++
  }
  return count / words.length
}

function computeIDF(totalChunks: number, chunksWithToken: number): number {
  if (chunksWithToken === 0) return 0
  return Math.log((totalChunks - chunksWithToken + 0.5) / (chunksWithToken + 0.5) + 1)
}

function tfidfScore(chunks: string[][], queryTokens: string[]): number[] {
  const totalChunks = chunks.length
  const idfCache: Record<string, number> = {}
  for (const qt of queryTokens) {
    const withToken = chunks.filter(words => words.includes(qt)).length
    idfCache[qt] = computeIDF(totalChunks, withToken)
  }

  return chunks.map(words => {
    let score = 0
    for (const qt of queryTokens) {
      score += computeTF(words, qt) * idfCache[qt]
    }
    return score
  })
}

interface ScoredChunk {
  text: string
  title: string
  url: string
  score: number
  method: 'semantic' | 'keyword'
}

export interface RagResult {
  context: string
  totalChunks: number
  keptChunks: number
  method: string
}

export async function formatContext(opts: RagOptions): Promise<RagResult> {
  const { query, results, maxTokens = 4000 } = opts
  const t0 = Date.now()

  const queryTokens = tokenize(query)
  if (queryTokens.length === 0) return { context: '', totalChunks: 0, keptChunks: 0, method: 'none' }

  const allChunks: { text: string; title: string; url: string }[] = []
  for (const r of results) {
    const text = r.content || r.snippet
    if (!text) continue
    if (r.content) {
      for (const chunk of chunkText(r.content)) {
        allChunks.push({ text: chunk, title: r.title, url: r.url })
        if (allChunks.length % YIELD_EVERY === 0) await yieldToEventLoop()
      }
    } else {
      allChunks.push({ text, title: r.title, url: r.url })
    }
  }

  const totalChunks = allChunks.length
  if (totalChunks === 0) return { context: 'No relevant results found.\n', totalChunks: 0, keptChunks: 0, method: 'none' }

  const tokenizedChunks = allChunks.map(c => tokenize(c.text))

  let scored: ScoredChunk[]

  try {
    const texts = [query, ...allChunks.map(c => c.text)]
    const vectors = await embedWithTimeout(texts, 10_000)

    const queryVec = vectors[0]
    const chunkVecs = vectors.slice(1)

    scored = allChunks.map((c, i) => ({
      ...c,
      score: cosineSimilarity(queryVec, chunkVecs[i]),
      method: 'semantic' as const,
    }))
    console.log(`[${ts()}] rag: semantic scoring done in ${Date.now() - t0}ms (${allChunks.length} chunks)`)
  } catch (e: any) {
    console.log(`[${ts()}] rag: embedding ${e.message}, falling back to TF-IDF`)
    const scores = tfidfScore(tokenizedChunks, queryTokens)
    scored = allChunks.map((c, i) => ({
      ...c,
      score: scores[i],
      method: 'keyword' as const,
    }))
  }

  const queryWords = query.toLowerCase().split(/\s+/)
  const relevant = scored.filter(c => {
    if (c.score > 0.4) return true
    const chunkLower = c.text.toLowerCase()
    return queryWords.some(w => chunkLower.includes(w))
  })
  relevant.sort((a, b) => b.score - a.score)

  let output = `Web search results for query: "${query}"\n\n`
  let totalLen = output.length
  let idx = 0

  for (const c of relevant) {
    const label = c.method === 'semantic' ? 'similarity' : 'relevance'
    const scoreStr = c.score.toFixed(4)
    const entry = `${idx + 1}. ${c.title} (${label}: ${scoreStr})\n   URL: ${c.url}\n   ${c.text}\n\n`
    if (totalLen + entry.length > maxTokens) break
    output += entry
    totalLen += entry.length
    idx++
  }

  if (idx === 0) {
    output += 'No relevant results found.\n'
  }

  const usedMethod = scored.length > 0 ? scored[0].method : 'none'
  console.log(`[${ts()}] rag: done in ${Date.now() - t0}ms (${totalChunks} chunks → ${idx} kept, method=${usedMethod})`)
  return { context: output, totalChunks, keptChunks: idx, method: usedMethod }
}
