import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { CodeBlock } from './CodeBlock'

interface MarkdownProps {
  children: string
}

export function Markdown({ children }: MarkdownProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rehypePlugins={[rehypeHighlight] as any}
      components={{
        code({ className, children, ...props }) {
          const isInline = !className
          if (isInline) {
            return (
              <code
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: '0.85em',
                  padding: '2px 6px',
                  borderRadius: 4,
                  background: 'var(--code-bg)',
                  color: 'var(--text-h)',
                }}
                {...props}
              >
                {children}
              </code>
            )
          }
          return <CodeBlock className={className}>{children}</CodeBlock>
        },
        pre({ children }) {
          return <>{children}</>
        },
        table({ children }) {
          return (
            <div style={{ overflow: 'auto', margin: '12px 0' }}>
              <table
                style={{
                  borderCollapse: 'collapse',
                  width: '100%',
                  fontSize: 14,
                  lineHeight: 1.5,
                }}
              >
                {children}
              </table>
            </div>
          )
        },
        th({ children }) {
          return (
            <th
              style={{
                border: '1px solid var(--border)',
                padding: '8px 12px',
                background: 'var(--code-bg)',
                color: 'var(--text-h)',
                fontWeight: 600,
                textAlign: 'left',
                fontFamily: 'var(--heading)',
              }}
            >
              {children}
            </th>
          )
        },
        td({ children }) {
          return (
            <td
              style={{
                border: '1px solid var(--border)',
                padding: '8px 12px',
                color: 'var(--text)',
              }}
            >
              {children}
            </td>
          )
        },
        a({ href, children }) {
          return (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'underline' }}
            >
              {children}
            </a>
          )
        },
        blockquote({ children }) {
          return (
            <blockquote
              style={{
                margin: '12px 0',
                padding: '8px 16px',
                borderLeft: '3px solid var(--border)',
                color: 'var(--text)',
                fontStyle: 'italic',
              }}
            >
              {children}
            </blockquote>
          )
        },
        h1({ children }) {
          return (
            <h1
              style={{
                fontSize: 22,
                fontWeight: 600,
                margin: '16px 0 8px',
                color: 'var(--text-h)',
                fontFamily: 'var(--heading)',
              }}
            >
              {children}
            </h1>
          )
        },
        h2({ children }) {
          return (
            <h2
              style={{
                fontSize: 19,
                fontWeight: 600,
                margin: '14px 0 6px',
                color: 'var(--text-h)',
                fontFamily: 'var(--heading)',
              }}
            >
              {children}
            </h2>
          )
        },
        h3({ children }) {
          return (
            <h3
              style={{
                fontSize: 17,
                fontWeight: 600,
                margin: '12px 0 4px',
                color: 'var(--text-h)',
                fontFamily: 'var(--heading)',
              }}
            >
              {children}
            </h3>
          )
        },
        ul({ children }) {
          return (
            <ul style={{ margin: '8px 0', paddingLeft: 24, color: 'var(--text)' }}>
              {children}
            </ul>
          )
        },
        ol({ children }) {
          return (
            <ol style={{ margin: '8px 0', paddingLeft: 24, color: 'var(--text)' }}>
              {children}
            </ol>
          )
        },
        li({ children }) {
          return <li style={{ margin: '4px 0', lineHeight: 1.6 }}>{children}</li>
        },
        p({ children }) {
          return <p style={{ margin: '8px 0', lineHeight: 1.7 }}>{children}</p>
        },
        hr() {
          return (
            <hr
              style={{
                margin: '16px 0',
                border: 'none',
                borderTop: '1px solid var(--border)',
              }}
            />
          )
        },
      }}
    >
      {children}
    </ReactMarkdown>
  )
}