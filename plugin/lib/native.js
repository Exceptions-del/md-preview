// AST → dsh-go 原生视图（视图 v2），并把内容切成预算以内的页。
import { parseMarkdown, plainInline } from './markdown.js'

// 宿主限制：面板 32 KiB / 120 节点 / 256 span / 每段 2000 字 / 每段 32 span。
export const PANEL_LIMITS = Object.freeze({ bytes: 32768, components: 120, spans: 256 })
// 每页给界面外壳（表单、按钮、提示）留出余量。
export const PAGE_LIMIT = Object.freeze({ components: 90, bytes: 23000, spans: 220 })
// 每个 stack / row 最多 32 个子节点；每页内容再按这个大小分组。
const CONTENT_GROUP = 24

const TEXT_CHARS = 1800
const SPANS_PER_TEXT = 30
const IMAGE_SRC_MAX = 16000
const CELL_CHARS = 120
const HEADER_CHARS = 40
const TABLE_ROWS = 30
const TABLE_BYTES = 11000

const charLength = (value) => Array.from(String(value)).length
const sliceChars = (value, count) => Array.from(String(value)).slice(0, count).join('')
const clampChars = (value, count) => {
  const chars = Array.from(String(value))
  return chars.length > count ? `${chars.slice(0, count).join('')}…` : chars.join('')
}

function chunkChars(text, max) {
  const chars = Array.from(String(text))
  if (chars.length === 0) return ['']
  const out = []
  for (let i = 0; i < chars.length; i += max) out.push(chars.slice(i, i + max).join(''))
  return out
}

function chunkUtf16(text, maxUnits) {
  const out = []
  let current = ''
  let units = 0
  for (const ch of Array.from(String(text))) {
    if (units + ch.length > maxUnits && current !== '') {
      out.push(current)
      current = ''
      units = 0
    }
    current += ch
    units += ch.length
  }
  if (current !== '' || out.length === 0) out.push(current)
  return out
}

// 与 App 会话标题的字号和字重对齐：h1 = 20（subtitle），h2–h6 = 16（body），均为 w600（semibold）。
// App 原生视图只提供语义字号；h2 的 18、h5/h6 的 15 由最接近的 16 近似。
function headingStyle(level) {
  return level === 1
    ? { size: 'subtitle', weight: 'semibold' }
    : { size: 'body', weight: 'semibold' }
}

function pushRun(runs, run) {
  if (!run.text) return
  const last = runs[runs.length - 1]
  if (last && last.bold === run.bold && last.mono === run.mono
    && last.color === run.color && last.background === run.background
    && last.italic === run.italic && last.strike === run.strike) {
    last.text += run.text
    return
  }
  runs.push({ ...run })
}

function sameRun(a, b) {
  return a.bold === b.bold && a.mono === b.mono && a.color === b.color && a.background === b.background
}

function runsOf(nodes) {
  const runs = []
  const walk = (node, style) => {
    switch (node.type) {
      case 'text': pushRun(runs, { ...style, text: node.text }); break
      case 'code': pushRun(runs, { ...style, text: node.text, mono: true, background: 'gray' }); break
      case 'br': pushRun(runs, { ...style, text: '\n' }); break
      case 'strong':
        for (const child of node.children ?? []) walk(child, { ...style, bold: true })
        break
      case 'em':
        for (const child of node.children ?? []) walk(child, { ...style, italic: true })
        break
      case 'del':
        for (const child of node.children ?? []) walk(child, { ...style, strike: true })
        break
      case 'link':
        for (const child of node.children ?? []) walk(child, { ...style, color: 'accent' })
        break
      case 'image':
        pushRun(runs, { ...style, text: node.alt ? `[图片：${node.alt}]` : '[图片]' })
        break
      case 'math':
        pushRun(runs, { ...style, text: `$${node.tex}$`, mono: true })
        break
      default:
        if (typeof node.text === 'string') pushRun(runs, { ...style, text: node.text })
    }
  }
  for (const node of nodes ?? []) walk(node, {})
  return runs
}

function spanStyle(run, text) {
  const span = { text }
  if (run.bold) span.weight = 'bold'
  if (run.mono) span.mono = true
  if (run.background) span.background = run.background
  if (run.color) span.color = run.color
  return span
}

function textComponents(runs, baseStyle) {
  const components = []
  let spans = []
  let length = 0
  // 行内 span 没有斜体/删除线样式；整段都是同一强调时，用节点级样式还原。
  const allItalic = runs.length > 0 && runs.every((run) => run.italic === true)
  const allStrike = runs.length > 0 && runs.every((run) => run.strike === true)
  const nodeStyle = { ...(baseStyle ?? {}) }
  if (allItalic) nodeStyle.italic = true
  if (allStrike) nodeStyle.strike = true
  const hasStyle = baseStyle !== undefined || allItalic || allStrike
  const flush = () => {
    if (spans.length === 0) return
    const plain = spans.map((span) => span.text).join('')
    const node = { type: 'text', text: plain, spans }
    if (hasStyle) node.style = { ...nodeStyle }
    components.push(node)
    spans = []
    length = 0
  }
  for (const run of runs) {
    let rest = Array.from(String(run.text ?? ''))
    while (rest.length > 0) {
      if (spans.length >= SPANS_PER_TEXT) flush()
      if (length >= TEXT_CHARS) flush()
      const take = Math.min(rest.length, TEXT_CHARS - length)
      const text = rest.slice(0, take).join('')
      rest = rest.slice(take)
      const last = spans[spans.length - 1]
      const candidate = spanStyle(run, text)
      if (last && sameRun(
        { bold: last.weight === 'bold', mono: last.mono === true, color: last.color, background: last.background },
        { bold: run.bold === true, mono: run.mono === true, color: run.color, background: run.background },
      )) {
        last.text += text
      } else {
        spans.push(candidate)
      }
      length += take
    }
  }
  flush()
  return components
}

function plainBlocks(blocks) {
  const lines = []
  for (const block of blocks ?? []) {
    switch (block.type) {
      case 'heading':
      case 'paragraph':
        lines.push(plainInline(block.inline))
        break
      case 'code':
        lines.push(...String(block.text).split('\n'))
        break
      case 'blockquote':
        lines.push(...plainBlocks(block.children).split('\n'))
        break
      case 'list': {
        let n = block.start
        for (const item of block.items) {
          const marker = block.ordered ? `${n}. ` : '• '
          const box = item.task == null ? '' : (item.task ? '☑ ' : '☐ ')
          const inner = plainBlocks(item.blocks).split('\n')
          lines.push(marker + box + (inner[0] ?? ''))
          for (const line of inner.slice(1)) {
            if (line !== '') lines.push(`  ${line}`)
          }
          n += 1
        }
        break
      }
      case 'table':
        for (const row of [block.header, ...block.rows]) {
          lines.push(`| ${row.map((cell) => plainInline(cell)).join(' | ')} |`)
        }
        break
      case 'hr':
        lines.push('———')
        break
      default:
        if (typeof block.text === 'string') lines.push(block.text)
    }
  }
  return lines.join('\n')
}

function tableText(block) {
  const rows = [block.header, ...block.rows]
  return rows.map((row) => `| ${row.map((cell) => plainInline(cell)).join(' | ')} |`).join('\n')
}

function appendTable(block, out) {
  const cols = block.header.length
  if (cols === 0 || cols > 8) {
    for (const chunk of chunkChars(tableText(block), TEXT_CHARS)) {
      out.push(...textComponents([{ text: chunk }], { size: 'body' }))
    }
    return
  }
  const columns = block.header.map((cell, index) => {
    const label = clampChars(plainInline(cell), HEADER_CHARS) || '—'
    const align = block.align[index]
    return align === 'right' ? { label, align: 'end' } : { label, align: 'start' }
  })
  const rows = block.rows.map((row) => row.map((cell) => clampChars(plainInline(cell), CELL_CHARS) || ' '))

  let current = []
  let bytes = Buffer.byteLength(JSON.stringify({ type: 'table', columns }))
  const flush = () => {
    if (current.length === 0) return
    out.push({ type: 'table', columns, rows: current })
    current = []
    bytes = Buffer.byteLength(JSON.stringify({ type: 'table', columns }))
  }
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row))
    if (current.length > 0 && (current.length >= TABLE_ROWS || bytes + size > TABLE_BYTES)) flush()
    current.push(row)
    bytes += size
  }
  flush()
}

function appendList(list, level, out) {
  const indent = '  '.repeat(level)
  let n = list.start
  for (const item of list.items) {
    const marker = list.ordered ? `${n}. ` : '• '
    const box = item.task == null ? '' : (item.task ? '☑ ' : '☐ ')
    const prefix = indent + marker + box
    let emitted = false
    for (const block of item.blocks) {
      if (block.type === 'paragraph' || block.type === 'heading') {
        const lead = emitted ? `${indent}  ` : prefix
        const style = block.type === 'heading' ? { size: 'body', weight: 'semibold' } : { size: 'body' }
        out.push(...textComponents([{ text: lead, color: 'gray' }, ...runsOf(block.inline)], style))
        emitted = true
      } else if (block.type === 'list') {
        appendList(block, level + 1, out)
        emitted = true
      } else if (block.type === 'code') {
        codePieces(block, out)
        emitted = true
      } else if (block.type === 'blockquote') {
        quotePieces(block, out)
        emitted = true
      } else if (block.type === 'table') {
        for (const chunk of chunkChars(`${indent}  ${tableText(block)}`, TEXT_CHARS)) {
          out.push(...textComponents([{ text: chunk }], { size: 'body' }))
        }
        emitted = true
      } else if (block.type === 'hr') {
        out.push({ type: 'divider' })
      }
    }
    if (!emitted) out.push(...textComponents([{ text: prefix.trimEnd(), color: 'gray' }], { size: 'body' }))
    n += 1
  }
}

// 围栏代码块交给 App 的 codeBlock：与会话代码块同一套高亮、语言栏和复制按钮。
function codePieces(block, out) {
  if (String(block.text).trim() === '') {
    out.push({ type: 'text', tone: 'muted', text: '（空代码块）' })
    return
  }
  const lang = String(block.lang ?? '').trim().split(/[ \t]+/)[0]
  const language = lang === '' ? '' : clampChars(lang, 32)
  // codeBlock 上限 8000 个 UTF-16 单元；按 6000 切，给预算留出余量。
  for (const chunk of chunkUtf16(block.text, 6000)) {
    const piece = { type: 'codeBlock', code: chunk }
    if (language !== '') piece.language = language
    out.push(piece)
  }
}

// 引用按会话样式画成左侧竖条 + 次要文字，而不是彩色提示卡。
function quotePieces(block, out) {
  const bar = { text: '▎ ', color: 'gray' }
  const children = block.children ?? []
  if (children.length === 0) {
    out.push({ type: 'text', tone: 'muted', text: '（空引用）' })
    return
  }
  for (const child of children) {
    if (child.type === 'paragraph' || child.type === 'heading') {
      const style = child.type === 'heading' ? { size: 'body', weight: 'semibold' } : { size: 'body' }
      const components = textComponents([bar, ...runsOf(child.inline)], style)
      for (const component of components) component.tone = 'muted'
      out.push(...components)
    } else if (child.type === 'blockquote') {
      quotePieces(child, out)
    } else {
      const text = plainBlocks([child])
      for (const line of text.split('\n')) {
        if (line.trim() === '') continue
        for (const chunk of chunkChars(line, TEXT_CHARS)) {
          const components = textComponents([bar, { text: chunk }], { size: 'body' })
          for (const component of components) component.tone = 'muted'
          out.push(...components)
        }
      }
    }
  }
}

// 旧 App 没有 codeBlock：退回原来的等宽卡片，按 1800 字切块。
function codeFallback(piece) {
  const chunks = chunkChars(String(piece.code ?? ''), TEXT_CHARS)
  return {
    type: 'stack',
    style: { card: 'surface', padding: 'M', gap: 'S' },
    children: chunks.map((chunk) => ({
      type: 'text',
      text: chunk,
      spans: [{ text: chunk }],
      style: { size: 'mono' },
    })),
  }
}

function imagePiece(image) {
  const src = String(image.src ?? '')
  const looksEmbedded = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(src)
  if (looksEmbedded && src.length <= IMAGE_SRC_MAX) {
    return { type: 'image', src, alt: clampChars(image.alt || '图片', 80) }
  }
  const label = image.alt ? `图片：${image.alt}` : '图片'
  const hint = src === '' ? '未内嵌' : clampChars(src, 100)
  return { type: 'text', tone: 'muted', text: `${label}（${hint}）` }
}

function appendBlocks(blocks, out) {
  for (const block of blocks ?? []) {
    switch (block.type) {
      case 'heading':
        out.push(...textComponents(runsOf(block.inline), headingStyle(block.level)))
        break
      case 'paragraph': {
        const nodes = block.inline.filter((node) => !(node.type === 'text' && node.text.trim() === ''))
        if (nodes.length === 1 && nodes[0].type === 'image') {
          out.push(imagePiece(nodes[0]))
          break
        }
        out.push(...textComponents(runsOf(block.inline), { size: 'body' }))
        break
      }
      case 'code': {
        codePieces(block, out)
        break
      }
      case 'blockquote': {
        quotePieces(block, out)
        break
      }
      case 'list':
        appendList(block, 0, out)
        break
      case 'table':
        appendTable(block, out)
        break
      case 'hr':
        out.push({ type: 'divider' })
        break
      case 'math':
        out.push(...textComponents([{ text: block.tex, mono: true }], { size: 'mono' }))
        break
      default:
        if (typeof block.text === 'string' && block.text !== '') {
          out.push(...textComponents([{ text: block.text }], { size: 'body' }))
        }
    }
  }
}

export function renderPieces(ast) {
  const pieces = []
  appendBlocks(ast, pieces)
  return pieces
}

export function componentStats(node) {
  let components = 0
  let spans = 0
  const walk = (value) => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    if (typeof value.type === 'string') components += 1
    if (Array.isArray(value.spans)) spans += value.spans.length
    if (Array.isArray(value.children)) walk(value.children)
  }
  walk(node)
  return { components, spans, bytes: Buffer.byteLength(JSON.stringify(node)) }
}

export function paginate(pieces, limit = PAGE_LIMIT) {
  const pages = []
  let current = []
  let used = { components: 0, spans: 0, bytes: 2 }
  for (const piece of pieces) {
    const stat = componentStats(piece)
    if (current.length > 0 && (used.components + stat.components > limit.components
      || used.bytes + stat.bytes > limit.bytes
      || used.spans + stat.spans > limit.spans)) {
      pages.push(current)
      current = []
      used = { components: 0, spans: 0, bytes: 2 }
    }
    current.push(piece)
    used.components += stat.components
    used.bytes += stat.bytes
    used.spans += stat.spans
  }
  if (current.length > 0) pages.push(current)
  return pages.length > 0 ? pages : [[]]
}

/** 解析并生成分页结果；页是“组件数组”。 */
export function analyzeDocument(text) {
  const source = String(text ?? '')
  const ast = parseMarkdown(source)
  const pieces = renderPieces(ast)
  return { ast, pieces, pages: paginate(pieces), lines: source === '' ? 0 : source.split('\n').length }
}

function metaText(doc, pageCount, zh) {
  const lines = doc.text === '' ? 0 : String(doc.text).split('\n').length
  const chars = charLength(doc.text)
  const name = clampChars(doc.name || 'Markdown', 40)
  return zh
    ? `${name} · ${lines} 行 · ${chars} 字 · ${pageCount} 页`
    : `${name} · ${lines} lines · ${chars} chars · ${pageCount} pages`
}

function formNode(zh) {
  return {
    type: 'form',
    submit: 'preview',
    submitLabel: zh ? '预览' : 'Preview',
    children: [{
      type: 'textField',
      label: 'Markdown',
      bind: 'data.form.text',
      multiline: true,
      maxLines: 6,
      maxLength: 2000,
      placeholder: zh ? '粘贴 Markdown，或选择 .md 文件…' : 'Paste Markdown, or pick a .md file…',
    }],
  }
}

export function buildView({ doc, state = {}, caps = {} } = {}) {
  const zh = !String(caps?.locale ?? '').toLowerCase().startsWith('en')
  const components = Array.isArray(caps?.components) ? caps.components : []
  const features = Array.isArray(caps?.features) ? caps.features : []
  const has = (name) => components.includes(name)
  const children = []

  const pages = doc?.pages ?? []
  const total = pages.length
  const requested = Number.isInteger(state.page) ? state.page : 0
  const page = Math.max(0, Math.min(requested, Math.max(0, total - 1)))

  if (doc) {
    children.push({ type: 'text', tone: 'muted', style: { size: 'caption' }, text: metaText(doc, total, zh) })
  }

  const canForm = has('form') && has('textField')
  if (canForm) children.push(formNode(zh))

  if (has('actions') && features.includes('files')) {
    children.push({
      type: 'actions',
      items: [{ label: zh ? '选择 .md 文件' : 'Pick a .md file', action: 'pick', icon: 'file' }],
    })
  }

  if (state.error) {
    children.push({ type: 'callout', tone: 'warn', text: clampChars(state.error, 300) })
  }

  if (doc && total > 0) {
    if (has('divider')) children.push({ type: 'divider' })
    const content = []
    for (const piece of pages[page]) {
      if (piece.type === 'divider' && !has('divider')) {
        content.push({ type: 'text', tone: 'muted', text: '———' })
      } else if (piece.type === 'codeBlock' && !has('codeBlock')) {
        content.push(codeFallback(piece))
      } else {
        content.push(piece)
      }
    }
    for (let start = 0; start < content.length; start += CONTENT_GROUP) {
      children.push({ type: 'stack', children: content.slice(start, start + CONTENT_GROUP) })
    }
    if (total > 1) {
      children.push({
        type: 'text',
        tone: 'muted',
        style: { size: 'caption', align: 'center' },
        text: zh ? `第 ${page + 1} / ${total} 页` : `Page ${page + 1} / ${total}`,
      })
      const nav = []
      if (page > 0) nav.push({ label: zh ? '上一页' : 'Previous', action: { id: 'page', args: { page: page - 1 } } })
      if (page < total - 1) nav.push({ label: zh ? '下一页' : 'Next', action: { id: 'page', args: { page: page + 1 } } })
      if (nav.length > 0 && has('actions')) children.push({ type: 'actions', items: nav })
    }
    if (has('divider')) children.push({ type: 'divider' })
    if (has('actions')) {
      children.push({
        type: 'actions',
        items: [
          { label: zh ? '复制 Markdown' : 'Copy Markdown', action: 'copyMd', icon: 'copy' },
          { label: zh ? '存为 .md' : 'Save .md', action: 'exportMd', icon: 'download' },
          { label: zh ? '存为 HTML' : 'Save HTML', action: 'exportHtml', icon: 'download' },
        ],
      })
    }
    if (state.lastExport?.path) {
      children.push({
        type: 'text',
        tone: 'muted',
        style: { size: 'caption' },
        text: `${zh ? '已导出：' : 'Exported: '}${state.lastExport.path}`,
      })
    }
    children.push({
      type: 'text',
      tone: 'muted',
      style: { size: 'caption' },
      text: zh
        ? '预览按会话样式显示标题、粗体、行内代码、代码块、列表和引用；斜体、删除线只对整段生效，链接暂不能点，公式和远程图片不显示。完整排版请「存为 HTML」。'
        : 'The native preview follows the chat look for headings, bold, inline code, code blocks, lists and quotes. Italics and strikethrough only work on a whole block, links are not tappable, and formulas or remote images are not shown. Save as HTML for the full layout.',
    })
  } else if (!doc) {
    children.push({
      type: 'text',
      tone: 'muted',
      text: zh
        ? '还没有内容。长按助手回复选「预览 Markdown」，或在上面粘贴、选择 .md 文件。'
        : 'Nothing yet. Long-press a reply and choose Preview, or paste / pick a .md file above.',
    })
  }

  return {
    v: 2,
    type: 'stack',
    title: zh ? 'Markdown 预览' : 'Markdown Preview',
    accent: 'app',
    style: { gap: 'M' },
    children,
  }
}

export { sliceChars }
