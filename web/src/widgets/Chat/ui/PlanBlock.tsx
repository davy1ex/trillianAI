import { useState } from 'react'
import type { PlanTask } from '../../../entities/message'
import styles from './Chat.module.css'

export function PlanBlock({ tasks }: { tasks: PlanTask[] }) {
  const [open, setOpen] = useState(true)
  const done = tasks.filter(t => t.status === 'completed').length

  if (tasks.length === 0) return null

  return (
    <div className={styles.pipelineBlock}>
      <button className={styles.pipelineToggle} onClick={() => setOpen(v => !v)} type="button">
        <span className={styles.pipelineIcon}>📋</span>
        <span className={styles.pipelineLabel}>Plan ({done}/{tasks.length})</span>
        <span className={`${styles.pipelineChevron} ${open ? styles.pipelineChevronOpen : ''}`}>▸</span>
      </button>
      {open && (
        <div className={styles.pipelineContent}>
          {tasks.map((task, i) => (
            <div key={i} className={styles.pipelineLink} style={{ cursor: 'default', display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px' }}>
              <span style={{ fontFamily: 'monospace', fontSize: 13, color: task.status === 'completed' ? 'var(--accent)' : 'var(--text)', opacity: task.status === 'completed' ? 0.8 : 0.5 }}>
                {task.status === 'completed' ? '[x]' : '[ ]'}
              </span>
              <span style={{ fontSize: 13, color: 'var(--text)', textDecoration: task.status === 'completed' ? 'line-through' : 'none', opacity: task.status === 'completed' ? 0.6 : 1 }}>
                {task.description}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
