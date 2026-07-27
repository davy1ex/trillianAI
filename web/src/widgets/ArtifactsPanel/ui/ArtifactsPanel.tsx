import { useState, useEffect, useCallback } from 'react'
import { fetchArtifacts, readArtifact, getDownloadUrl } from '../../../shared/api/artifacts'
import type { ArtifactFile, ArtifactReadResult } from '../../../shared/api/artifacts'
import styles from './ArtifactsPanel.module.css'

interface ArtifactsPanelProps {
  conversationId: string | null
}

export function ArtifactsPanel({ conversationId }: ArtifactsPanelProps) {
  const [files, setFiles] = useState<ArtifactFile[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [preview, setPreview] = useState<ArtifactReadResult | null>(null)
  const [loading, setLoading] = useState(false)

  const loadFiles = useCallback(async () => {
    if (!conversationId) { setFiles([]); return }
    setLoading(true)
    try {
      const list = await fetchArtifacts(conversationId)
      setFiles(list)
    } catch { setFiles([]) }
    setLoading(false)
  }, [conversationId])

  useEffect(() => {
    setSelected(null)
    setPreview(null)
    loadFiles()
  }, [loadFiles])

  const handleSelect = async (path: string) => {
    if (!conversationId) return
    if (selected === path && preview) {
      setSelected(null)
      setPreview(null)
      return
    }
    setSelected(path)
    try {
      const result = await readArtifact(conversationId, path)
      setPreview(result)
    } catch {
      setPreview(null)
    }
  }

  const handleDownload = (path: string) => {
    if (!conversationId) return
    const a = document.createElement('a')
    a.href = getDownloadUrl(conversationId, path)
    a.download = path
    a.click()
  }

  const langToIcon: Record<string, string> = {
    markdown: '📝',
    typescript: '🟦',
    javascript: '🟨',
    python: '🐍',
    json: '📋',
    css: '🎨',
    html: '🌐',
    text: '📄',
  }

  return (
    <>
      <div className={styles.list}>
        {files.length === 0 && !loading && (
          <div className={styles.empty}>No files yet</div>
        )}
        {files.map((f) => (
          <button
            key={f.path}
            className={`${styles.fileItem} ${selected === f.path ? styles.fileItemActive : ''}`}
            onClick={() => handleSelect(f.path)}
            type="button"
          >
            <span className={styles.fileIcon}>{langToIcon[f.language] ?? '📄'}</span>
            <span className={styles.fileName}>{f.path}</span>
            <span className={styles.fileLang}>{f.language}</span>
            <div className={styles.fileActions}>
              <span className={styles.actionBtn} onClick={(e) => { e.stopPropagation(); handleDownload(f.path) }} title="Download">
                ⬇
              </span>
            </div>
          </button>
        ))}
      </div>

      {preview && (
        <div className={styles.preview}>
          <div className={styles.previewHeader}>
            <span>{preview.path}</span>
            <button
              className={styles.actionBtn}
              onClick={() => { setSelected(null); setPreview(null) }}
              type="button"
              title="Close preview"
            >
              ✕
            </button>
          </div>
          <pre className={styles.previewCode}><code>{preview.content}</code></pre>
        </div>
      )}
    </>
  )
}
