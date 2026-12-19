// AST → 单个自包含 HTML 文件：样式内联、无脚本、深浅色自适应、可离线打开。
// 样式变量按 dsh-go 默认（雾蓝/mist）会话样式对齐；公式与代码高亮由查看页脚本增强。
import { parseMarkdown, plainInline } from './markdown.js'

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]))
}

function safeHref(href) {
  const raw = String(href ?? '').trim()
  if (raw === '') return null
  if (/^(https?:\/\/|mailto:)/i.test(raw)) return raw
  if (/^(#|\/(?!\/)|\.{1,2}\/)/.test(raw)) return raw
  return null
}

function safeImageSrc(src) {
  const raw = String(src ?? '').trim()
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(raw)) return raw
  if (/^https?:\/\//i.test(raw)) return raw
  return null
}

function renderInline(nodes) {
  let out = ''
  for (const node of nodes ?? []) {
    switch (node.type) {
      case 'text':
        out += escapeHtml(node.text).replace(/\n/g, '<br>\n')
        break
      case 'code':
        out += `<code>${escapeHtml(node.text)}</code>`
        break
      case 'br':
        out += '<br>\n'
        break
      case 'strong':
        out += `<strong>${renderInline(node.children)}</strong>`
        break
      case 'em':
        out += `<em>${renderInline(node.children)}</em>`
        break
      case 'del':
        out += `<del>${renderInline(node.children)}</del>`
        break
      case 'link': {
        const href = safeHref(node.href)
        const inner = renderInline(node.children)
        out += href
          ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${inner}</a>`
          : inner
        break
      }
      case 'image': {
        const src = safeImageSrc(node.src)
        const alt = escapeHtml(node.alt ?? '')
        out += src
          ? `<img src="${escapeHtml(src)}" alt="${alt}" loading="lazy">`
          : `<span class="image-missing">[${alt === '' ? '图片' : alt}]</span>`
        break
      }
      case 'math':
        out += `<span class="math-inline" data-tex="${escapeHtml(node.tex)}">${escapeHtml(node.tex)}</span>`
        break
      default:
        if (typeof node.text === 'string') out += escapeHtml(node.text)
    }
  }
  return out
}

function renderList(block) {
  const tag = block.ordered ? 'ol' : 'ul'
  const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : ''
  const items = []
  for (const item of block.items) {
    let inner = renderBlocks(item.blocks)
    let cls = ''
    if (item.task !== null && item.task !== undefined) {
      cls = ' class="task-item"'
      const box = `<input type="checkbox" disabled${item.task ? ' checked' : ''}> `
      if (inner.startsWith('<p>')) inner = `<p class="task">${box}${inner.slice(3)}`
      else inner = `${box}${inner}`
    }
    items.push(`<li${cls}>${inner}</li>`)
  }
  return `<${tag}${start}>\n${items.join('\n')}\n</${tag}>`
}

function alignAttr(align) {
  if (align === 'right') return ' style="text-align:right"'
  if (align === 'center') return ' style="text-align:center"'
  return ''
}

const ALERT_TITLES = {
  note: '注意',
  tip: '提示',
  important: '重要',
  warning: '警告',
  caution: '小心',
}

function renderBlocks(blocks) {
  let out = ''
  for (const block of blocks ?? []) {
    switch (block.type) {
      case 'heading': {
        const level = Math.min(6, Math.max(1, block.level))
        out += `<h${level}>${renderInline(block.inline)}</h${level}>\n`
        break
      }
      case 'paragraph':
        out += `<p>${renderInline(block.inline)}</p>\n`
        break
      case 'code': {
        const rawLang = String(block.lang ?? '').trim().split(/[ \t]+/)[0]
        const lang = rawLang.replace(/[^A-Za-z0-9_+#.-]/g, '')
        out += `<div class="code-well"><div class="code-head"><span class="code-lang">${escapeHtml(lang || 'text')}</span></div>`
        out += `<pre class="code"><code${lang ? ` class="language-${escapeHtml(lang)}"` : ''}>${escapeHtml(block.text)}</code></pre></div>\n`
        break
      }
      case 'math':
        out += `<div class="math-block" data-tex="${escapeHtml(block.tex)}">${escapeHtml(block.tex)}</div>\n`
        break
      case 'blockquote': {
        const title = ALERT_TITLES[block.alert]
        if (title) {
          out += `<div class="alert alert-${escapeHtml(block.alert)}"><div class="alert-title">${title}</div>\n`
          out += `${renderBlocks(block.children)}</div>\n`
        } else {
          out += `<blockquote>\n${renderBlocks(block.children)}</blockquote>\n`
        }
        break
      }
      case 'list':
        out += `${renderList(block)}\n`
        break
      case 'table': {
        const head = block.header.map((cell, i) => `<th${alignAttr(block.align[i])}>${renderInline(cell)}</th>`).join('')
        const rows = block.rows.map((row) => `<tr>${row.map((cell, i) => `<td${alignAttr(block.align[i])}>${renderInline(cell)}</td>`).join('')}</tr>`).join('\n')
        out += `<div class="table-wrap"><table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${rows}\n</tbody>\n</table></div>\n`
        break
      }
      case 'hr':
        out += '<hr>\n'
        break
      default:
        if (typeof block.text === 'string') out += `<p>${escapeHtml(block.text)}</p>\n`
    }
  }
  return out
}

const STYLE = `
:root {
  color-scheme: light dark;
  --bg-top: #EBF1FE; --bg-bottom: #F6F7FC;
  --fg: #1E232E; --fg-muted: #4F5562; --fg-faint: #646974;
  --rule: #DCE0E8; --accent: #4B67B4;
  --code-bg: #EDF0F6; --code-header: #E7EBF3; --code-fg: #1E232E; --code-border: #DBDEE5;
  --table-border: rgba(30, 35, 46, 0.14); --table-stripe: rgba(30, 35, 46, 0.05);
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Noto Sans Mono CJK SC", monospace;
  --hl-keyword: #6A499B; --hl-string: #336F43; --hl-number: #90561A; --hl-comment: #636975;
  --hl-function: #2C5CA3; --hl-type: #006E77; --hl-attr: #97464F; --hl-meta: #726042; --hl-punct: #4F5562;
  --hl-add-fg: #1F613C; --hl-add-bg: #DCF4E3; --hl-del-fg: #923A37; --hl-del-bg: #FFE4E2;
  --alert-note-fg: #2971A7; --alert-note-bg: #DBECFC;
  --alert-tip-fg: #337250; --alert-tip-bg: #D9F0E1;
  --alert-important-fg: #774382; --alert-important-bg: #ECE5FB;
  --alert-warning-fg: #936123; --alert-warning-bg: #F9E9CE;
  --alert-caution-fg: #A54743; --alert-caution-bg: #FFE2E0;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg-top: #1D222C; --bg-bottom: #1B1C23;
    --fg: #E6E9F0; --fg-muted: #B6BBC5; --fg-faint: #9A9EA9;
    --rule: #343841; --accent: #97B1F0;
    --code-bg: #14171E; --code-header: #1A1E26; --code-fg: #E6E9F0; --code-border: #2F333A;
    --table-border: rgba(230, 233, 240, 0.18); --table-stripe: rgba(230, 233, 240, 0.06);
    --hl-keyword: #C4ACF2; --hl-string: #97D2A2; --hl-number: #F2BB8A; --hl-comment: #868C97;
    --hl-function: #95BDF8; --hl-type: #85CFD8; --hl-attr: #ECA4A9; --hl-meta: #BFAF95; --hl-punct: #B6BBC5;
    --hl-add-fg: #98D5AC; --hl-add-bg: #1C3424; --hl-del-fg: #F2A7A1; --hl-del-bg: #422423;
    --alert-note-fg: #8CBDE8; --alert-note-bg: #253C4F;
    --alert-tip-fg: #8BCCA6; --alert-tip-bg: #233F2F;
    --alert-important-fg: #C499CE; --alert-important-bg: #3E3451;
    --alert-warning-fg: #E6BD7C; --alert-warning-bg: #4C371D;
    --alert-caution-fg: #E69089; --alert-caution-bg: #542C29;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0; color: var(--fg);
  background: linear-gradient(180deg, var(--bg-top) 0%, var(--bg-bottom) 100%) fixed;
  font: 16px/1.65 system-ui, -apple-system, "Segoe UI", sans-serif;
}
main { max-width: 720px; margin: 0 auto; padding: 16px 16px 64px; overflow-wrap: anywhere; }
/* 与会话标题同级：20 / 18 / 16.5 / 16 / 15 / 15，字重 600。 */
h1, h2, h3, h4, h5, h6 { line-height: 1.4; margin: 1.4em 0 .5em; font-weight: 600; }
h1 { font-size: 1.25em; }
h2 { font-size: 1.125em; }
h3 { font-size: 1.03125em; }
h4 { font-size: 1em; }
h5, h6 { font-size: .9375em; }
p { margin: .85em 0; }
a { color: var(--accent); text-decoration: underline; text-decoration-thickness: 0.6px; }
code {
  font-family: var(--mono); font-size: .875em; color: var(--code-fg);
  background: var(--code-bg); border: 0.5px solid var(--code-border);
  border-radius: 6px; padding: 1px 4px;
}
.code-well { background: var(--code-bg); border: 0.5px solid var(--code-border); border-radius: 14px; margin: 1em 0; overflow: hidden; }
.code-head { min-height: 36px; display: flex; align-items: center; background: var(--code-header); color: var(--fg-muted); padding: 0 8px 0 16px; }
.code-lang { flex: 1; font-family: var(--mono); font-size: 12px; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
pre.code { margin: 0; padding: 12px 16px; overflow-x: auto; background: transparent; border: 0; border-radius: 0; }
pre.code code { font-family: var(--mono); font-size: 13px; line-height: 1.55; color: var(--code-fg); background: none; border: 0; padding: 0; white-space: pre; font-feature-settings: "calt" 0, "liga" 0; }
.hljs-keyword, .hljs-doctag, .hljs-template-tag, .hljs-selector-tag, .hljs-name { color: var(--hl-keyword); }
.hljs-string, .hljs-regexp, .hljs-meta .hljs-string, .hljs-char.escape_ { color: var(--hl-string); }
.hljs-number, .hljs-literal, .hljs-symbol, .hljs-bullet { color: var(--hl-number); }
.hljs-comment, .hljs-quote { color: var(--hl-comment); font-style: italic; }
.hljs-title, .hljs-title.function_, .hljs-function, .hljs-section, .hljs-link { color: var(--hl-function); }
.hljs-section { font-weight: 600; }
.hljs-link { text-decoration: underline; }
.hljs-title.class_, .hljs-class .hljs-title, .hljs-type, .hljs-built_in, .hljs-selector-class, .hljs-selector-id { color: var(--hl-type); }
.hljs-attr, .hljs-attribute, .hljs-property, .hljs-selector-attr, .hljs-selector-pseudo { color: var(--hl-attr); }
.hljs-meta { color: var(--hl-meta); }
.hljs-operator, .hljs-punctuation { color: var(--hl-punct); }
.hljs-addition { color: var(--hl-add-fg); background: var(--hl-add-bg); }
.hljs-deletion { color: var(--hl-del-fg); background: var(--hl-del-bg); }
.hljs-emphasis { font-style: italic; }
.hljs-strong { font-weight: bold; }
blockquote { margin: 1em 0; padding: .1em 1em; border-left: 3px solid var(--rule); border-radius: 2px; color: var(--fg-muted); }
.alert { margin: 1em 0; padding: 10px 14px 10px 12px; border-radius: 10px; border-left: 3px solid var(--alert-fg); background: var(--alert-bg); }
.alert-title { display: flex; align-items: center; gap: 6px; color: var(--alert-fg); font-weight: 600; }
.alert-note { --alert-fg: var(--alert-note-fg); --alert-bg: var(--alert-note-bg); }
.alert-tip { --alert-fg: var(--alert-tip-fg); --alert-bg: var(--alert-tip-bg); }
.alert-important { --alert-fg: var(--alert-important-fg); --alert-bg: var(--alert-important-bg); }
.alert-warning { --alert-fg: var(--alert-warning-fg); --alert-bg: var(--alert-warning-bg); }
.alert-caution { --alert-fg: var(--alert-caution-fg); --alert-bg: var(--alert-caution-bg); }
.alert p { margin: .4em 0; }
ul, ol { padding-left: 1.5em; }
li { margin: .25em 0; }
li::marker { color: var(--fg-muted); }
li.task-item { list-style: none; margin-left: -1.4em; }
.task-item p.task { margin: .25em 0; }
input[type=checkbox] { -webkit-appearance: none; appearance: none; width: 16px; height: 16px; margin: 0 6px 0 0; border: 1px solid var(--fg-muted); border-radius: 4px; vertical-align: -3px; position: relative; background: transparent; }
input[type=checkbox]:checked { background: var(--accent); border-color: var(--accent); }
input[type=checkbox]:checked::after { content: ""; position: absolute; left: 4px; top: 1px; width: 4px; height: 8px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
.table-wrap { overflow-x: auto; margin: 1em 0; }
table { border-collapse: collapse; min-width: 40%; }
th, td { border: 0.5px solid var(--table-border); padding: 8px 12px; vertical-align: top; }
th { background: var(--code-header); font-weight: 600; }
tbody tr:nth-child(even) { background: var(--table-stripe); }
.math-block { margin: .8em 0; overflow-x: auto; text-align: center; }
.math-inline { white-space: nowrap; }
img { max-width: 100%; height: auto; border-radius: 8px; }
hr { border: 0; border-top: 0.5px solid var(--rule); margin: 1.5em 0; }
.image-missing { color: var(--fg-faint); }
@media print {
  body { background: #fff; color: #000; }
  main { max-width: none; padding: 0; }
  .code-well, table { border-color: #bbb; }
  a { color: #000; }
}
`.trim()

export function markdownTitle(markdown, fallback = 'Markdown') {
  const ast = parseMarkdown(markdown)
  const heading = ast.find((block) => block.type === 'heading' && block.level === 1)
  const title = heading ? plainInline(heading.inline).trim() : ''
  return Array.from(title || fallback || 'Markdown').slice(0, 120).join('')
}

export function buildHtmlDocument(title, markdown) {
  const body = renderBlocks(parseMarkdown(markdown))
  const safeTitle = escapeHtml(title || 'Markdown')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; base-uri 'none'; form-action 'none'">
<meta name="generator" content="local-markdown">
<title>${safeTitle}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}</main>
</body>
</html>
`
}

export function renderBodyHtml(markdown) {
  return renderBlocks(parseMarkdown(markdown))
}
