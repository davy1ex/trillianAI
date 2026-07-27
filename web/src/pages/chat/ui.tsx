import { useEffect, useState } from 'react'
import { Chat } from '../../widgets/Chat'
import { Sidebar } from '../../widgets/Sidebar'
import { initializePage } from './api/init'
import styles from './ui.module.css'

export const ChatPage = () => {
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    initializePage().finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className={styles.page}>
        <div className={styles.loading}>Загрузка...</div>
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <Sidebar />
      <div className={styles.content}>
        <Chat />
      </div>
    </div>
  )
}
