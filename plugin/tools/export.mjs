#!/usr/bin/env node
// 在电脑上把 Markdown 文件转成单个自包含 HTML（不依赖 DSH，只用 Node 内置模块）。
// 用法：node tools/export.mjs note.md [-o note.html] [--force]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildHtmlDocument, markdownTitle } from '../lib/html.js'

function usage() {
  console.log(`用法：node tools/export.mjs <input.md> [-o <out.html>] [--force]

把 Markdown 转成不依赖 DSH、离线可用、深浅色自适应的单个 HTML 文件。
默认输出到输入文件旁边的同名 .html；目标已存在时需要 --force。`)
}

let input = ''
let out = ''
let force = false
const args = process.argv.slice(2)
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]
  if (arg === '-o' || arg === '--out') {
    i += 1
    out = args[i] ?? ''
    if (out === '') { console.error('缺少 -o 的输出路径'); process.exit(2) }
  } else if (arg === '-f' || arg === '--force') {
    force = true
  } else if (arg === '-h' || arg === '--help') {
    usage()
    process.exit(0)
  } else if (arg.startsWith('-')) {
    console.error(`未知参数：${arg}`)
    usage()
    process.exit(2)
  } else if (input === '') {
    input = arg
  } else {
    console.error(`只接受一个输入文件：${arg}`)
    process.exit(2)
  }
}

if (input === '') {
  usage()
  process.exit(2)
}
if (!existsSync(input)) {
  console.error(`找不到输入文件：${input}`)
  process.exit(1)
}

const markdown = readFileSync(input, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const defaultOut = /\.(md|markdown|mdown|txt)$/i.test(input)
  ? input.replace(/\.(md|markdown|mdown|txt)$/i, '.html')
  : `${input}.html`
const target = path.resolve(out === '' ? defaultOut : out)

if (existsSync(target) && !force) {
  console.error(`目标已存在：${target}（加 --force 覆盖）`)
  process.exit(1)
}

const fallbackTitle = path.basename(input, path.extname(input))
const html = buildHtmlDocument(markdownTitle(markdown, fallbackTitle), markdown)
mkdirSync(path.dirname(target), { recursive: true })
writeFileSync(target, html, 'utf8')
console.log(`已导出：${target}`)
