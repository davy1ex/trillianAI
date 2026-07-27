import { execFile } from 'child_process'
import { promisify } from 'util'
import path from 'path'
import type { SearchResult, SearchOptions } from './types'

const execFileAsync = promisify(execFile)

const SCRIPT_PATH = path.resolve(__dirname, 'ddg_search.py')

export async function searchDuckDuckGo(opts: SearchOptions): Promise<SearchResult[]> {
  const { query, limit = 10 } = opts

  if (query.length < 2) {
    throw new Error('Query must be at least 2 characters')
  }

  const cappedLimit = Math.max(1, Math.min(limit, 20))

  let stdout: string
  try {
    const result = await execFileAsync('python3', [
      SCRIPT_PATH,
      query,
      String(cappedLimit),
    ], { timeout: 15000 })
    stdout = result.stdout
  } catch (e: any) {
    const fallback = e.stdout || e.stderr || e.message
    try {
      const parsed = JSON.parse(fallback)
      throw new Error(parsed.error ?? fallback)
    } catch {
      throw new Error(fallback)
    }
  }

  const parsed = JSON.parse(stdout)

  if (parsed.error) {
    throw new Error(parsed.error)
  }

  return parsed as SearchResult[]
}
