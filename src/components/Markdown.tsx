import { memo, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Copy, Check } from 'lucide-react'
import '../styles/markdown.css'

function CopyText({ text }: { text: () => string }) {
  const [feedback, setFeedback] = useState('')
  return (
    <button
      type="button"
      className="copy-md"
      title="复制原文"
      onBlur={() => setFeedback('')}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text())
          setFeedback('已复制')
        } catch {
          setFeedback('请手动复制')
        }
      }}
    >
      {feedback === '已复制' ? <Check size={13} /> : <Copy size={13} />}
      {feedback || '复制'}
    </button>
  )
}

const CodeBlock: NonNullable<Components['pre']> = ({ children, node }) => {
  const ref = useRef<HTMLPreElement>(null)
  const el = node?.children[0]
  const language =
    el?.type === 'element' ? String(el.properties.className ?? '').replace(/^language-/, '') : ''
  return (
    <div className="md-code">
      <div className="between">
        <small>{language || '代码'}</small>
        <CopyText text={() => ref.current?.textContent ?? ''} />
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}

const components: Components = {
  pre: CodeBlock,
  table: ({ children }) => (
    <div className="md-table">
      <table>{children}</table>
    </div>
  ),
  // Local transcripts are untrusted. Never fetch remote images on read.
  img: ({ alt }) => <span className="md-image">[图片{alt ? ' · ' + alt : ''}]</span>,
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a href={href} title={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
}
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
})

export function Message({ author, text }: { author: string; text: string }) {
  const [raw, setRaw] = useState(false)
  return (
    <section className="chat-message">
      <div className="between">
        <strong>{author}</strong>
        <div className="actions">
          <button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>
            {raw ? '预览' : '原文'}
          </button>
          <CopyText text={() => text} />
        </div>
      </div>
      {raw ? <pre className="md-source">{text}</pre> : <Markdown text={text} />}
    </section>
  )
}
