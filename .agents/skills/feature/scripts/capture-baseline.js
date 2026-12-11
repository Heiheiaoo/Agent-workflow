#!/usr/bin/env node
'use strict'

/**
 * Universal Git Baseline Collector (auto-detects single-repo or multi-repo workspaces)
 * Usage:
 *   node .agents/skills/feature/scripts/capture-baseline.js [repos...] [--out <scratch/baselines/dir>]
 * Examples:
 *   node .agents/skills/feature/scripts/capture-baseline.js
 *   node .agents/skills/feature/scripts/capture-baseline.js backend frontend --out "/path/to/scratch/baselines/2026-01-01-demo"
 */

const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '../../../..')
const SKIP_DIRS = new Set(['node_modules', '.git', '.agents', 'docs', 'dist', 'build', 'target', '.venv', 'venv'])

function hasGitDir(dir) {
  return fs.existsSync(path.join(dir, '.git'))
}

function discoverRepos(rootDir) {
  if (hasGitDir(rootDir)) {
    return [{ label: path.basename(rootDir), dir: rootDir, isRoot: true }]
  }
  const repos = []
  try {
    const entries = fs.readdirSync(rootDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
      const subDir = path.join(rootDir, entry.name)
      if (hasGitDir(subDir)) {
        repos.push({ label: entry.name, dir: subDir, isRoot: false })
      }
    }
  } catch {
    return []
  }
  repos.sort((a, b) => a.label.localeCompare(b.label))
  return repos
}

function parseArgs(argv) {
  const requested = []
  let outDir = null
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i]
    if ((arg === '--out' || arg === '-o') && argv[i + 1]) {
      outDir = path.resolve(argv[++i])
      continue
    }
    if (arg.startsWith('--out=')) {
      outDir = path.resolve(arg.slice(6))
      continue
    }
    if (!arg.startsWith('-')) {
      requested.push(arg.replace(/[\\/]+$/, ''))
    }
  }
  return { requested, outDir }
}

function runGit(repoDir, args) {
  return execFileSync('git', ['-C', repoDir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trimEnd()
}

function main() {
  const { requested, outDir } = parseArgs(process.argv)
  const discovered = discoverRepos(ROOT)
  let targets = discovered

  if (requested.length > 0) {
    const reqSet = new Set(requested)
    targets = discovered.filter(r => reqSet.has(r.label) || (r.isRoot && reqSet.has('.')))
  }

  const lines = []
  let hasDirty = false

  for (const repo of targets) {
    const branch = runGit(repo.dir, ['branch', '--show-current']) || 'DETACHED'
    const head = runGit(repo.dir, ['rev-parse', '--short=12', 'HEAD'])
    const statusRaw = runGit(repo.dir, ['status', '--short'])

    if (!statusRaw.trim()) {
      lines.push(`${repo.label}: ${branch} @ ${head}, clean`)
      continue
    }

    hasDirty = true
    const dirtyFiles = statusRaw.split(/\r?\n/).filter(Boolean)
    lines.push(`${repo.label}: ${branch} @ ${head}, dirty (${dirtyFiles.length} paths)`)
    for (const df of dirtyFiles) {
      lines.push(`  ${df}`)
    }

    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true })
      const safeName = repo.label.replace(/[^A-Za-z0-9._-]/g, '_')
      const staged = runGit(repo.dir, ['diff', '--cached'])
      const unstaged = runGit(repo.dir, ['diff'])
      if (staged) fs.writeFileSync(path.join(outDir, `${safeName}-staged.patch`), staged + '\n', 'utf8')
      if (unstaged) fs.writeFileSync(path.join(outDir, `${safeName}-unstaged.patch`), unstaged + '\n', 'utf8')
    }
  }

  const summary = lines.join('\n')
  if (hasDirty && outDir) {
    fs.mkdirSync(outDir, { recursive: true })
    fs.writeFileSync(path.join(outDir, 'baseline.txt'), summary + '\n', 'utf8')
  }
  process.stdout.write((summary || 'No Git repositories detected.') + '\n')
}

main()
