import { useState } from 'react'
import { ArtifactsPanel } from '../../ArtifactsPanel'
import styles from './RightSidebar.module.css'

interface RightSidebarProps {
  conversationId: string | null
  onToggle?: () => void
}

type Tab = 'sources' | 'artifacts'

export function RightSidebar({ conversationId, onToggle }: RightSidebarProps) {
  const [activeTab, setActiveTab] = useState<Tab>('artifacts')

  return (
    <aside className={styles.sidebar}>
      <div className={styles.header}>
        <div className={styles.headerTabs}>
          <button
            className={`${styles.tab} ${activeTab === 'sources' ? styles.tabActive : ''}`}
            onClick={() => setActiveTab('sources')}
            type="button"
          >
            Sources
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'artifacts' ? styles.tabActive : ''}`}
            onClick={() => setActiveTab('artifacts')}
            type="button"
          >
            Artifacts
          </button>
        </div>
        <div className={styles.headerActions}>
          {onToggle && (
            <button className={styles.toggleBtn} onClick={onToggle} type="button">▶</button>
          )}
        </div>
      </div>

      <div className={styles.body}>
        {activeTab === 'sources' && (
          <div className={styles.sectionPlaceholder}>Sources (soon)</div>
        )}
        {activeTab === 'artifacts' && (
          <ArtifactsPanel conversationId={conversationId} />
        )}
      </div>
    </aside>
  )
}
