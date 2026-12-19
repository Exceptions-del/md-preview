import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeDocument, buildView, componentStats, PANEL_LIMITS } from '../lib/native.js'

const CAPS = {
  locale: 'zh-CN',
  components: [
    'stack', 'row', 'text', 'form', 'textField', 'actions', 'divider', 'callout', 'table', 'list',
    'image', 'metric', 'codeBlock', 'spacer', 'tabs', 'badge', 'chart', 'progress', 'compare', 'steps', 'keyValue', 'emptyState', 'gallery',
    'options', 'confirm',
  ],
  features: ['files'],
}

function docOf(text, name = '测试.md') {
  const prepared = analyzeDocument(text)
  return { name, text, pages: prepared.pages }
}

function viewFor(text, state = {}, caps = CAPS) {
  return buildView({ doc: docOf(text), state, caps })
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach((item) => walk(item, visit)); return }
  visit(node)
  if (Array.isArray(node.children)) node.children.forEach((child) => walk(child, visit))
}

function assertBudget(view, label) {
  const bytes = Buffer.byteLength(JSON.stringify(view))
  const stats = componentStats(view)
  assert.ok(bytes <= PANEL_LIMITS.bytes, `${label}: bytes ${bytes}`)
  assert.ok(stats.components <= PANEL_LIMITS.components, `${label}: components ${stats.components}`)
  assert.ok(stats.spans <= PANEL_LIMITS.spans, `${label}: spans ${stats.spans}`)
  walk(view, (node) => {
    if (Array.isArray(node.children)) assert.ok(node.children.length <= 32, `${label}: ${node.type} children ${node.children.length}`)
    if (node.type === 'text') {
      const chars = Array.from(String(node.text ?? '')).length
      assert.ok(chars <= 2000, `${label}: text ${chars} chars`)
      if (Array.isArray(node.spans)) assert.ok(node.spans.length <= 32, `${label}: spans per text`)
    }
  })
}

test('样例文档渲染在面板预算内', () => {
  const md = '# 标题\n\n一段 **粗体** 和 `code`、[链接](https://example.com)。\n\n- 项目\n  - 嵌套\n\n```js\nconst a = 1\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n---\n\n> 引用\n'
  const view = viewFor(md)
  assert.equal(view.v, 2)
  assertBudget(view, 'sample')
  const actions = view.children.flatMap((child) => (child.type === 'actions' ? child.items : []))
  assert.ok(actions.some((item) => item.action === 'pick'))
  assert.ok(actions.some((item) => item.action === 'exportHtml'))
  assert.ok(view.children.some((child) => child.type === 'form'))
})

test('长文档自动分页且每页都在预算内', () => {
  const md = Array.from({ length: 300 }, (_, i) => `## 标题 ${i}\n\n这是第 ${i} 段，**加粗** 和 \`code\` 以及 [链接](https://example.com/${i})。`).join('\n\n')
  const doc = docOf(md)
  assert.ok(doc.pages.length > 1)
  for (let page = 0; page < doc.pages.length; page += 1) {
    const view = buildView({ doc, state: { page }, caps: CAPS })
    assertBudget(view, `page ${page}`)
  }
})

test('超长段落与代码块会被切块', () => {
  const long = '很长的一段话。'.repeat(1200)
  const prepared = analyzeDocument(`\`\`\`\n${'x'.repeat(5000)}\n\`\`\`\n\n${long}`)
  for (const piece of prepared.pieces) {
    walk(piece, (node) => {
      if (node.type === 'text') assert.ok(Array.from(node.text).length <= 2000)
    })
  }
  assert.ok(prepared.pieces.length >= 4)
})

test('大量行内样式不会超过每段 32 个 span', () => {
  const md = Array.from({ length: 100 }, (_, i) => `**b${i}** t${i} `).join('')
  const view = viewFor(md)
  assertBudget(view, 'spans')
  let bold = 0
  walk(view, (node) => {
    if (node.type === 'text' && Array.isArray(node.spans)) bold += node.spans.filter((span) => span.weight === 'bold').length
  })
  assert.ok(bold >= 100)
})

test('表格超列回退为文字，超行分块', () => {
  const wide = `| ${Array.from({ length: 10 }, (_, i) => `c${i}`).join(' | ')} |\n| ${Array.from({ length: 10 }, () => '---').join(' | ')} |\n| ${Array.from({ length: 10 }, () => 'x').join(' | ')} |\n`
  const widePieces = analyzeDocument(wide).pieces
  assert.ok(!widePieces.some((piece) => piece.type === 'table'))

  const tall = `| a | b |\n| - | - |\n${Array.from({ length: 70 }, (_, i) => `| ${i} | ${i * 2} |`).join('\n')}\n`
  const pieces = analyzeDocument(tall).pieces
  const tables = pieces.filter((piece) => piece.type === 'table')
  assert.ok(tables.length >= 2)
  assert.ok(tables.every((table) => table.rows.length <= 30 && table.columns.length === 2))
  assert.equal(tables.reduce((sum, table) => sum + table.rows.length, 0), 70)
})

test('图片只内嵌小体积 data:，其余显示文字', () => {
  const small = `![图](data:image/png;base64,${'A'.repeat(100)})`
  assert.equal(analyzeDocument(small).pieces[0].type, 'image')
  const big = `![图](data:image/png;base64,${'A'.repeat(40000)})`
  assert.equal(analyzeDocument(big).pieces[0].type, 'text')
  const remote = '![图](https://example.com/a.png)'
  const piece = analyzeDocument(remote).pieces[0]
  assert.equal(piece.type, 'text')
  assert.match(piece.text, /https:\/\/example\.com/)
})

test('旧 App 缺少 v2 组件时降级', () => {
  const md = '# 标题\n\n---\n\n段落文本'
  const view = viewFor(md, {}, { locale: 'zh-CN', components: ['stack', 'text', 'callout'], features: [] })
  let hasForm = false
  let hasDivider = false
  walk(view, (node) => {
    if (node.type === 'form') hasForm = true
    if (node.type === 'divider') hasDivider = true
  })
  assert.equal(hasForm, false)
  assert.equal(hasDivider, false)
  assert.ok(JSON.stringify(view).includes('段落文本'))
})

test('没有文档时显示提示', () => {
  const view = buildView({ doc: null, state: {}, caps: CAPS })
  assert.equal(view.children[0].type, 'form')
  assert.ok(JSON.stringify(view).includes('还没有内容'))
  assertBudget(view, 'empty')
})

test('英文界面文案', () => {
  const view = viewFor('# Hi\n\nText', {}, { ...CAPS, locale: 'en-US' })
  assert.ok(JSON.stringify(view).includes('Save HTML'))
  assert.ok(!JSON.stringify(view).includes('存为 HTML'))
})

test('标题字号字重对齐会话（h1=20，其余=16，w600）', () => {
  const view = viewFor('# 一级\n\n## 二级\n\n### 三级')
  const texts = view.children.flatMap((child) => (child.type === 'stack' ? child.children : []))
    .filter((node) => node.type === 'text')
  const h1 = texts.find((node) => node.text === '一级')
  const h2 = texts.find((node) => node.text === '二级')
  assert.deepEqual(h1.style, { size: 'subtitle', weight: 'semibold' })
  assert.deepEqual(h2.style, { size: 'body', weight: 'semibold' })
})

test('代码块使用 App 的 codeBlock，带语言并限制长度', () => {
  const view = viewFor('```python\nprint(1)\n```')
  const pieces = view.children.flatMap((child) => (child.type === 'stack' ? child.children : []))
  const block = pieces.find((node) => node.type === 'codeBlock')
  assert.ok(block)
  assert.equal(block.language, 'python')
  assert.equal(block.code, 'print(1)')
  const long = viewFor(`\`\`\`\n${'x'.repeat(13000)}\n\`\`\``)
  const blocks = long.children.flatMap((child) => (child.type === 'stack' ? child.children : []))
    .filter((node) => node.type === 'codeBlock')
  assert.ok(blocks.length >= 3)
  assert.ok(blocks.every((node) => node.code.length <= 6000))
})

test('引用画成左侧竖条与次要文字，列表标记用次要色', () => {
  const view = viewFor('> 引用 **加粗** 文字\n\n- 项目')
  const nodes = []
  walk(view, (node) => nodes.push(node))
  const quote = nodes.find((node) => node.type === 'text' && Array.isArray(node.spans)
    && node.spans[0]?.text?.startsWith('▎'))
  assert.ok(quote)
  assert.equal(quote.tone, 'muted')
  const item = nodes.find((node) => node.type === 'text' && node.text.startsWith('• '))
  assert.equal(item.spans[0].color, 'gray')
})

test('整段斜体/删除线用节点样式，混合行内仍能显示文字', () => {
  const view = viewFor('*整段斜体*\n\n~~整段删除~~\n\n普通 *部分* 文字')
  const nodes = []
  walk(view, (node) => nodes.push(node))
  assert.ok(nodes.some((node) => node.type === 'text' && node.style?.italic === true))
  assert.ok(nodes.some((node) => node.type === 'text' && node.style?.strike === true))
  assert.ok(nodes.some((node) => node.type === 'text' && node.text === '普通 部分 文字'))
})
