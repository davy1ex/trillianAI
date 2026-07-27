import type { ToolCall } from '../../../entities/message/model/types'
import styles from './Chat.module.css'

const STATUS_LABELS: Record<string, string> = {
  searching: 'Searching web',
  scraping: 'Reading pages',
  rag: 'Analyzing content',
  inferencing: 'Generating answer',
  done: 'Search complete',
}

export function ToolCallBlock({ toolCall }: { toolCall: ToolCall }) {
  const label = STATUS_LABELS[toolCall.status] ?? toolCall.status

  return (
    <div className={styles.reasoning}>
      <div className={styles.reasoningToggle} style={{ cursor: 'default' }}>
        <span className={styles.reasoningIcon}>
          {toolCall.status === 'done' ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 2L18 12 10 22" />
              <path d="M4 12h14" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
          )}
        </span>
        <span className={styles.reasoningLabel}>
          {label}: {toolCall.query}
        </span>
      </div>
    </div>
  )
}
