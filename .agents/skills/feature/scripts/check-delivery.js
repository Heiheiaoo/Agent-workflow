#!/usr/bin/env node
'use strict'

/**
 * Universal Pre-Delivery Read-Only Checker (auto-detects single-repo or multi-repo workspaces)
 * Compares current working-tree changes against an optional capture-baseline.js snapshot,
 * flags stray temp/fragmented test files, and drafts compliant whitelist git add / commit commands.
 * Never modifies files or Git state.
 *
 * Usage:
 *   node .agents/skills/feature/scripts/check-delivery.js [repos...] [--baseline <dir|baseline.txt>] [--scope <scope>] [--summary "<摘要>"]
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
  let baselinePath = null
  let scopeOverride = ''
  let summaryOverride = ''

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i]
    if ((arg === '--baseline' || arg === '-b') && argv[i + 1]) {
      baselinePath = path.resolve(argv[++i])
      continue
    }
    if (arg.startsWith('--baseline=')) {
      baselinePath = path.resolve(arg.slice('--baseline='.length))
      continue
    }
    if (arg === '--scope' && argv[i + 1]) {
      scopeOverride = argv[++i]
      continue
    }
    if (arg.startsWith('--scope=')) {
      scopeOverride = arg.slice('--scope='.length)
      continue
    }
    if (arg === '--summary' && argv[i + 1]) {
      summaryOverride = argv[++i]
      continue
    }
    if (arg.startsWith('--summary=')) {
      summaryOverride = arg.slice('--summary='.length)
      continue
    }
    if (!arg.startsWith('-')) {
      requested.push(arg.replace(/[\\/]+$/, ''))
    }
  }

  return { requested, baselinePath, scopeOverride, summaryOverride }
}

function runGit(repoDir, args) {
  return execFileSync('git', ['-C', repoDir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trimEnd()
}

function parsePorcelainLine(line) {
  if (!line) return null
  const m = line.match(/^([ MADRCU?!]{2})\s(.+)$/) || line.match(/^([MADRCU?!]{1,2})\s+(.+)$/)
  if (!m) return null
  const status = m[1].padStart(2, ' ')
  let filePath = m[2].trim()
  if (filePath.includes(' -> ')) {
    filePath = filePath.split(' -> ').pop().trim()
  }
  if (filePath.startsWith('"') && filePath.endsWith('"')) {
    filePath = filePath.slice(1, -1)
  }
  return { status, path: filePath.replace(/\\/g, '/') }
}

function loadBaseline(baselinePath) {
  if (!baselinePath) return null
  let file = baselinePath
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    file = path.join(file, 'baseline.txt')
  }
  if (!fs.existsSync(file)) {
    return { missing: file, byRepo: new Map() }
  }
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  const byRepo = new Map()
  let currentRepo = null

  for (const line of raw.split(/\r?\n/)) {
    const headerMatch = line.match(/^([^:\s][^:]*):\s+.+@\s+[0-9a-f]+,\s+(?:clean|dirty)/i)
    if (headerMatch) {
      currentRepo = headerMatch[1].trim()
      if (!byRepo.has(currentRepo)) byRepo.set(currentRepo, new Set())
      continue
    }
    if (currentRepo && line.startsWith('  ')) {
      const parsed = parsePorcelainLine(line.slice(2))
      if (parsed) byRepo.get(currentRepo).add(parsed.path)
    }
  }
  return { file, byRepo }
}

function extractBranchMeta(branch) {
  const typeMatch = branch.match(/^(feat|fix|refactor|perf|chore|docs)\//i)
  const type = typeMatch ? typeMatch[1].toLowerCase() : 'feat'
  const issueMatch = branch.match(/([A-Z][A-Z0-9]+-\d+)/)
  const issueKey = issueMatch ? issueMatch[1] : ''
  return { type, issueKey }
}

function checkWarnings(entries) {
  const warnings = []
  for (const e of entries) {
    const p = e.path
    if (/(?:Round\d*|Fix\d*|Temp\d*|Tmp\d*|Copy\d*|Patch\d*)(?:Test|Tests|Spec|IT)\.[A-Za-z0-9]+$/i.test(p)) {
      warnings.push(`[单测] 疑似按修复轮次拆分的碎片化测试文件：${p}`)
    }
    if (/(?:^|\/)(?:tmp_|temp_|debug_|scratch)|(?:\.(?:log|tmp|bak|orig))$/i.test(p)) {
      warnings.push(`[清理] 疑似一次性临时/日志文件：${p}`)
    }
    if (/(?:^|\/)\.env(?:\.local|\.production|\.prod)?$/i.test(p)) {
      warnings.push(`[安全] 涉及环境变量文件，提交前确认不含敏感凭据：${p}`)
    }
  }
  return warnings
}

function quoteArg(p) {
  return /[\s"'`$()]/.test(p) ? `"${p.replace(/"/g, '\\"')}"` : p
}

function formatWhitelistAdd(repo, paths) {
  if (paths.length === 0) return '  (无待暂存文件)'
  const prefix = repo.isRoot ? 'git add --' : `git -C ${quoteArg(repo.label)} add --`
  const chunkSize = 8
  const lines = []
  for (let i = 0; i < paths.length; i += chunkSize) {
    const chunk = paths.slice(i, i + chunkSize).map(quoteArg).join(' ')
    lines.push(`  ${prefix} ${chunk}`)
  }
  return lines.join('\n')
}

function main() {
  const { requested, baselinePath, scopeOverride, summaryOverride } = parseArgs(process.argv)
  const discovered = discoverRepos(ROOT)
  let targets = discovered
  if (requested.length > 0) {
    const reqSet = new Set(requested)
    targets = discovered.filter(r => reqSet.has(r.label) || (r.isRoot && reqSet.has('.')))
  }

  if (targets.length === 0) {
    process.stdout.write('No Git repositories detected.\n')
    return
  }

  const baseline = loadBaseline(baselinePath)
  const out = []
  if (baseline) {
    if (baseline.missing) {
      out.push(`[警告] 指定的基线文件不存在：${baseline.missing}（将按无基线模式列出全部当前改动）`)
    } else {
      out.push(`[基线已加载] ${baseline.file}`)
    }
  } else {
    out.push('[提示] 未传入 --baseline，以下列出全部当前改动；如存在任务前 dirty，请核对排除。')
  }

  let dirtyRepoCount = 0
  let totalWarnings = 0

  for (const repo of targets) {
    const branch = runGit(repo.dir, ['branch', '--show-current']) || 'DETACHED'
    const head = runGit(repo.dir, ['rev-parse', '--short=12', 'HEAD'])
    const statusRaw = runGit(repo.dir, ['status', '--porcelain=v1', '-uall'])
    const entries = statusRaw
      ? statusRaw.split(/\r?\n/).map(parsePorcelainLine).filter(Boolean)
      : []

    if (entries.length === 0) {
      if (requested.length > 0 || targets.length === 1) {
        out.push(`\n=== ${repo.label}: ${branch} @ ${head}, clean ===`)
      }
      continue
    }

    dirtyRepoCount++
    const baselineSet = baseline && !baseline.missing ? (baseline.byRepo.get(repo.label) || new Set()) : null
    const freshEntries = baselineSet ? entries.filter(e => !baselineSet.has(e.path)) : entries
    const overlapEntries = baselineSet ? entries.filter(e => baselineSet.has(e.path)) : []
    const warnings = checkWarnings(freshEntries)
    totalWarnings += warnings.length

    const { type, issueKey } = extractBranchMeta(branch)
    const scope = scopeOverride || repo.label
    const issuePart = issueKey ? `[${issueKey}] ` : ''
    const summaryPart = summaryOverride || '<业务变更摘要>'
    const commitPrefix = repo.isRoot ? 'git commit' : `git -C ${quoteArg(repo.label)} commit`

    out.push(`\n=== ${repo.label}: ${branch} @ ${head} (共 ${entries.length} 项改动) ===`)

    if (baselineSet) {
      out.push(`- 本次新增/修改白名单 (${freshEntries.length}):`)
      for (const e of freshEntries) out.push(`  ${e.status} ${e.path}`)
      if (overlapEntries.length > 0) {
        out.push(`- 与任务前基线重叠/预存 dirty (${overlapEntries.length}，默认排除，勿盲目混入):`)
        for (const e of overlapEntries) out.push(`  ${e.status} ${e.path}`)
      }
    } else {
      out.push(`- 当前工作区改动 (${entries.length}):`)
      for (const e of entries) out.push(`  ${e.status} ${e.path}`)
    }

    if (warnings.length > 0) {
      out.push(`- 交付核对告警 (${warnings.length}):`)
      for (const w of warnings) out.push(`  ! ${w}`)
    } else {
      out.push('- 交付核对告警: 无')
    }

    out.push('- 建议白名单暂存与提交命令草稿（须用户明确授权后执行）:')
    out.push(formatWhitelistAdd(repo, freshEntries.map(e => e.path)))
    out.push(`  ${commitPrefix} -m "${type}(${scope}): ${issuePart}${summaryPart}"`)
  }

  if (dirtyRepoCount === 0) {
    out.push('\n所有扫描仓库均干净（无待提交改动）。')
  } else {
    out.push(`\n[汇总] 检测到 ${dirtyRepoCount} 个仓库存在未提交改动，核对告警 ${totalWarnings} 项。`)
  }

  process.stdout.write(out.join('\n') + '\n')
}

module.exports = {
  discoverRepos,
  parsePorcelainLine,
  extractBranchMeta,
  checkWarnings,
  loadBaseline
}

if (require.main === module) {
  main()
}
