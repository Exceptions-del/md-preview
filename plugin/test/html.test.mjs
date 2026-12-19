import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHtmlDocument, markdownTitle, renderBodyHtml } from '../lib/html.js'

test('自包含文档：无脚本、内联样式、深浅色与 CSP', () => {
  const html = buildHtmlDocument('标题', '# 标题\n\n正文')
  assert.match(html, /^<!doctype html>/i)
  assert.match(html, /<meta charset="utf-8">/)
  assert.match(html, /<meta name="viewport"/)
  assert.match(html, /<style>/)
  assert.match(html, /prefers-color-scheme: dark/)
  assert.match(html, /Content-Security-Policy/)
  assert.equal(/<script/i.test(html), false)
  assert.equal(/<link\b/i.test(html), false)
  assert.equal(/https?:\/\/[^"']+\.(?:css|js)/i.test(html), false)
})

test('原始 HTML 与代码被转义', () => {
  const html = buildHtmlDocument('x', '<script>alert(1)</script>\n\n```html\n</style><img onerror=x>\n```')
  assert.equal(/<script/i.test(html), false)
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('&lt;/style&gt;&lt;img onerror=x&gt;'))
  assert.ok(!html.includes('onerror=x>'))
})

test('危险链接与图片不放行', () => {
  const html = buildHtmlDocument('x', '[点我](javascript:alert(1)) ![图](javascript:alert(1)) [数据](data:text/html,<script>x</script>)')
  assert.equal(html.includes('javascript:'), false)
  assert.equal(/<script/i.test(html), false)
  assert.ok(html.includes('点我'))
})

test('安全链接与图片保留并转义属性', () => {
  const html = buildHtmlDocument('x', '[a](https://example.com/?q="x") ![i](https://example.com/a.png) ![d](data:image/png;base64,AAAA)')
  assert.ok(html.includes('href="https://example.com/?q=&quot;x&quot;"'))
  assert.ok(html.includes('rel="noopener noreferrer"'))
  assert.ok(html.includes('<img src="https://example.com/a.png"'))
  assert.ok(html.includes('<img src="data:image/png;base64,AAAA"'))
})

test('块级元素与 GFM 输出', () => {
  const md = '# 标题\n\n- [x] 完成\n- 待办\n\n| 左 | 右 |\n| :-- | --: |\n| a | 1 |\n\n```js\nlet a = 1\n```\n\n> 引用\n\n---\n'
  const body = renderBodyHtml(md)
  assert.ok(body.includes('<h1>标题</h1>'))
  assert.ok(body.includes('<input type="checkbox" disabled checked>'))
  assert.ok(body.includes('class="task-item"'))
  assert.ok(body.includes('<th style="text-align:right">右</th>'))
  assert.ok(body.includes('<pre class="code"><code class="language-js">let a = 1</code></pre>'))
  assert.ok(body.includes('<blockquote>'))
  assert.ok(body.includes('<hr>'))
})

test('标题优先取第一个一级标题', () => {
  assert.equal(markdownTitle('# 你好 **世界**\n\n正文', 'fallback'), '你好 世界')
  assert.equal(markdownTitle('## 只有二级\n', 'fallback'), 'fallback')
  const title = buildHtmlDocument('<b>&</b>', '正文')
  assert.ok(title.includes('<title>&lt;b&gt;&amp;&lt;/b&gt;</title>'))
})

test('代码块头部、公式与提示块标记', () => {
  const html = buildHtmlDocument('x', '```python\nprint(1)\n```\n\n$E=mc^2$\n\n> [!TIP]\n> 试试看')
  assert.ok(html.includes('<div class="code-well"><div class="code-head"><span class="code-lang">python</span></div>'))
  assert.ok(html.includes('class="math-inline" data-tex="E=mc^2"'))
  assert.ok(html.includes('<div class="alert alert-tip"><div class="alert-title">提示</div>'))
  assert.ok(html.includes('--bg-top: #EBF1FE'))
  assert.ok(html.includes('--code-bg: #EDF0F6'))
})
