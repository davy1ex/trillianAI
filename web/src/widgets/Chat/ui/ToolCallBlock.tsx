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

function FileOperationStatus({ toolCall }: { toolCall: ToolCall }) {
  if (!toolCall.path && !toolCall.files) return null
  const [open, setOpen] = useState(false)
  const turnLabel = toolCall.turn && toolCall.maxTurn ? ` [${toolCall.turn}/${toolCall.maxTurn}]` : ''

  const label = toolCall.tool === 'file_write' ? '📝'
    : toolCall.tool === 'file_read' ? '📖'
    : toolCall.tool === 'file_edit' ? '✏️'
    : toolCall.tool === 'file_delete' ? '🗑️'
    : toolCall.tool === 'file_list' ? '📂'
    : '📄'

  const action = toolCall.tool === 'file_write' ? 'Written'
    : toolCall.tool === 'file_read' ? 'Read'
    : toolCall.tool === 'file_edit' ? 'Edited'
    : toolCall.tool === 'file_delete' ? 'Deleted'
    : toolCall.tool === 'file_list' ? 'Listed'
    : ''

  if (toolCall.files) {
    return (
      <div className={styles.fileOpBlock}>
        <button className={styles.pipelineToggle} onClick={() => setOpen(v => !v)} type="button">
          <span className={styles.pipelineIcon}>{label}</span>
          <span className={styles.pipelineLabel}>{toolCall.files.length} files in sandbox{turnLabel}</span>
          <span className={`${styles.pipelineChevron} ${open ? styles.pipelineChevronOpen : ''}`}>▸</span>
        </button>
        {open && (
          <div className={styles.pipelineContent}>
            {toolCall.files.map((f, i) => (
              <div key={i} className={styles.fileOpPreview}><code>{f.path}</code> <span style={{ opacity: 0.5, fontSize: '11px' }}>({f.language})</span></div>
            ))}
          </div>
        )}
      </div>
    )
  }

  const details = toolCall.size ? `${toolCall.size} B` : toolCall.changes ? `${toolCall.changes} change` : ''
  const hasContent = !!toolCall.content
  const isStreamingWrite = toolCall.tool === 'file_write' && hasContent && toolCall.status !== 'done'

  return (
    <div className={styles.fileOpBlock}>
      <button className={styles.pipelineToggle} onClick={() => setOpen(v => !v)} type="button">
        <span className={styles.pipelineIcon}>{label}</span>
        <span className={styles.pipelineLabel}>{action} {toolCall.path}{details ? ` (${details})` : ''}{turnLabel}{isStreamingWrite ? ' ✍️' : ''}</span>
        {hasContent && !isStreamingWrite && (
          <span className={`${styles.pipelineChevron} ${open ? styles.pipelineChevronOpen : ''}`}>▸</span>
        )}
      </button>
      {(isStreamingWrite || (open && hasContent)) && (
        <pre className={styles.fileOpPreview}><code>{toolCall.content}</code></pre>
      )}
    </div>
  )
}

export function ToolCallBlock({ toolCall }: { toolCall: ToolCall }) {
  const isFileOp = ['file_write', 'file_read', 'file_edit', 'file_delete', 'file_list'].includes(toolCall.tool)

  if (isFileOp) {
    return (
      <div className={styles.toolCall}>
        <FileOperationStatus toolCall={toolCall} />
      </div>
    )
  }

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
