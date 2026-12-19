// local-markdown：dsh-go 原生插件。
// 长按助手回复、选手机里的 .md 文件，或在面板里粘贴 Markdown → 原生分页预览，
// 可复制、存为 .md 或单个自包含 HTML。逻辑只跑在引擎里，App 只画视图。
import { analyzeDocument, buildView } from './native.js'
import { buildHtmlDocument, markdownTitle } from './html.js'
import { baseNameFor, resolveExportDir, saveUnique } from './files.js'
import { createSessionSync } from './sessions.js'
import os from 'node:os'
import path from 'node:path'

export const name = 'local-markdown'

const MAX_FILE_BYTES = 512 * 1024
const MAX_COPY_CHARS = 8000

let current = null
let pageIndex = 0
let formText = ''
let lastExport = null
let error = ''
let sequence = 0

function zhOf(caps, event) {
  const locale = caps?.locale ?? event?.locale ?? ''
  return !String(locale).toLowerCase().startsWith('en')
}

function trimToBytes(text, maxBytes) {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= maxBytes) return { text, truncated: false }
  let sliced = bytes.subarray(0, maxBytes).toString('utf8')
  if (sliced.endsWith('\uFFFD')) sliced = sliced.slice(0, -1)
  return { text: sliced, truncated: true }
}

function setDocument({ name: docName, source, text }) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n')
  const prepared = analyzeDocument(normalized)
  sequence += 1
  current = {
    id: `doc-${sequence}`,
    name: docName || 'Markdown',
    source,
    text: normalized,
    pages: prepared.pages,
    createdAt: Date.now(),
  }
  pageIndex = 0
  lastExport = null
  error = ''
  return current
}

function statePatch() {
  return {
    form: { text: formText },
    page: pageIndex,
    totalPages: current?.pages.length ?? 0,
    lastExport,
    error,
  }
}

function emitData(scope, emit) {
  emit(statePatch())
  return () => {}
}

function fail(zh, message) {
  error = message
  return [{ patch: { error } }, { refresh: 'markdown' }, { toast: zh }]
}

function exportCurrent(kind, zh) {
  if (!current) return { toast: zh ? '还没有内容可导出' : 'Nothing to export yet' }
  try {
    const target = resolveExportDir()
    const base = baseNameFor({ source: current.source, name: current.name, now: new Date() })
    const content = kind === 'html'
      ? buildHtmlDocument(markdownTitle(current.text, current.name), current.text)
      : current.text
    const file = saveUnique(target.dir, base, kind === 'html' ? '.html' : '.md', content)
    lastExport = { kind, path: file, dir: target.dir }
    error = ''
    return [
      { patch: { lastExport, error: '' } },
      { refresh: 'markdown' },
      { toast: zh ? `已存到 ${target.label}` : `Saved to ${target.label}` },
    ]
  } catch {
    error = zh ? '导出失败：没有可写的目录' : 'Export failed: no writable folder'
    return [
      { patch: { error } },
      { refresh: 'markdown' },
      { toast: zh ? '导出失败，没找到可写的位置' : 'Export failed: no writable location' },
    ]
  }
}

export function apply(ctx) {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  let sharedDir = ''
  try {
    sharedDir = resolveExportDir().dir
  } catch {}
  const sync = sharedDir
    ? createSessionSync({ sessionsDir: path.join(dshHome, 'sessions'), sharedDir })
    : null
  if (sync) ctx.effect(() => sync.start())

  ctx.inject(['dshGo'], (ctx) => {
    if (sync) {
      // 输入框加号面板里的「同步会话」：立刻重扫会话并刷新共享索引
      ctx.dshGo.on('md-sync', (scope, event) => {
        const zh = zhOf(undefined, event)
        return {
          pending: { label: zh ? '正在同步会话' : 'Syncing sessions', timeoutMs: 60_000 },
          result: async () => {
            const result = await sync.run()
            if (result.error) return { toast: zh ? '同步失败，请稍后再试' : 'Sync failed' }
            return { toast: zh ? `已同步 ${result.count} 个 Markdown` : `Synced ${result.count} Markdown` }
          },
        }
      })
    }

    // 长按助手回复：载入这条回复的 Markdown，打开预览面板
    ctx.dshGo.on('md-preview', (scope, event) => {
      const zh = zhOf(undefined, event)
      const raw = String(scope?.message ?? '')
      if (raw.trim() === '') return { toast: zh ? '这条回复里没有文字' : 'This reply has no text' }
      const { text, truncated } = trimToBytes(raw, MAX_FILE_BYTES)
      setDocument({ name: zh ? '助手回复' : 'Assistant reply', source: 'message', text })
      if (truncated) {
        error = zh ? '内容超过 512 KiB，只预览了前面部分。' : 'Over 512 KiB; only the start is shown.'
        return { open: 'panel:markdown', toast: zh ? '内容较长，只预览了开头' : 'Long reply; previewing the start' }
      }
      return { open: 'panel:markdown' }
    })

    ctx.dshGo.panel('markdown', {
      view: (scope, caps) => buildView({
        doc: current ? { name: current.name, text: current.text, pages: current.pages } : null,
        state: { page: pageIndex, lastExport, error },
        caps,
      }),
      data: emitData,
      actions: {
        preview: (scope, event) => {
          const zh = zhOf(undefined, event)
          const value = event?.value?.values?.['data.form.text']
          const text = String(value ?? '')
          if (text.trim() === '') return { toast: zh ? '先写或粘贴 Markdown' : 'Write or paste Markdown first' }
          const { text: limited, truncated } = trimToBytes(text, MAX_FILE_BYTES)
          setDocument({ name: zh ? '粘贴的 Markdown' : 'Pasted Markdown', source: 'typed', text: limited })
          formText = ''
          if (truncated) error = zh ? '内容超过 512 KiB，只预览了前面部分。' : 'Over 512 KiB; only the start is shown.'
          return [
            { patch: statePatch() },
            { refresh: 'markdown' },
            { toast: zh ? '预览已更新' : 'Preview updated' },
          ]
        },

        pick: () => ({ type: 'pickFile', action: 'picked', maxFiles: 1 }),

        picked: (scope, event) => {
          const zh = zhOf(undefined, event)
          const value = event?.value
          if (!value || value.status === 'cancelled') {
            return { toast: zh ? '已取消选择' : 'Selection cancelled' }
          }
          if (value.status !== 'selected') {
            return fail(zh, zh ? '没能读取这个文件' : 'Could not read this file')
          }
          const file = Array.isArray(value.files) ? value.files[0] : null
          if (!file) return fail(zh, zh ? '没有收到文件' : 'No file was received')
          if (Number(file.bytes) > MAX_FILE_BYTES) {
            return fail(zh, zh ? '文件超过 512 KiB，请先截短一些' : 'The file is over 512 KiB; shorten it first')
          }
          let bytes
          try {
            bytes = ctx.dshGo.readPickedFile(file.handle)
          } catch {
            return fail(zh, zh ? '文件已经失效，请再选一次' : 'The file expired; pick it again')
          }
          if (!bytes || bytes.length === 0) return fail(zh, zh ? '这个文件是空的' : 'The file is empty')
          if (bytes.length > MAX_FILE_BYTES) {
            return fail(zh, zh ? '文件超过 512 KiB，请先截短一些' : 'The file is over 512 KiB; shorten it first')
          }
          let hasNul = false
          const scan = Math.min(bytes.length, 8192)
          for (let i = 0; i < scan; i += 1) {
            if (bytes[i] === 0) { hasNul = true; break }
          }
          if (hasNul) return fail(zh, zh ? '这看起来不是文本文件' : 'This does not look like a text file')
          const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '')
          const bad = (text.match(/\uFFFD/g) ?? []).length
          if (bad > 3 && bad / Math.max(1, text.length) > 0.01) {
            return fail(zh, zh ? '这看起来不是 UTF-8 文本文件' : 'This does not look like a UTF-8 text file')
          }
          const pickedName = (typeof file.name === 'string' && file.name.trim() !== '')
            ? file.name.split(/[\\/]/).pop()
            : 'Markdown.md'
          setDocument({ name: pickedName, source: 'file', text })
          formText = ''
          return [
            { patch: statePatch() },
            { refresh: 'markdown' },
            { toast: zh ? '已载入文件' : 'File loaded' },
          ]
        },

        page: (scope, event) => {
          const zh = zhOf(undefined, event)
          const total = current?.pages.length ?? 0
          const target = Number(event?.value?.page)
          if (!Number.isInteger(target) || target < 0 || target >= total) {
            return { toast: zh ? '这一页不在了' : 'That page is gone' }
          }
          pageIndex = target
          return [{ patch: { page: pageIndex } }, { refresh: 'markdown' }]
        },

        copyMd: (scope, event) => {
          const zh = zhOf(undefined, event)
          if (!current) return { toast: zh ? '还没有内容可复制' : 'Nothing to copy yet' }
          if (Array.from(current.text).length > MAX_COPY_CHARS) {
            return { toast: zh ? '太长了，请用「存为 .md」' : 'Too long; use Save .md' }
          }
          return { copy: current.text, toast: zh ? '已复制 Markdown' : 'Markdown copied' }
        },

        exportMd: (scope, event) => exportCurrent('md', zhOf(undefined, event)),
        exportHtml: (scope, event) => exportCurrent('html', zhOf(undefined, event)),
      },
    })
  })
}
