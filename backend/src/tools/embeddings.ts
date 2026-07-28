import { pipeline } from '@xenova/transformers'

type FeatureExtractor = Awaited<ReturnType<typeof pipeline>>

let extractorPromise: Promise<FeatureExtractor> | null = null
let warmupDone = false

async function getExtractor(): Promise<FeatureExtractor> {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2') as Promise<FeatureExtractor>
  }
  return extractorPromise
}

export async function warmup(): Promise<void> {
  if (warmupDone) return
  warmupDone = true
  console.log('[embeddings] warming up model...')
  const start = Date.now()
  try {
    await getExtractor()
    console.log(`[embeddings] model ready in ${Date.now() - start}ms`)
  } catch (e: any) {
    console.warn(`[embeddings] warmup failed: ${e.message}`)
  }
}

export async function embed(texts: string[]): Promise<number[][]> {
  const ext = await getExtractor()
  const result = await ext(texts, { pooling: 'mean', normalize: true })
  return result.tolist() as number[][]
}

export async function embedWithTimeout(texts: string[], timeoutMs = 10_000): Promise<number[][]> {
  const result = await Promise.race([
    embed(texts),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('embedding timeout')), timeoutMs)),
  ])
  return result
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  return denom === 0 ? 0 : dot / denom
}
