import { CopyButton } from './CopyButton'

interface CodeBlockProps {
  className?: string
  children: React.ReactNode
}

export function CodeBlock({ className, children }: CodeBlockProps) {
  const language = className?.replace('language-', '') ?? ''
  const code = String(children).replace(/\n$/, '')

  return (
    <div
      style={{
        margin: '12px 0',
        borderRadius: 8,
        overflow: 'hidden',
        border: '1px solid var(--border)',
        background: 'var(--code-bg)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 12px',
          fontSize: 12,
          color: 'var(--text)',
          borderBottom: '1px solid var(--border)',
          fontFamily: 'var(--sans)',
        }}
      >
        <span>{language || 'code'}</span>
        <CopyButton text={code} />
      </div>
      <pre
        style={{
          margin: 0,
          padding: '12px 16px',
          overflow: 'auto',
          fontSize: 14,
          lineHeight: 1.5,
          fontFamily: 'var(--mono)',
          color: 'var(--text-h)',
        }}
      >
        <code>{children}</code>
      </pre>
    </div>
  )
}