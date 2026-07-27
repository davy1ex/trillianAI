import { useState } from 'react'
import type { PlanTask } from '../../../entities/message'
import styles from './Chat.module.css'

export function PlanBlock({ tasks }: { tasks: PlanTask[] }) {
  const [open, setOpen] = useState(true)
  const done = tasks.filter(t => t.status === 'completed').length
  const cancelled = tasks.filter(t => t.status === 'cancelled').length

  if (tasks.length === 0) return null

  return (
    <div className={styles.pipelineBlock}>
      <button className={styles.pipelineToggle} onClick={() => setOpen(v => !v)} type="button">
        <span className={styles.pipelineIcon}>📋</span>
        <span className={styles.pipelineLabel}>Plan ({done}/{tasks.length}){cancelled > 0 ? ` (${cancelled} skipped)` : ''}</span>
        <span className={`${styles.pipelineChevron} ${open ? styles.pipelineChevronOpen : ''}`}>▸</span>
      </button>
      {open && (
        <div className={styles.pipelineContent}>
          {tasks.map((task, i) => (
            <div key={i} className={styles.pipelineLink} style={{ cursor: 'default', display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px' }}>
              <span style={{ fontFamily: 'monospace', fontSize: 13, color: task.status === 'completed' ? 'var(--accent)' : 'var(--text)', opacity: task.status === 'completed' ? 0.8 : task.status === 'cancelled' ? 0.4 : 0.5 }}>
                {task.status === 'completed' ? '[x]' : task.status === 'cancelled' ? '[-]' : '[ ]'}
              </span>
              <span style={{ fontSize: 13, color: 'var(--text)', textDecoration: task.status === 'completed' ? 'line-through' : 'none', opacity: task.status === 'completed' ? 0.6 : task.status === 'cancelled' ? 0.4 : 1 }}>
                {task.description}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
