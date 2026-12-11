#!/usr/bin/env node
'use strict'

/**
 * Universal SessionStart Hook: auto-detects single-repo or multi-repo Git workspaces
 * and injects a concise read-only baseline snapshot into session startup context.
 * Never modifies repository state and fails open.
 */

const { execFile } = require('child_process')
const fs = require('fs')
const path = require('path')

const MAX_DIRTY_LINES = 12
const GIT_TIMEOUT_MS = 1500
const SKIP_DIRS = new Set(['node_modules', '.git', '.agents', 'docs', 'dist', 'build', 'target', '.venv', 'venv'])

function execGit(repoDir, args) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-C', repoDir, ...args],
      { encoding: 'utf8', timeout: GIT_TIMEOUT_MS, windowsHide: true },
      (err, stdout) => {
        if (err) reject(err)
        else resolve(String(stdout || '').trimEnd())
      }
    )
  })
}

function hasGitDir(dir) {
  return fs.existsSync(path.join(dir, '.git'))
}

function discoverRepos(rootDir) {
  if (hasGitDir(rootDir)) {
    return [{ label: path.basename(rootDir), dir: rootDir }]
  }
  const repos = []
  try {
    const entries = fs.readdirSync(rootDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
      const subDir = path.join(rootDir, entry.name)
      if (hasGitDir(subDir)) {
        repos.push({ label: entry.name, dir: subDir })
      }
    }
  } catch {
    return []
  }
  repos.sort((a, b) => a.label.localeCompare(b.label))
  return repos
}

function resolveWorkspaceRoot(payload) {
  const candidates = []
  if (Array.isArray(payload?.workspacePaths)) candidates.push(...payload.workspacePaths)
  if (payload?.cwd) candidates.push(payload.cwd)
  candidates.push(path.resolve(__dirname, '../..'))

  for (const dir of candidates) {
    if (!dir) continue
    const abs = path.resolve(String(dir))
    if (discoverRepos(abs).length > 0) return abs
  }
  return path.resolve(__dirname, '../..')
}

async function inspectRepo({ label, dir }) {
  try {
    const [branchRaw, head, statusRaw] = await Promise.all([
      execGit(dir, ['branch', '--show-current']),
      execGit(dir, ['rev-parse', '--short=12', 'HEAD']),
      execGit(dir, ['status', '--short'])
    ])
    const branch = branchRaw || 'DETACHED'
    const dirtyLines = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean) : []
    if (dirtyLines.length === 0) {
      return `${label}: ${branch} @ ${head}, clean`
    }
    const shown = dirtyLines.slice(0, MAX_DIRTY_LINES).map(l => `  ${l}`)
    if (dirtyLines.length > MAX_DIRTY_LINES) {
      shown.push(`  ... (+${dirtyLines.length - MAX_DIRTY_LINES} more paths)`)
    }
    return [`${label}: ${branch} @ ${head}, dirty (${dirtyLines.length} paths)`, ...shown].join('\n')
  } catch {
    return `${label}: git status unavailable`
  }
}

async function run(payload) {
  const rootDir = resolveWorkspaceRoot(payload)
  const repos = discoverRepos(rootDir)
  if (repos.length === 0) return {}

  const summaries = (await Promise.all(repos.map(inspectRepo))).filter(Boolean)
  if (summaries.length === 0) return {}

  const msg = [
    '[SessionStart 基线快照] 仅作会话开局只读参考（如进入第 2/3/4 类任务且存在 dirty，写入前仍须按 00-entry.md 运行 capture-baseline.js --out 导出初始补丁）：',
    ...summaries
  ].join('\n')

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: msg
        }
      }
    ]
  }
}

let raw = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => {
  raw += chunk
})
process.stdin.on('end', async () => {
  try {
    const payload = raw.trim() ? JSON.parse(raw) : {}
    const out = await run(payload)
    process.stdout.write(JSON.stringify(out))
  } catch {
    process.stdout.write('{}')
  }
})
