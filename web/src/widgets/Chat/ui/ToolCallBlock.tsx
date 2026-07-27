import { useState } from 'react'
import type { ToolCall } from '../../../entities/message/model/types'
import styles from './Chat.module.css'

function slug(url: string, max = 50): string {
  try {
    const u = new URL(url)
    return u.hostname + u.pathname.replace(/\/$/, '').slice(0, max - u.hostname.length) + (u.pathname.length > max - u.hostname.length ? '…' : '')
  } catch {
    return url.length > max ? url.slice(0, max) + '…' : url
  }
}

function SearchResults({ results, query }: { results: NonNullable<ToolCall['results']>; query: string }) {
  if (results.length === 0) return null
  const [open, setOpen] = useState(false)
  return (
    <div className={styles.pipelineBlock}>
      <button className={styles.pipelineToggle} onClick={() => setOpen(v => !v)} type="button">
        <span className={styles.pipelineIcon}>🔍</span>
        <span className={styles.pipelineLabel}>Found {results.length} results for "{query}"</span>
        <span className={`${styles.pipelineChevron} ${open ? styles.pipelineChevronOpen : ''}`}>▸</span>
      </button>
      {open && (
        <div className={styles.pipelineContent}>
          {results.map((r, i) => (
            <a key={i} className={styles.pipelineLink} href={r.url} target="_blank" rel="noopener noreferrer">
              <div className={styles.pipelineLinkTitle}>{r.title || r.url}</div>
              <div className={styles.pipelineLinkUrl}>{slug(r.url)}</div>
              {r.snippet && <div className={styles.pipelineSnippet}>{r.snippet}</div>}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

function ScrapingStatus({ status, urls, scrapedPages }: { status: string; urls?: string[]; scrapedPages?: NonNullable<ToolCall['scrapedPages']> }) {
  const [open, setOpen] = useState(false)
  const isRunning = status === 'scraping'
  const isDone = status !== 'scraping' && status !== 'searching'
  const total = urls?.length ?? 0
  const done = scrapedPages?.length ?? 0

  if (!isRunning && done === 0 && total === 0) return null

  return (
    <div className={styles.pipelineBlock}>
      <button className={styles.pipelineToggle} onClick={() => setOpen(v => !v)} type="button">
        <span className={styles.pipelineIcon}>📄</span>
        <span className={styles.pipelineLabel}>
          {isRunning ? `Reading ${total} pages…` : `Read ${done} of ${total} pages`}
        </span>
        {isRunning && <span className={styles.pipelineSpinner} />}
        <span className={`${styles.pipelineChevron} ${open ? styles.pipelineChevronOpen : ''}`}>▸</span>
      </button>
      {open && (
        <div className={styles.pipelineContent}>
          {(scrapedPages?.length ? scrapedPages : urls?.map(u => ({ url: u, title: slug(u), textLength: 0 })) ?? []).map((p, i) => (
            <a key={i} className={styles.pipelineLink} href={p.url} target="_blank" rel="noopener noreferrer">
              <div className={styles.pipelineLinkTitle}>{p.title || p.url}</div>
              <div className={styles.pipelineLinkUrl}>{slug(p.url)}</div>
              {'textLength' in p && p.textLength > 0 && (
                <div className={styles.pipelineSnippet}>{Math.round(p.textLength / 1000)}KB extracted</div>
              )}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

function RagStatus({ status, totalChunks, keptChunks, method }: { status: string; totalChunks?: number; keptChunks?: number; method?: string }) {
  const isRunning = status === 'rag' || status === 'scraping'

  if (isRunning && totalChunks) {
    return (
      <div className={styles.pipelineBlock}>
        <div className={styles.pipelineToggle} style={{ cursor: 'default' }}>
          <span className={styles.pipelineIcon}>🧠</span>
          <span className={styles.pipelineLabel}>Scoring {totalChunks} chunks…</span>
          <span className={styles.pipelineSpinner} />
        </div>
      </div>
    )
  }

  if (isRunning) {
    return (
      <div className={styles.pipelineBlock}>
        <div className={styles.pipelineToggle} style={{ cursor: 'default' }}>
          <span className={styles.pipelineIcon}>🧠</span>
          <span className={styles.pipelineLabel}>Analyzing content with embeddings…</span>
          <span className={styles.pipelineSpinner} />
        </div>
      </div>
    )
  }

  if (!totalChunks) return null

  return (
    <div className={styles.pipelineBlock}>
      <div className={styles.pipelineToggle} style={{ cursor: 'default' }}>
        <span className={styles.pipelineIcon}>🧠</span>
        <span className={styles.pipelineLabel}>
          Analyzed {totalChunks} chunks → kept {keptChunks} ({method === 'semantic' ? 'embeddings' : 'tf-idf'})
        </span>
      </div>
    </div>
  )
}

function InferencingStatus({ status }: { status: string }) {
  if (status !== 'inferencing') return null

  return (
    <div className={styles.pipelineBlock}>
      <div className={styles.pipelineToggle} style={{ cursor: 'default' }}>
        <span className={styles.pipelineIcon}>⚡</span>
        <span className={styles.pipelineLabel}>Generating answer with search context…</span>
      </div>
    </div>
  )
}

export function ToolCallBlock({ toolCall }: { toolCall: ToolCall }) {
  return (
    <div className={styles.toolCall}>
      <SearchResults results={toolCall.results ?? []} query={toolCall.query} />
      <ScrapingStatus
        status={toolCall.status}
        urls={toolCall.urls}
        scrapedPages={toolCall.scrapedPages}
      />
      <RagStatus
        status={toolCall.status}
        totalChunks={toolCall.totalChunks}
        keptChunks={toolCall.keptChunks}
        method={toolCall.method}
      />
      <InferencingStatus status={toolCall.status} />
    </div>
  )
}
