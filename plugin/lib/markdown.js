// 零依赖 Markdown 解析器：只产出 AST，不拼接 HTML，也不执行任何内容。
// 块：ATX 标题、段落、围栏代码块、引用、有序/无序列表（含嵌套与任务项）、GFM 表格、分隔线。
// 行内：行内代码、粗体、斜体、删除线、链接、图片、尖括号自动链接、换行。
// 原始 HTML 不着作 HTML，按普通文本保留。

const MAX_DEPTH = 12
const MAX_INLINE_DEPTH = 8

const FENCE_RE = /^( {0,3})(`{3,}|~{3,})(.*)$/
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const QUOTE_RE = /^ {0,3}> ?(.*)$/
const LIST_RE = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+)(.*)$/
const ESCAPABLE_RE = /[\\`*_{}[\]()#+\-.!~|<>]/

export function parseMarkdown(input) {
  const text = String(input ?? '').replace(/\r\n?/g, '\n')
  return parseBlocks(text.split('\n'), 0)
}

export function parseInline(input) {
  return parseInlineAt(String(input ?? ''), 0)
}

/** 行内节点拍平成纯文字（用作回退文本、标题、图片说明）。 */
export function plainInline(nodes) {
  let out = ''
  for (const node of nodes ?? []) {
    if (node.type === 'text' || node.type === 'code') out += node.text
    else if (node.type === 'br') out += '\n'
    else if (node.type === 'image') out += node.alt ?? ''
    else if (node.children) out += plainInline(node.children)
  }
  return out
}

function parseBlocks(lines, depth) {
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') { i += 1; continue }

    if (depth > MAX_DEPTH) {
      blocks.push({ type: 'paragraph', inline: parseInline(lines.slice(i).join('\n')) })
      break
    }

    const fence = line.match(FENCE_RE)
    if (fence && !(fence[2][0] === '`' && fence[3].includes('`'))) {
      const char = fence[2][0]
      const len = fence[2].length
      const info = fence[3].trim().split(/[ \t]+/)[0] ?? ''
      const body = []
      i += 1
      while (i < lines.length) {
        const close = lines[i].match(FENCE_RE)
        if (close && close[2][0] === char && close[2].length >= len && close[3].trim() === '') {
          i += 1
          break
        }
        body.push(lines[i])
        i += 1
      }
      blocks.push({ type: 'code', lang: info, text: body.join('\n') })
      continue
    }

    const heading = line.match(HEADING_RE)
    if (heading) {
      const content = (heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim()
      blocks.push({ type: 'heading', level: heading[1].length, inline: parseInline(content) })
      i += 1
      continue
    }

    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }

    const mathBlock = tryMathBlock(lines, i)
    if (mathBlock) {
      blocks.push(mathBlock.node)
      i = mathBlock.next
      continue
    }

    if (QUOTE_RE.test(line)) {
      const inner = []
      while (i < lines.length) {
        const quoted = lines[i].match(QUOTE_RE)
        if (quoted) { inner.push(quoted[1]); i += 1; continue }
        if (lines[i].trim() !== '' && inner.length > 0 && !isBlockStart(lines[i], lines[i + 1])) {
          inner.push(lines[i])
          i += 1
          continue
        }
        break
      }
      let alert = ''
      if (inner.length > 0) {
        const marker = inner[0].trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(.*)$/i)
        if (marker) {
          alert = marker[1].toLowerCase()
          if (marker[2].trim() !== '') inner[0] = marker[2]
          else inner.shift()
        }
      }
      blocks.push({ type: 'blockquote', alert, children: parseBlocks(inner, depth + 1) })
      continue
    }

    const list = tryList(lines, i, depth)
    if (list) { blocks.push(list.node); i = list.next; continue }

    if (isTableStart(lines, i)) {
      const table = parseTable(lines, i)
      blocks.push(table.node)
      i = table.next
      continue
    }

    const paraLines = []
    while (i < lines.length && lines[i].trim() !== '') {
      if (paraLines.length > 0 && isBlockStart(lines[i], lines[i + 1])) break
      paraLines.push(lines[i])
      i += 1
    }
    blocks.push({ type: 'paragraph', inline: parseInline(paraLines.join('\n')) })
  }
  return blocks
}

function isBlockStart(line, next) {
  if (line.trim() === '') return true
  if (FENCE_RE.test(line)) return true
  if (HEADING_RE.test(line)) return true
  if (HR_RE.test(line)) return true
  if (QUOTE_RE.test(line)) return true
  if (LIST_RE.test(line)) return true
  if (/^ {0,3}(?:\$\$|\\\[)/.test(line)) return true
  if (next !== undefined && isTableStartLine(line, next)) return true
  return false
}

function leadingSpaces(line) {
  return line.match(/^ */)[0].length
}

/** 块级公式：$$…$$ 或 \[…\]，可以跨行。 */
function tryMathBlock(lines, start) {
  const trimmed = lines[start].trim()
  let delimiter = ''
  let close = ''
  let first = ''
  if (trimmed.startsWith('$$')) {
    delimiter = '$$'
    close = '$$'
    first = trimmed.slice(2)
  } else if (trimmed.startsWith('\\[')) {
    delimiter = '\\['
    close = '\\]'
    first = trimmed.slice(2)
  } else {
    return null
  }
  void delimiter
  if (first.includes(close)) {
    return {
      node: { type: 'math', tex: first.slice(0, first.indexOf(close)).trim(), display: true },
      next: start + 1,
    }
  }
  const parts = [first]
  for (let j = start + 1; j < lines.length; j += 1) {
    const at = lines[j].indexOf(close)
    if (at >= 0) {
      parts.push(lines[j].slice(0, at))
      return {
        node: { type: 'math', tex: parts.join('\n').trim(), display: true },
        next: j + 1,
      }
    }
    parts.push(lines[j])
  }
  return null
}

function tryList(lines, start, depth) {
  const first = lines[start].match(LIST_RE)
  if (!first) return null
  const baseIndent = first[1].length
  const ordered = /\d/.test(first[2])
  const delimiter = ordered ? first[2].slice(-1) : first[2]
  const startNumber = ordered ? parseInt(first[2], 10) : 1
  const items = []
  let i = start

  while (i < lines.length) {
    const marker = lines[i].match(LIST_RE)
    if (!marker || marker[1].length !== baseIndent) break
    const itemOrdered = /\d/.test(marker[2])
    if (itemOrdered !== ordered) break
    if (ordered && marker[2].slice(-1) !== delimiter) break
    if (!ordered && marker[2] !== delimiter) break

    const contentIndent = baseIndent + marker[2].length + marker[3].length
    const itemLines = [marker[4]]
    i += 1

    while (i < lines.length) {
      const line = lines[i]
      if (line.trim() === '') {
        let j = i + 1
        while (j < lines.length && lines[j].trim() === '') j += 1
        if (j >= lines.length) { i = j; break }
        const nextMarker = lines[j].match(LIST_RE)
        if (nextMarker && nextMarker[1].length === baseIndent) { i = j; break }
        if (leadingSpaces(lines[j]) > baseIndent) { itemLines.push(''); i += 1; continue }
        i = j
        break
      }
      const nextMarker = lines[i].match(LIST_RE)
      if (nextMarker && nextMarker[1].length === baseIndent) break
      const indent = leadingSpaces(line)
      if (indent > baseIndent) {
        itemLines.push(line.slice(Math.min(indent, contentIndent)))
        i += 1
        continue
      }
      if (!isBlockStart(line)) {
        // 懒惰续行：直接跟着上一行的文字仍属于这一项
        itemLines.push(line)
        i += 1
        continue
      }
      break
    }

    let task = null
    if (itemLines.length > 0) {
      const box = itemLines[0].match(/^\[([ xX])\][ \t]+(.*)$/)
      if (box) {
        task = box[1].toLowerCase() === 'x'
        itemLines[0] = box[2]
      }
    }
    items.push({ task, blocks: parseBlocks(itemLines, depth + 1) })
  }

  return { node: { type: 'list', ordered, start: startNumber, items }, next: i }
}

function isTableStartLine(line, next) {
  if (!line.includes('|') || !next.includes('|')) return false
  const cells = splitRow(next)
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell))
}

function isTableStart(lines, i) {
  return i + 1 < lines.length && isTableStartLine(lines[i], lines[i + 1])
}

function splitRow(line) {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1)
  const cells = []
  let current = ''
  for (let k = 0; k < text.length; k += 1) {
    const ch = text[k]
    if (ch === '\\' && text[k + 1] === '|') { current += '|'; k += 1; continue }
    if (ch === '|') { cells.push(current.trim()); current = ''; continue }
    current += ch
  }
  cells.push(current.trim())
  return cells
}

function parseTable(lines, i) {
  const headerCells = splitRow(lines[i])
  const delimiter = splitRow(lines[i + 1])
  const columns = Math.max(1, headerCells.length)
  const align = []
  for (let c = 0; c < columns; c += 1) {
    const cell = delimiter[c] ?? ''
    if (cell.startsWith(':') && cell.endsWith(':')) align.push('center')
    else if (cell.endsWith(':')) align.push('right')
    else if (cell.startsWith(':')) align.push('left')
    else align.push(null)
  }
  const header = []
  for (let c = 0; c < columns; c += 1) header.push(parseInline(headerCells[c] ?? ''))
  i += 2
  const rows = []
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '' || !line.includes('|')) break
    if (FENCE_RE.test(line) || HEADING_RE.test(line) || QUOTE_RE.test(line) || LIST_RE.test(line)) break
    const cells = splitRow(line)
    const row = []
    for (let c = 0; c < columns; c += 1) row.push(parseInline(cells[c] ?? ''))
    rows.push(row)
    i += 1
  }
  return { node: { type: 'table', align, header, rows }, next: i }
}

function findBacktickClose(src, from, run) {
  let i = from
  while (i < src.length) {
    if (src[i] === '`') {
      let count = 1
      while (src[i + count] === '`') count += 1
      if (count === run) return i
      i += count
    } else {
      i += 1
    }
  }
  return -1
}

/** 行内公式的闭合 $：不能跨行，前面不能是空白，也不能是转义。 */
function findDollarClose(src, from) {
  let i = from
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\n') return -1
    if (ch === '\\') { i += 2; continue }
    if (ch === '$' && src[i - 1] !== undefined && !/\s/.test(src[i - 1])) return i
    i += 1
  }
  return -1
}

function findClosingMarker(src, from, marker) {
  let i = from
  while (i < src.length) {
    if (src[i] === '\\') { i += 2; continue }
    if (src[i] === '`') {
      let run = 1
      while (src[i + run] === '`') run += 1
      const close = findBacktickClose(src, i + run, run)
      i = close >= 0 ? close + run : i + run
      continue
    }
    if (src.startsWith(marker, i)) {
      const before = src.slice(from, i)
      if (before.length > 0 && !/\s$/.test(before)) {
        if (marker.length === 1 && (src[i - 1] === marker || src[i + 1] === marker)) { i += 1; continue }
        return i
      }
    }
    i += 1
  }
  return -1
}

function parseInlineAt(src, depth) {
  const out = []
  let buf = ''
  const flush = () => {
    if (buf === '') return
    const last = out[out.length - 1]
    if (last && last.type === 'text') last.text += buf
    else out.push({ type: 'text', text: buf })
    buf = ''
  }

  let i = 0
  while (i < src.length) {
    const ch = src[i]

    if (ch === '\\') {
      const next = src[i + 1]
      if (next === '(') {
        const close = src.indexOf('\\)', i + 2)
        if (close > i + 2) {
          flush()
          out.push({ type: 'math', tex: src.slice(i + 2, close), display: false })
          i = close + 2
          continue
        }
      }
      if (next && ESCAPABLE_RE.test(next)) { buf += next; i += 2; continue }
      buf += ch
      i += 1
      continue
    }

    if (ch === '$' && src[i + 1] !== '$') {
      if (depth < MAX_INLINE_DEPTH && src[i + 1] !== undefined && !/\s/.test(src[i + 1])) {
        const close = findDollarClose(src, i + 1)
        if (close > i + 1) {
          const tex = src.slice(i + 1, close)
          if (!/\s$/.test(tex)) {
            flush()
            out.push({ type: 'math', tex, display: false })
            i = close + 1
            continue
          }
        }
      }
      buf += ch
      i += 1
      continue
    }

    if (ch === '\n') {
      buf = buf.replace(/[ \t]+$/, '')
      flush()
      out.push({ type: 'br' })
      i += 1
      while (src[i] === ' ' || src[i] === '\t') i += 1
      continue
    }

    if (ch === '`') {
      let run = 1
      while (src[i + run] === '`') run += 1
      const close = findBacktickClose(src, i + run, run)
      if (close >= 0) {
        let code = src.slice(i + run, close).replace(/\n/g, ' ')
        if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') code = code.slice(1, -1)
        flush()
        out.push({ type: 'code', text: code })
        i = close + run
        continue
      }
      buf += '`'.repeat(run)
      i += run
      continue
    }

    if (ch === '!' && src[i + 1] === '[') {
      const parsed = parseLink(src, i + 1, depth, true)
      if (parsed) { flush(); out.push(parsed.node); i = parsed.next; continue }
    }

    if (ch === '[') {
      const parsed = parseLink(src, i, depth, false)
      if (parsed) { flush(); out.push(parsed.node); i = parsed.next; continue }
    }

    if (ch === '<') {
      const match = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/.exec(src.slice(i))
      if (match) {
        flush()
        out.push({ type: 'link', href: match[1], children: [{ type: 'text', text: match[1] }] })
        i += match[0].length
        continue
      }
    }

    if (ch === '*' || ch === '_' || ch === '~') {
      const double = src[i + 1] === ch
      if (ch === '~' && !double) { buf += ch; i += 1; continue }
      const marker = double ? ch + ch : ch
      const after = src[i + marker.length]
      if (depth < MAX_INLINE_DEPTH && after !== undefined && !/\s/.test(after)) {
        if (ch === '_' && !double) {
          const prev = src[i - 1]
          if (prev && /[A-Za-z0-9]/.test(prev)) { buf += ch; i += 1; continue }
        }
        const close = findClosingMarker(src, i + marker.length, marker)
        if (close > i + marker.length) {
          flush()
          const inner = parseInlineAt(src.slice(i + marker.length, close), depth + 1)
          const type = double ? (ch === '~' ? 'del' : 'strong') : 'em'
          out.push({ type, children: inner })
          i = close + marker.length
          continue
        }
      }
      buf += marker
      i += marker.length
      continue
    }

    buf += ch
    i += 1
  }
  flush()
  return out
}

function parseLink(src, openIndex, depth, image) {
  if (depth >= MAX_INLINE_DEPTH) return null
  let i = openIndex + 1
  let brackets = 0
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\\') { i += 2; continue }
    if (ch === '`') {
      let run = 1
      while (src[i + run] === '`') run += 1
      const close = findBacktickClose(src, i + run, run)
      i = close >= 0 ? close + run : i + run
      continue
    }
    if (ch === '[') brackets += 1
    else if (ch === ']') {
      if (brackets === 0) break
      brackets -= 1
    }
    i += 1
  }
  if (i >= src.length || src[i + 1] !== '(') return null
  const labelEnd = i

  let j = labelEnd + 2
  let parens = 0
  let inAngle = false
  while (j < src.length) {
    const ch = src[j]
    if (ch === '\\') { j += 2; continue }
    if (inAngle) {
      if (ch === '>') inAngle = false
      j += 1
      continue
    }
    if (ch === '<' && j === labelEnd + 2) { inAngle = true; j += 1; continue }
    if (ch === '(') parens += 1
    else if (ch === ')') {
      if (parens === 0) break
      parens -= 1
    }
    j += 1
  }
  if (j >= src.length) return null

  const raw = src.slice(labelEnd + 2, j).trim()
  if (raw === '') return null
  let dest
  if (raw.startsWith('<')) {
    const end = raw.indexOf('>')
    if (end < 1) return null
    dest = raw.slice(1, end)
  } else {
    dest = raw.split(/[ \t\n]+/)[0]
  }
  dest = dest.replace(/\\([()\\ ])/g, '$1')

  const label = src.slice(openIndex + 1, labelEnd)
  if (image) {
    const alt = plainInline(parseInlineAt(label, depth + 1)).replace(/\s+/g, ' ').trim()
    return { node: { type: 'image', src: dest, alt }, next: j + 1 }
  }
  const children = parseInlineAt(label, depth + 1)
  if (children.length === 0) return null
  return { node: { type: 'link', href: dest, children }, next: j + 1 }
}
