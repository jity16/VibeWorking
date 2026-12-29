import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Markdown } from './Markdown'

function render(text: string) {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(<Markdown text={text} />)
  return host
}
describe('Markdown display', () => {
  it('renders Chinese lists, headings, tables, inline code and fenced code', () => {
    const host = render(
      [
        '## 分析模型怎么选',
        '',
        '- **先看设置**，再选 `model`。',
        '- [x] 已核对',
        '',
        '> 引用',
        '',
        '| 项目 | 结果 |',
        '| --- | --- |',
        '| A | 成功 |',
        '',
        '~~~ts',
        'const value = 1',
        '~~~',
      ].join('\n'),
    )
    expect(host.querySelector('h2')?.textContent).toBe('分析模型怎么选')
    expect(host.querySelector('li strong')?.textContent).toBe('先看设置')
    expect(host.querySelector('li code')?.textContent).toBe('model')
    expect(host.querySelector('input[disabled][checked]')).not.toBeNull()
    expect(host.querySelector('blockquote')?.textContent).toContain('引用')
    expect(host.querySelector('table tbody')?.textContent).toContain('成功')
    expect(host.querySelector('pre code')?.textContent).toContain('const value = 1')
  })
  it('does not load remote images or activate arbitrary markup and links', () => {
    const host = render(
      '<script>alert(1)</script>\n\n![alt](https://invalid.example/test.png) [unsafe](javascript:alert) [ok](https://example.com)',
    )
    expect(host.querySelector('script,img')).toBeNull()
    expect(host.querySelectorAll('a')).toHaveLength(1)
    expect(host.querySelector('a')?.rel).toContain('noopener')
  })
})
