import { useEffect, useState, useCallback } from 'react'
import { Chat } from '../../widgets/Chat'
import { Sidebar } from '../../widgets/Sidebar'
import { TopBar } from '../../widgets/TopBar'
import { RightSidebar } from '../../widgets/RightSidebar'
import { useConversationStore } from '../../entities/conversation'
import { initializePage } from './api/init'
import styles from './ui.module.css'

export const ChatPage = () => {
  const [loading, setLoading] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false)

  const activeConversationId = useConversationStore((s) => s.activeConversationId)
  const conversations = useConversationStore((s) => s.conversations)

  useEffect(() => {
    setLoading(true)
    initializePage().finally(() => setLoading(false))
  }, [])

  const activeTitle = useCallback(() => {
    if (!activeConversationId) return 'Trillian'
    const conv = conversations.find((c) => c.id === activeConversationId)
    return conv?.title ?? 'Trillian'
  }, [activeConversationId, conversations])

  if (loading) {
    return (
      <div className={styles.page}>
        <div className={styles.loading}>Загрузка...</div>
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <TopBar title={activeTitle()} />
      <div className={styles.body}>
        {sidebarOpen && (
          <Sidebar onToggle={() => setSidebarOpen(false)} />
        )}
        {!sidebarOpen && (
          <button
            className={styles.sidebarTab}
            onClick={() => setSidebarOpen(true)}
            type="button"
            title="Show sidebar"
          >
            ☰
          </button>
        )}
        <div className={styles.content}>
          <Chat />
        </div>
        {rightSidebarOpen && activeConversationId && (
          <RightSidebar
            conversationId={activeConversationId}
            onToggle={() => setRightSidebarOpen(false)}
          />
        )}
        {!rightSidebarOpen && (
          <button
            className={styles.rightTab}
            onClick={() => setRightSidebarOpen(true)}
            type="button"
            title="Show right sidebar"
          >
            📁
          </button>
        )}
      </div>
    </div>
  )
}
