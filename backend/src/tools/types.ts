export interface SearchResult {
  title: string
  url: string
  snippet: string
  content?: string
}

export interface SearchOptions {
  query: string
  limit?: number
}

export interface RagOptions {
  query: string
  results: SearchResult[]
  maxTokens?: number
}

export interface ScrapeResult {
  url: string
  title: string
  content: string
  excerpt: string
  textLength: number
  error?: string
}
