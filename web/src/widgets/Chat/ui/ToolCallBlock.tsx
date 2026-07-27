import type { ToolCall } from '../../../entities/message/model/types'
import styles from './Chat.module.css'

export function ToolCallBlock({ toolCall }: { toolCall: ToolCall }) {
  const isSearching = toolCall.status === 'searching'

  return (
    <div className={styles.reasoning}>
      <div className={styles.reasoningToggle} style={{ cursor: 'default' }}>
        <span className={styles.reasoningIcon}>
          {isSearching ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 2L18 12 10 22" />
              <path d="M4 12h14" />
            </svg>
          )}
        </span>
        <span className={styles.reasoningLabel}>
          {isSearching ? `Searching: ${toolCall.query}` : `Searched: ${toolCall.query}`}
        </span>
      </div>
    </div>
  )
}
