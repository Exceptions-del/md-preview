// 导出目录选择、文件名净化与不覆盖写入。
import { accessSync, constants, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function sanitizeStem(value, max = 60) {
  let stem = String(value ?? '').replace(/\.(md|markdown|mdown|txt)$/i, '')
  stem = Array.from(stem).filter((ch) => {
    const code = ch.codePointAt(0)
    return !(code < 0x20 || code === 0x7f) && !'\\/:*?"<>|'.includes(ch)
  }).join('')
  stem = stem.replace(/\s+/g, ' ').replace(/^[.\s]+/, '').replace(/[.\s]+$/, '')
  stem = Array.from(stem).slice(0, max).join('').trim()
  return stem
}

function stampOf(now) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

export function baseNameFor({ source = 'typed', name = '', now = new Date() } = {}) {
  if (source === 'file') {
    const base = String(name ?? '').split(/[\\/]/).pop() ?? ''
    const stem = sanitizeStem(base)
    if (stem !== '') return stem
  }
  if (source === 'message') return `回复-${stampOf(now)}`
  return `markdown-${stampOf(now)}`
}

function ensureWritable(dir) {
  try {
    mkdirSync(dir, { recursive: true })
    accessSync(dir, constants.W_OK)
    return true
  } catch {
    return false
  }
}

export function resolveExportDir({
  env = process.env,
  home = os.homedir(),
  exists = existsSync,
} = {}) {
  const dshHome = env.DSH_HOME || path.join(home, '.dsh')
  const candidates = []
  if (env.DSH_MARKDOWN_EXPORT_DIR) {
    candidates.push({ dir: env.DSH_MARKDOWN_EXPORT_DIR, label: 'DSH_MARKDOWN_EXPORT_DIR' })
  }
  if (exists('/sdcard')) {
    candidates.push({ dir: '/sdcard/Download/DSH-Go', label: 'Downloads/DSH-Go' })
  }
  const homeDownloads = path.join(home, 'Downloads')
  if (exists(homeDownloads)) {
    candidates.push({ dir: homeDownloads, label: 'Downloads' })
  }
  candidates.push({
    dir: path.join(dshHome, 'dsh-go', 'markdown', 'exports'),
    label: '插件导出目录',
  })
  for (const candidate of candidates) {
    if (ensureWritable(candidate.dir)) return candidate
  }
  throw new Error('没有可写的导出目录')
}

export function saveUnique(dir, base, ext, content) {
  const suffix = ext.startsWith('.') ? ext : `.${ext}`
  const stem = sanitizeStem(base) || 'markdown'
  for (let n = 1; n <= 999; n += 1) {
    const fileName = n === 1 ? `${stem}${suffix}` : `${stem}-${n}${suffix}`
    const full = path.join(dir, fileName)
    try {
      writeFileSync(full, content, { encoding: 'utf8', flag: 'wx', mode: 0o644 })
      return full
    } catch (error) {
      if (error && error.code === 'EEXIST') continue
      throw error
    }
  }
  throw new Error('同名文件太多了')
}
