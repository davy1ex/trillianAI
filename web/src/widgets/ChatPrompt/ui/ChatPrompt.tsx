import { useRef, useEffect, useState } from 'react'
import styles from './ChatPrompt.module.css'

interface ChatPromptProps {
  input: string
  onInputChange: (value: string) => void
  isStreaming: boolean
  onSend: () => void
  onStop: () => void
}

export const ChatPrompt = ({ input, onInputChange, isStreaming, onSend, onStop }: ChatPromptProps) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const expandedRef = useRef<HTMLTextAreaElement>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!isStreaming && textareaRef.current) {
      textareaRef.current.focus()
    }
  }, [isStreaming])

  useEffect(() => {
    if (expanded && expandedRef.current) {
      expandedRef.current.focus()
    }
  }, [expanded])

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onInputChange(e.target.value)
    const el = e.target
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      onSend()
    }
  }

  useEffect(() => {
    const el = textareaRef.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 'px'
    }
  }, [input])

  return (
    <>
      <div className={styles.inputArea}>
        <textarea
          ref={textareaRef}
          className={styles.input}
          value={input}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder="Input prompt..."
          rows={1}
        />
        <div className={styles.actions}>
          <button
            className={styles.expandButton}
            onClick={() => setExpanded(true)}
            type="button"
            title="Expand"
          >
            ⛶
          </button>
          <button
            className={styles.sendButton}
            onClick={isStreaming ? onStop : onSend}
            disabled={!isStreaming && !input.trim()}
            type="button"
          >
            {isStreaming ? '■' : '→'}
          </button>
        </div>
      </div>
      {expanded && (
        <div className={styles.overlay}>
          <div className={styles.expandedArea}>
            <button
              className={styles.closeButton}
              onClick={() => setExpanded(false)}
              type="button"
              title="Close"
            >
              ✕
            </button>
            <textarea
              ref={expandedRef}
              className={styles.expandedInput}
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Input prompt..."
            />
            <div className={styles.actions}>
              <button
                className={styles.sendButton}
                onClick={isStreaming ? onStop : onSend}
                disabled={!isStreaming && !input.trim()}
                type="button"
              >
                {isStreaming ? '■' : '→'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
