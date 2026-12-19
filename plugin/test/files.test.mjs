import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { baseNameFor, resolveExportDir, sanitizeStem, saveUnique } from '../lib/files.js'

test('文件名净化：去路径与控制字符，保留中文', () => {
  assert.equal(sanitizeStem('../../etc/passwd'), 'etcpasswd')
  assert.equal(sanitizeStem('笔记.md'), '笔记')
  assert.equal(sanitizeStem('a\u0000b\nc\\d:e'), 'abcde')
  assert.equal(sanitizeStem('   spaced  name  '), 'spaced name')
  assert.equal(Array.from(sanitizeStem('长'.repeat(100))).length, 60)
  assert.equal(sanitizeStem('...'), '')
})

test('默认文件名', () => {
  const now = new Date(2026, 11, 19, 22, 35)
  assert.match(baseNameFor({ source: 'message', now }), /^回复-20261219-2235$/)
  assert.match(baseNameFor({ source: 'typed', now }), /^markdown-20261219-2235$/)
  assert.equal(baseNameFor({ source: 'file', name: 'C:\\docs\\笔记.md', now }), '笔记')
  assert.match(baseNameFor({ source: 'file', name: '.md', now }), /^markdown-/)
})

test('同名写入不覆盖，依次加序号', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'local-md-test-'))
  try {
    const first = saveUnique(dir, '笔记', '.md', '# 一')
    const second = saveUnique(dir, '笔记', '.md', '# 二')
    const third = saveUnique(dir, '笔记', '.html', '<p>三</p>')
    assert.equal(path.basename(first), '笔记.md')
    assert.equal(path.basename(second), '笔记-2.md')
    assert.equal(path.basename(third), '笔记.html')
    assert.equal(readFileSync(first, 'utf8'), '# 一')
    assert.equal(readFileSync(second, 'utf8'), '# 二')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('导出目录：环境变量优先', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'local-md-export-'))
  try {
    const target = path.join(dir, 'nested')
    const resolved = resolveExportDir({ env: { DSH_MARKDOWN_EXPORT_DIR: target }, home: dir })
    assert.equal(resolved.dir, target)
    assert.equal(resolved.label, 'DSH_MARKDOWN_EXPORT_DIR')
    assert.ok(existsSync(target))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('导出目录：无手机存储时退回插件数据目录', () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'local-md-home-'))
  try {
    const resolved = resolveExportDir({
      env: { DSH_HOME: path.join(home, '.dsh') },
      home,
      exists: (target) => target !== '/sdcard' && target !== path.join(home, 'Downloads') && existsSync(target),
    })
    assert.equal(resolved.dir, path.join(home, '.dsh', 'dsh-go', 'markdown', 'exports'))
    assert.equal(resolved.label, '插件导出目录')
    assert.ok(existsSync(resolved.dir))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
