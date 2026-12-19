// 扫描 DSH Go 所有会话，收集助手生成/保存过的 Markdown 文件，
// 把目录和内容写成一个共享的 JSON 索引，供独立 App 读取。
import { createHash } from 'node:crypto'
import {
  mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync,
} from 'node:fs'
import { promisify } from 'node:util'
import { zstdDecompress } from 'node:zlib'
import path from 'node:path'

const zstd = promisify(zstdDecompress)
export const INDEX_NAME = 'dsh-md-index.json'
export const MAX_FILE_BYTES = 512 * 1024
const MAX_ITEMS = 200
const MAX_TOTAL_BYTES = 4 * 1024 * 1024

function listSessionFiles(root) {
  const files = []
  if (!root) return files
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== '.git') stack.push(full)
      } else if (entry.isFile() && /^session\.v\d+\.jsonl(?:\.zstd)?$/.test(entry.name)) {
        files.push(full)
      }
    }
  }
  return files
}

function resolvePath(cwd, value) {
  const text = String(value ?? '').trim()
  if (text === '') return ''
  if (path.isAbsolute(text)) return path.normalize(text)
  return path.resolve(cwd || '/', text)
}

async function readSession(file) {
  let raw
  try {
    raw = readFileSync(file)
  } catch {
    return null
  }
  let text
  if (file.endsWith('.zstd')) {
    try {
      const out = await zstd(raw)
      text = out.toString('utf8')
    } catch {
      return null
    }
  } else {
    text = raw.toString('utf8')
  }

  let cwd = ''
  let sessionId = ''
  let title = ''
  const contributions = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    if (line.includes('"type":"session"')) {
      try {
        const event = JSON.parse(line)
        if (event.type === 'session') {
          cwd = typeof event.cwd === 'string' ? event.cwd : ''
          sessionId = typeof event.id === 'string' ? event.id : ''
        }
      } catch {}
      continue
    }
    if (line.includes('"type":"session/title"')) {
      try {
        const event = JSON.parse(line)
        const candidate = event.data?.title
        if (typeof candidate === 'string' && candidate.trim() !== '') title = candidate.trim()
      } catch {}
      continue
    }
    if (line.includes('"type":"deliverables/presented"')) {
      try {
        const event = JSON.parse(line)
        for (const file2 of event.data?.files ?? []) {
          const target = resolvePath(cwd, file2?.path)
          if (/\.(md|markdown)$/i.test(target)) {
            contributions.push({ path: target, time: Number(event.time) || 0, source: 'present' })
          }
        }
      } catch {}
      continue
    }
    if (!line.includes('"type":"tool/call"')) continue
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event.type !== 'tool/call') continue
    const data = event.data ?? {}
    const name = data.name
    if (name !== 'write' && name !== 'edit' && name !== 'apply_patch' && name !== 'present') continue
    let args
    try {
      args = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : data.arguments
    } catch {
      continue
    }
    const paths = []
    if (name === 'write' || name === 'edit') {
      if (typeof args?.file_path === 'string') paths.push(args.file_path)
    } else if (name === 'present') {
      for (const file2 of args?.files ?? []) {
        if (typeof file2?.path === 'string') paths.push(file2.path)
      }
    } else if (name === 'apply_patch') {
      for (const match of String(args?.input ?? '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) {
        paths.push(match[1].trim())
      }
    }
    for (const rawPath of paths) {
      if (!/\.(md|markdown)$/i.test(rawPath)) continue
      contributions.push({
        path: resolvePath(cwd, rawPath),
        time: Number(event.time) || 0,
        source: name,
      })
    }
  }
  return { sessionId, cwd, title, contributions }
}

async function collect({ cache, sessionsDir, sharedDir }) {
  const byPath = new Map()
  let skipped = 0

  for (const file of listSessionFiles(sessionsDir)) {
    let stat
    try {
      stat = statSync(file)
    } catch {
      continue
    }
    let cached = cache.get(file)
    if (!cached || cached.mtimeMs !== stat.mtimeMs || cached.size !== stat.size) {
      const parsed = await readSession(file)
      if (parsed) {
        cached = { mtimeMs: stat.mtimeMs, size: stat.size, parsed }
        cache.set(file, cached)
      }
    }
    if (!cached) continue
    const parsed = cached.parsed
    for (const contribution of parsed.contributions) {
      const existing = byPath.get(contribution.path)
      if (!existing) {
        byPath.set(contribution.path, {
          ...contribution,
          sessionId: parsed.sessionId,
          sessionTitle: parsed.title,
        })
      } else {
        if (contribution.time > existing.time) {
          existing.time = contribution.time
          existing.source = contribution.source
          existing.sessionId = parsed.sessionId
          existing.sessionTitle = parsed.title
        } else if (!existing.sessionTitle && parsed.title) {
          existing.sessionTitle = parsed.title
        }
      }
    }
  }

  // 共享输出目录顶层的 md 也列进来（有些会话用脚本直接生成在这里）。
  try {
    for (const entry of readdirSync(sharedDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.(md|markdown)$/i.test(entry.name)) continue
      const full = path.join(sharedDir, entry.name)
      if (byPath.has(full)) continue
      let stat
      try {
        stat = statSync(full)
      } catch {
        continue
      }
      byPath.set(full, {
        path: full,
        time: stat.mtimeMs,
        source: 'downloads',
        sessionId: '',
        sessionTitle: '共享目录',
      })
    }
  } catch {}

  const candidates = [...byPath.values()].sort((a, b) => (b.time || 0) - (a.time || 0))
  const items = []
  let totalBytes = 0
  for (const candidate of candidates) {
    if (items.length >= MAX_ITEMS || totalBytes >= MAX_TOTAL_BYTES) {
      skipped += 1
      continue
    }
    let stat
    try {
      stat = statSync(candidate.path)
    } catch {
      skipped += 1
      continue
    }
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
      skipped += 1
      continue
    }
    if (totalBytes + stat.size > MAX_TOTAL_BYTES) {
      skipped += 1
      continue
    }
    let content
    try {
      content = readFileSync(candidate.path, 'utf8')
    } catch {
      continue
    }
    if (content.includes('\u0000')) {
      skipped += 1
      continue
    }
    if (content.startsWith('\uFEFF')) content = content.slice(1)
    const name = path.basename(candidate.path)
    items.push({
      id: createHash('sha1').update(candidate.path).digest('hex').slice(0, 12),
      title: name.replace(/\.(md|markdown)$/i, '') || name,
      name,
      path: candidate.path,
      source: candidate.source,
      sessionId: candidate.sessionId || '',
      sessionTitle: candidate.sessionTitle || '',
      updatedAt: candidate.time || stat.mtimeMs,
      bytes: Buffer.byteLength(content, 'utf8'),
      content,
    })
    totalBytes += stat.size
  }
  return { items, skipped }
}

export function writeSessionIndex(sharedDir, text) {
  mkdirSync(sharedDir, { recursive: true })
  const target = path.join(sharedDir, INDEX_NAME)
  const tmp = `${target}.${process.pid}.tmp`
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, target)
  return target
}

/**
 * 定期检查会话日志（按 mtime/size 缓存，没变化就不重新解压），
 * 有变化时刷新共享索引。也可以直接 run() 强制同步。
 */
export function createSessionSync({ sessionsDir, sharedDir, intervalMs = 60_000 } = {}) {
  const cache = new Map()
  let timer = null
  let first = null
  let running = null
  let lastHash = ''
  let last = { count: 0, skipped: 0, error: '', path: '' }

  function run() {
    if (running) return running
    running = (async () => {
      try {
        const { items, skipped } = await collect({ cache, sessionsDir, sharedDir })
        const index = {
          v: 1,
          app: 'local-markdown',
          updatedAt: Date.now(),
          total: items.length,
          skipped,
          items,
        }
        const json = JSON.stringify(index)
        const hash = createHash('sha1')
          .update(json.replace(/"updatedAt":\d+/, ''))
          .digest('hex')
        let target = last.path
        if (hash !== lastHash) {
          target = writeSessionIndex(sharedDir, json)
          lastHash = hash
        }
        last = { count: items.length, skipped, error: '', path: target }
      } catch (error) {
        last = { ...last, error: String(error?.message ?? error) }
      } finally {
        running = null
      }
      return last
    })()
    return running
  }

  function start() {
    const kick = () => { run().catch(() => {}) }
    first = setTimeout(kick, 1200)
    timer = setInterval(kick, intervalMs)
    return () => {
      if (first) clearTimeout(first)
      if (timer) clearInterval(timer)
      first = null
      timer = null
    }
  }

  return { run, start, last: () => last }
}
