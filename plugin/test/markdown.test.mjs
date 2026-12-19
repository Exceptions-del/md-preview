import test from 'node:test'
import assert from 'node:assert/strict'
import { parseInline, parseMarkdown, plainInline } from '../lib/markdown.js'

test('标题、段落与分隔线', () => {
  const ast = parseMarkdown('# 一级\n\n一段文字。\n\n---\n\n## 二级 ##')
  assert.equal(ast[0].type, 'heading')
  assert.equal(ast[0].level, 1)
  assert.equal(plainInline(ast[0].inline), '一级')
  assert.equal(ast[1].type, 'paragraph')
  assert.equal(ast[2].type, 'hr')
  assert.equal(ast[3].level, 2)
  assert.equal(plainInline(ast[3].inline), '二级')
})

test('围栏代码块保留内容与语言', () => {
  const ast = parseMarkdown('```js\nconst a = 1 < 2\n```\n')
  assert.deepEqual(ast, [{ type: 'code', lang: 'js', text: 'const a = 1 < 2' }])
})

test('引用与嵌套列表、任务项', () => {
  const ast = parseMarkdown('> 引用 **粗体**\n\n- [ ] 待办\n- 第二项\n  - 嵌套\n\n1. 一\n2. 二\n')
  assert.equal(ast[0].type, 'blockquote')
  assert.equal(plainInline(ast[0].children[0].inline), '引用 粗体')
  const list = ast[1]
  assert.equal(list.type, 'list')
  assert.equal(list.items.length, 2)
  assert.equal(list.items[0].task, false)
  assert.equal(list.items[1].blocks[1].type, 'list')
  assert.equal(list.items[1].blocks[1].items[0].blocks[0].inline[0].text, '嵌套')
  assert.equal(ast[2].ordered, true)
  assert.equal(ast[2].start, 1)
})

test('表格与对齐', () => {
  const ast = parseMarkdown('| 名称 | 值 |\n| :--- | ---: |\n| a | 1 |\n| b | 2 |\n')
  const table = ast[0]
  assert.equal(table.type, 'table')
  assert.deepEqual(table.align, ['left', 'right'])
  assert.equal(plainInline(table.header[1]), '值')
  assert.equal(table.rows.length, 2)
  assert.equal(plainInline(table.rows[0][0]), 'a')
})

test('行内语法', () => {
  const nodes = parseInline('a **b** *c* ~~d~~ `e` [f](https://x.test) ![g](data:image/png;base64,AAAA) <https://y.test>')
  const text = nodes.map((node) => node.type).join(',')
  assert.match(text, /strong/)
  assert.match(text, /em/)
  assert.match(text, /del/)
  assert.match(text, /code/)
  assert.match(text, /link/)
  assert.match(text, /image/)
  assert.equal(nodes.filter((node) => node.type === 'link').length, 2)
  assert.equal(nodes.find((node) => node.type === 'image').alt, 'g')
})

test('原始 HTML 只当普通文字', () => {
  const ast = parseMarkdown('<script>alert(1)</script>\n')
  assert.equal(ast[0].type, 'paragraph')
  assert.equal(plainInline(ast[0].inline), '<script>alert(1)</script>')
})

test('转义与换行', () => {
  const nodes = parseInline('a\\*b\\* c\nd')
  assert.equal(nodes[0].type, 'text')
  assert.equal(nodes[0].text, 'a*b* c')
  assert.equal(nodes[1].type, 'br')
  assert.equal(nodes[2].text, 'd')
})

test('畸形输入不会卡住或抛错', () => {
  const samples = ['**', '*a', '`a', '[a](', '![x](', '>'.repeat(500), '- '.repeat(500), '*'.repeat(2000), '`'.repeat(100)]
  for (const sample of samples) {
    const started = Date.now()
    const ast = parseMarkdown(sample)
    parseInline(sample)
    assert.ok(Array.isArray(ast))
    assert.ok(Date.now() - started < 2000, `samples timeout: ${sample.slice(0, 10)}`)
  }
})

test('行内与块级公式', () => {
  const inline = parseInline('花 $x + y$ 元，价格 $5 和 $10 不当公式')
  assert.equal(inline[1].type, 'math')
  assert.equal(inline[1].tex, 'x + y')
  assert.ok(inline.some((node) => node.type === 'text' && node.text.includes('$5 和 $10')))
  const ast = parseMarkdown('$$\n\\int_0^1 x dx\n$$\n\n\\[a^2 + b^2\\]\n')
  assert.equal(ast[0].type, 'math')
  assert.equal(ast[0].display, true)
  assert.ok(ast[0].tex.includes('int_0^1'))
  assert.equal(ast[1].type, 'math')
  assert.equal(ast[1].tex, 'a^2 + b^2')
})

test('GitHub 提示块', () => {
  const ast = parseMarkdown('> [!WARNING]\n> 小心这个操作\n')
  assert.equal(ast[0].type, 'blockquote')
  assert.equal(ast[0].alert, 'warning')
  assert.equal(plainInline(ast[0].children[0].inline), '小心这个操作')
  const plain = parseMarkdown('> 普通引用\n')
  assert.equal(plain[0].alert, '')
})
