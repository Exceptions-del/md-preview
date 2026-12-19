import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { INDEX_NAME, createSessionSync } from '../lib/sessions.js'

test('扫描所有会话的工具调用，收集存在的 Markdown 文件', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'md-sessions-'))
  try {
    const workspace = path.join(root, 'workspace')
    const sessionDir = path.join(root, 'sessions', '--workspace--', 'session-1')
    const sharedDir = path.join(root, 'shared')
    mkdirSync(workspace, { recursive: true })
    mkdirSync(sessionDir, { recursive: true })
    mkdirSync(sharedDir, { recursive: true })

    const report = path.join(workspace, '报告.md')
    const notes = path.join(workspace, '笔记.md')
    const missing = path.join(workspace, 'missing.md')
    const code = path.join(workspace, 'app.js')
    writeFileSync(report, '# 报告\n\n内容')
    writeFileSync(notes, '笔记')
    writeFileSync(code, 'console.log(1)')
    writeFileSync(path.join(sharedDir, '导出.md'), '# 导出')

    const events = [
      { type: 'session', id: 'session-1', cwd: workspace, createdAt: 1 },
      { type: 'session/title', time: 2, data: { title: '写报告', source: { kind: 'provider' } } },
      { type: 'tool/call', time: 10, data: { name: 'write', arguments: JSON.stringify({ file_path: report }) } },
      {
        type: 'tool/call',
        time: 20,
        data: {
          name: 'apply_patch',
          arguments: JSON.stringify({ input: `*** Begin Patch\n*** Add File: ${notes}\n+x\n*** End Patch` }),
        },
      },
      { type: 'tool/call', time: 30, data: { name: 'write', arguments: JSON.stringify({ file_path: missing }) } },
      { type: 'tool/call', time: 40, data: { name: 'write', arguments: JSON.stringify({ file_path: code }) } },
      { type: 'tool/call', time: 50, data: { name: 'present', arguments: JSON.stringify({ files: [{ path: report }] }) } },
      { type: 'deliverables/presented', time: 51, data: { files: [{ path: report }] } },
    ]
    const log = `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
    writeFileSync(path.join(sessionDir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(log)))

    const sync = createSessionSync({
      sessionsDir: path.join(root, 'sessions'),
      sharedDir,
      intervalMs: 999999,
    })
    const result = await sync.run()
    assert.equal(result.error, '')
    const index = JSON.parse(readFileSync(path.join(sharedDir, INDEX_NAME), 'utf8'))
    assert.equal(index.v, 1)
    assert.equal(index.total, result.count)
    assert.ok(result.skipped >= 1, 'missing file counted as skipped')

    const reports = index.items.filter((item) => item.path === report)
    assert.equal(reports.length, 1)
    assert.equal(reports[0].sessionTitle, '写报告')
    assert.equal(reports[0].content, '# 报告\n\n内容')
    assert.equal(reports[0].name, '报告.md')
    assert.ok(index.items.some((item) => item.path === notes))
    assert.ok(index.items.some((item) => item.path === path.join(sharedDir, '导出.md')))
    assert.ok(!index.items.some((item) => item.name === 'app.js'))
    assert.ok(!index.items.some((item) => item.name === 'missing.md'))
    assert.ok(reports[0].id && reports[0].updatedAt >= 50)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('同一文件被多个会话写过时只保留最新一条', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'md-sessions-'))
  try {
    const workspace = path.join(root, 'workspace')
    const sharedDir = path.join(root, 'shared')
    mkdirSync(workspace, { recursive: true })
    mkdirSync(sharedDir, { recursive: true })
    const file = path.join(workspace, '共享.md')
    writeFileSync(file, 'latest')

    for (const [name, time, title] of [['session-1', 10, '旧会话'], ['session-2', 20, '新会话']]) {
      const dir = path.join(root, 'sessions', '--workspace--', name)
      mkdirSync(dir, { recursive: true })
      const log = [
        { type: 'session', id: name, cwd: workspace, createdAt: 1 },
        { type: 'session/title', time: 2, data: { title } },
        { type: 'tool/call', time, data: { name: 'edit', arguments: JSON.stringify({ file_path: file }) } },
      ].map((event) => JSON.stringify(event)).join('\n') + '\n'
      writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(log)))
    }

    const sync = createSessionSync({ sessionsDir: path.join(root, 'sessions'), sharedDir, intervalMs: 999999 })
    await sync.run()
    const index = JSON.parse(readFileSync(path.join(sharedDir, INDEX_NAME), 'utf8'))
    const items = index.items.filter((item) => item.path === file)
    assert.equal(items.length, 1)
    assert.equal(items[0].sessionTitle, '新会话')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
