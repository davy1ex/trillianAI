import styles from './TopBar.module.css'

interface TopBarProps {
  title: string
}

export function TopBar({ title }: TopBarProps) {
  return (
    <div className={styles.topbar}>
      <span className={styles.title}>{title}</span>
    </div>
  )
}
