import { JSDOM } from 'jsdom'
import { Readability } from '@mozilla/readability'
import type { ScrapeResult } from './types'

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
const FETCH_TIMEOUT = 15_000
const MAX_URLS = 10

export async function scrapeUrls(urls: string[]): Promise<ScrapeResult[]> {
  if (urls.length === 0) return []
  const limited = urls.slice(0, MAX_URLS)

  const results = await Promise.allSettled(
    limited.map(url => scrapeSingle(url))
  )

  return results.map((r, i) => {
    const url = limited[i]
    if (r.status === 'rejected') {
      return { url, title: '', content: '', excerpt: '', textLength: 0, error: r.reason instanceof Error ? r.reason.message : 'Unknown error' }
    }
    return r.value
  })
}

async function scrapeSingle(url: string): Promise<ScrapeResult> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
  })

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText}`)
  }

  const html = await res.text()

  const dom = new JSDOM(html, { url })
  const reader = new Readability(dom.window.document)
  const article = reader.parse()

  if (!article || !article.content) {
    throw new Error('Could not extract content from page')
  }

  const textContent = article.textContent.trim()
  const excerpt = textContent.slice(0, 300).replace(/\s+/g, ' ').trim()

  return {
    url,
    title: article.title || '',
    content: textContent,
    excerpt: excerpt + (textContent.length > 300 ? '...' : ''),
    textLength: textContent.length,
  }
}
