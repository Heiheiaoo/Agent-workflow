#!/usr/bin/env node
'use strict'

const path = require('path')

/**
 * Universal PreToolUse Command & File Guard
 * Supports Antigravity (run_command / write_file / edit_file / call_mcp_tool / mcp_*)
 * and Codex/Claude-style PreToolUse payloads (exec_command / Bash / apply_patch / mcp__*).
 *
 * Built-in universal hard gates:
 * 1. Deny git add . / -A / -u / :/ and git commit -a / --all (whitelist staging only)
 * 2. Deny implicit branch creation without explicit base ref
 *    (checkout -b / switch -c / worktree add -b / git branch <name>)
 * 3. Force user confirmation (force_ask) on git commit / merge / push
 * 4. Force user confirmation on commands that may discard pre-existing dirty changes
 *    (checkout -- <path> / restore / reset --hard / clean / stash / switch --discard-changes /
 *    branch -D / worktree remove --force)
 * 5. Force user confirmation on non-read-only CLI / MCP database operations and import_data
 *
 * Project-specific rules can be added cleanly in the two extension functions below
 * during `workflow-bootstrap` (e.g., package manager locks, deprecated dirs, language redlines).
 */

// ============================================================================
// PROJECT-SPECIFIC EXTENSIONS (populated by workflow-bootstrap as needed)
// ============================================================================

/**
 * Optional project-specific shell command checks.
 * Return { decision: 'deny' | 'force_ask', reason: string } or null.
 * Example: lock a repo to pnpm/yarn, or deny bare lint without file paths.
 */
function evaluateProjectCommand(_exe, _tokens, _currentDir, _rawSegment) {
  return null
}

/**
 * Optional project-specific shell file-write / redirection bypass checks.
 * Called for each command segment when write signals (>, >>, Set-Content, Out-File, writeFileSync, etc.) appear.
 * Return { decision: 'deny' | 'force_ask', reason: string } or null.
 */
function evaluateProjectShellWrite(_rawSegment, _currentDir) {
  return null
}

/**
 * Optional project-specific file write/edit checks.
 * `normPath` is forward-slash normalized; `hunks` is Array<{ preBody, postBody, addedBody }>.
 * Return { decision: 'deny' | 'force_ask', reason: string } or null.
 * Example: protect deprecated directories, block .sql inside code repos, or enforce language redlines.
 */
function evaluateProjectFileWrite(_normPath, _fileOp) {
  return null
}

// ============================================================================
// CORE UNIVERSAL GUARD ENGINE
// ============================================================================

function normalizeSlashes(p) {
  return String(p || '').trim().replace(/\\/g, '/')
}

function isAbsolutePath(norm) {
  return norm.startsWith('/') || /^[A-Za-z]:\//.test(norm) || norm.startsWith('//')
}

function resolveBaseDir(payload, args) {
  const argObj = args && typeof args === 'object' ? args : {}
  const raw =
    argObj.workdir ??
    argObj.workDir ??
    argObj.cwd ??
    argObj.Cwd ??
    argObj.working_directory ??
    argObj.workingDirectory ??
    argObj.projectPath ??
    payload?.cwd ??
    payload?.workingDirectory ??
    payload?.working_directory ??
    ''
  return String(raw || '').trim()
}

function resolveTargetPath(rawPath, baseDir) {
  const norm = normalizeSlashes(rawPath)
  if (!norm) return ''
  if (isAbsolutePath(norm) || !baseDir) return norm
  const baseNorm = normalizeSlashes(baseDir).replace(/\/+$/, '')
  if (!baseNorm) return norm
  const cleanRel = norm.replace(/^\.\//, '')
  return path.posix.normalize(`${baseNorm}/${cleanRel}`)
}

function stripExeSuffix(name) {
  return String(name || '').toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/i, '')
}

function splitSegments(cmdLine) {
  const segments = []
  let cur = ''
  let quote = null
  for (let i = 0; i < cmdLine.length; i++) {
    const ch = cmdLine[i]
    const prev = i > 0 ? cmdLine[i - 1] : ''
    const next = i + 1 < cmdLine.length ? cmdLine[i + 1] : ''

    if (quote) {
      cur += ch
      if (quote === '"' && (ch === '`' || ch === '\\') && next) {
        cur += next
        i++
        continue
      }
      if (ch === quote) quote = null
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
      cur += ch
      continue
    }

    if (ch === ';' || ch === '\n' || ch === '\r') {
      if (cur.trim()) segments.push(cur.trim())
      cur = ''
      continue
    }

    if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
      if (cur.trim()) segments.push(cur.trim())
      cur = ''
      i++
      continue
    }

    if (ch === '|') {
      if (cur.trim()) segments.push(cur.trim())
      cur = ''
      continue
    }

    if ((ch === '{' && prev !== '$' && prev !== '@') || ch === '}') {
      if (cur.trim()) segments.push(cur.trim())
      cur = ''
      continue
    }

    cur += ch
  }
  if (cur.trim()) segments.push(cur.trim())
  return segments
}

function tokenize(segment) {
  const tokens = []
  let cur = ''
  let quote = null
  let hadQuote = false

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]
    const next = i + 1 < segment.length ? segment[i + 1] : ''

    if (quote) {
      if (quote === '"' && (ch === '`' || ch === '\\') && next) {
        cur += next
        i++
        continue
      }
      if (ch === quote) {
        quote = null
      } else {
        cur += ch
      }
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
      hadQuote = true
      continue
    }

    if (/\s/.test(ch)) {
      if (cur.length > 0 || hadQuote) {
        tokens.push(cur)
        cur = ''
        hadQuote = false
      }
      continue
    }

    cur += ch
  }
  if (cur.length > 0 || hadQuote) tokens.push(cur)
  return tokens
}

const DIRTY_GUARD_PREFIX = '既有修改保护（AGENTS.md 安全底线 2）'

function dirtyAsk(detail) {
  return {
    decision: 'force_ask',
    reason: `${DIRTY_GUARD_PREFIX}：${detail} 可能丢弃或隐藏任务前已存在的 dirty 改动，须经用户在当前消息中明确授权。`
  }
}

function isWholeRepoPathspec(arg) {
  return (
    arg === '.' ||
    arg === './' ||
    arg === '.\\' ||
    arg === '*' ||
    arg === '..' ||
    /^:\/[.*]?$/.test(arg) ||
    /^:\(top\)[.*]?$/i.test(arg)
  )
}

function hasShortFlag(args, letter) {
  return args.some(a => /^-[a-zA-Z]+$/.test(a) && a.slice(1).includes(letter))
}

function checkDiscardChanges(subcmd, rest) {
  if (subcmd === 'restore') {
    const staged = rest.includes('--staged') || hasShortFlag(rest, 'S')
    const worktree = rest.includes('--worktree') || hasShortFlag(rest, 'W')
    if (staged && !worktree) return null
    return dirtyAsk('git restore')
  }

  if (subcmd === 'reset') {
    if (rest.includes('--hard') || rest.includes('--merge')) return dirtyAsk('git reset --hard/--merge')
    return null
  }

  if (subcmd === 'clean') {
    if (rest.includes('-n') || rest.includes('--dry-run') || hasShortFlag(rest, 'n')) return null
    return dirtyAsk('git clean')
  }

  if (subcmd === 'stash') {
    const stashActions = new Set(['list', 'show', 'push', 'save', 'pop', 'apply', 'drop', 'clear', 'branch', 'create', 'store'])
    const action = rest.find(a => stashActions.has(a))
    if (action === 'list' || action === 'show') return null
    return dirtyAsk(`git stash${action ? ' ' + action : ''}`)
  }

  if (subcmd === 'switch') {
    if (rest.includes('--discard-changes') || rest.includes('-f') || rest.includes('--force')) {
      return dirtyAsk('git switch --discard-changes/--force')
    }
    return null
  }

  return null
}

function checkCheckoutDiscard(rest, hasCreate, positionals) {
  if (rest.includes('-f') || rest.includes('--force') || rest.includes('-p') || rest.includes('--patch')) {
    return dirtyAsk('git checkout --force/--patch')
  }
  const dashIdx = rest.indexOf('--')
  if (dashIdx !== -1 && dashIdx < rest.length - 1) return dirtyAsk('git checkout -- <path>')
  if (hasCreate) return null
  if (positionals.length >= 2) return dirtyAsk('git checkout <ref> <path>')
  if (positionals.length === 1 && (isWholeRepoPathspec(positionals[0]) || /\.[A-Za-z0-9]{1,8}$/.test(positionals[0]))) {
    return dirtyAsk(`git checkout ${positionals[0]}`)
  }
  return null
}

function checkBranchForceDelete(rest) {
  const forceDelete = hasShortFlag(rest, 'D')
  const del = rest.includes('--delete') || hasShortFlag(rest, 'd')
  const force = rest.includes('--force') || hasShortFlag(rest, 'f')
  if (!forceDelete && !(del && force)) return null
  return {
    decision: 'force_ask',
    reason: `${DIRTY_GUARD_PREFIX}：git branch -D / --delete --force 会强制删除未合并分支，可能丢失尚未合入的提交，须经用户在当前消息中明确授权。`
  }
}

function checkBranchCreate(rest) {
  const createModifiers = new Set(['-f', '--force', '-t', '--track', '--no-track', '-q', '--quiet', '--create-reflog', '--recurse-submodules'])
  const positionals = []
  for (const arg of rest) {
    if (arg === '--') continue
    if (arg.startsWith('-')) {
      if (createModifiers.has(arg) || /^--track=/.test(arg)) continue
      return null
    }
    positionals.push(arg)
  }
  if (positionals.length === 0) return null
  if (positionals.length === 1) {
    return {
      decision: 'deny',
      reason: '分支红线（AGENTS.md 协作约定）：git branch <name> 会隐式从当前分支创建；创建前须先 git fetch origin 并显式指定基准分支（如 git branch <name> origin/main）。'
    }
  }
  return null
}

function checkGit(tokens) {
  const optsWithVal = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env'])
  let idx = 1
  while (idx < tokens.length) {
    const t = tokens[idx]
    if (optsWithVal.has(t)) {
      idx += 2
      continue
    }
    if (t.startsWith('-')) {
      idx++
      continue
    }
    break
  }
  if (idx >= tokens.length) return null

  const subcmd = tokens[idx].toLowerCase()
  const rest = tokens.slice(idx + 1)

  if (rest.includes('-h') || rest.includes('--help')) return null

  if (subcmd === 'add' || subcmd === 'stage') {
    if (rest.includes('-n') || rest.includes('--dry-run')) return null
    for (const arg of rest) {
      if (arg === '--') continue
      if (arg === '--all' || arg === '--update' || isWholeRepoPathspec(arg)) {
        return {
          decision: 'deny',
          reason: '白名单暂存红线（AGENTS.md 安全底线 4）：严禁执行 git add . / -A / -u / :/ 全量暂存，请使用文件白名单精准暂存本次改动。'
        }
      }
      if (/^-[a-zA-Z]*[Au][a-zA-Z]*$/.test(arg)) {
        return {
          decision: 'deny',
          reason: '白名单暂存红线（AGENTS.md 安全底线 4）：严禁执行 git add -A / -u 全量暂存，请使用文件白名单精准暂存本次改动。'
        }
      }
    }
    return null
  }

  if (subcmd === 'commit') {
    if (rest.includes('--dry-run')) return null
    const valFlags = new Set(['-m', '-F', '-c', '-C', '-t', '-u', '--message', '--file', '--reuse-message', '--reedit-message', '--author', '--date', '--cleanup', '--pathspec-from-file'])
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]
      if (arg === '--') break
      if (valFlags.has(arg)) {
        i++
        continue
      }
      if (arg === '--all') {
        return {
          decision: 'deny',
          reason: '白名单暂存红线（AGENTS.md 安全底线 4）：严禁执行 git commit --all 自动全量暂存提交，请先用文件白名单 git add。'
        }
      }
      if (arg.startsWith('-') && !arg.startsWith('--')) {
        const letters = arg.slice(1)
        for (const ch of letters) {
          if (ch === 'a') {
            return {
              decision: 'deny',
              reason: '白名单暂存红线（AGENTS.md 安全底线 4）：严禁执行 git commit -a 自动全量暂存提交，请先用文件白名单 git add。'
            }
          }
          if ('mFcCtu'.includes(ch)) break
        }
      }
    }
    return {
      decision: 'force_ask',
      reason: 'Git 写操作门禁（AGENTS.md 安全底线 1）：执行 git commit 须经用户在当前消息中明确授权。'
    }
  }

  if (subcmd === 'restore' || subcmd === 'reset' || subcmd === 'clean' || subcmd === 'stash') {
    return checkDiscardChanges(subcmd, rest)
  }

  if (subcmd === 'branch') {
    return checkBranchForceDelete(rest) || checkBranchCreate(rest)
  }

  if (subcmd === 'merge' || subcmd === 'push') {
    if (rest.includes('-n') || rest.includes('--dry-run')) return null
    return {
      decision: 'force_ask',
      reason: `Git 写操作门禁（AGENTS.md 安全底线 1）：执行 git ${subcmd} 须经用户在当前消息中明确授权。`
    }
  }

  if (subcmd === 'checkout' || subcmd === 'switch') {
    const createFlags = subcmd === 'checkout' ? new Set(['-b', '-B']) : new Set(['-c', '-C', '--create', '--force-create'])
    let hasCreate = false
    const positionals = []
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]
      if (arg === '--') break
      if (createFlags.has(arg)) {
        hasCreate = true
        i++
        continue
      }
      if (arg === '--orphan' || arg === '--conflict' || arg === '-m') {
        if (arg !== '-m') i++
        continue
      }
      if (arg.startsWith('-')) continue
      positionals.push(arg)
    }
    if (hasCreate && positionals.length === 0) {
      return {
        decision: 'deny',
        reason: '分支红线（AGENTS.md 协作约定）：严禁隐式从当前分支切出新分支；创建前须先 git fetch origin 并显式指定基准分支（如 git checkout -b <branch> origin/main）。'
      }
    }
    if (subcmd === 'checkout') return checkCheckoutDiscard(rest, hasCreate, positionals)
    return checkDiscardChanges('switch', rest)
  }

  if (subcmd === 'worktree' && rest[0] === 'remove') {
    const removeArgs = rest.slice(1)
    if (removeArgs.includes('--force') || hasShortFlag(removeArgs, 'f')) return dirtyAsk('git worktree remove --force')
    return null
  }

  if (subcmd === 'worktree' && rest[0] === 'add') {
    let hasCreate = false
    const positionals = []
    for (let i = 1; i < rest.length; i++) {
      const arg = rest[i]
      if (arg === '-b' || arg === '-B') {
        hasCreate = true
        i++
        continue
      }
      if (arg.startsWith('-')) continue
      positionals.push(arg)
    }
    if (hasCreate && positionals.length < 2) {
      return {
        decision: 'deny',
        reason: '分支红线（AGENTS.md 协作约定）：git worktree add 新建分支必须显式指定基准分支（如 origin/main）。'
      }
    }
    return null
  }

  return null
}

function stripSqlCommentsAndLiterals(sql) {
  let out = ''
  let i = 0
  const len = sql.length
  while (i < len) {
    const ch = sql[i]
    const next = i + 1 < len ? sql[i + 1] : ''
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch
      out += ' '
      i++
      while (i < len) {
        if (sql[i] === '\\') {
          i += 2
          continue
        }
        if (sql[i] === q) {
          if (i + 1 < len && sql[i + 1] === q) {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      continue
    }
    if (ch === '-' && next === '-') {
      i += 2
      while (i < len && sql[i] !== '\n' && sql[i] !== '\r') i++
      continue
    }
    if (ch === '#') {
      i++
      while (i < len && sql[i] !== '\n' && sql[i] !== '\r') i++
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i + 1 < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }
    out += ch
    i++
  }
  return out
}

function checkSqlQueryText(sqlText, sourceLabel) {
  const raw = String(sqlText || '').trim()
  if (!raw) {
    return {
      decision: 'force_ask',
      reason: `数据库安全门禁（AGENTS.md 安全底线 6）：${sourceLabel} 的 SQL 内容为空或无法解析，须经用户审核确认。`
    }
  }
  const cleaned = stripSqlCommentsAndLiterals(raw)
  const stmts = cleaned
    .split(';')
    .map(s => s.trim().replace(/^\(+/, '').trim())
    .filter(Boolean)

  if (stmts.length === 0) {
    return {
      decision: 'force_ask',
      reason: `数据库安全门禁（AGENTS.md 安全底线 6）：${sourceLabel} 未检测到有效只读查询语句，须经用户审核确认。`
    }
  }

  const writeKeywordRe = /\b(insert|update|delete|replace|merge|upsert|alter|drop|truncate|create|rename|grant|revoke|call|exec|execute|prepare|deallocate|load|handler|do|set|reset|flush|kill|shutdown|lock|unlock|begin|commit|rollback|savepoint)\b/i
  const dangerousClauseRe = /\b(into\s+(outfile|dumpfile|var)|for\s+update|lock\s+in\s+share\s+mode|start\s+transaction)\b/i
  const readOnlyStartRe = /^(select|show|desc|describe|explain|with)\b/i

  for (const stmt of stmts) {
    const stmtForWriteCheck = stmt
      .replace(/^show\s+create\s+(table|view|database|schema|function|procedure|trigger|event)\b/i, 'show')
      .replace(/\.\s*[a-zA-Z_][a-zA-Z0-9_]*\b(?!\s*\()/g, '.col')
      .replace(/\b(replace|truncate)\s*\(/gi, 'scalar_fn(')
    if (!readOnlyStartRe.test(stmt) || writeKeywordRe.test(stmtForWriteCheck) || dangerousClauseRe.test(stmt)) {
      const preview = raw.replace(/\s+/g, ' ').slice(0, 120)
      return {
        decision: 'force_ask',
        reason: `数据库安全门禁（AGENTS.md 安全底线 6）：除纯只读查询（SELECT/SHOW/DESC/EXPLAIN）外，任何数据库修改或结构变更必须经您审核确认（来源：${sourceLabel}，SQL 摘要：${preview}）。`
      }
    }
    if (/^with\b/i.test(stmt) && !/\bselect\b/i.test(stmt)) {
      return {
        decision: 'force_ask',
        reason: `数据库安全门禁（AGENTS.md 安全底线 6）：检测到非只读 CTE 语句（来源：${sourceLabel}），必须经您审核确认。`
      }
    }
  }
  return null
}

function checkCliDatabase(exe, tokens, rawSegment) {
  if (exe === 'mysqladmin') {
    return {
      decision: 'force_ask',
      reason: '数据库安全门禁（AGENTS.md 安全底线 6）：执行 mysqladmin 管理命令须经您审核确认。'
    }
  }
  if (/(^|[^<])<(?!=)/.test(rawSegment)) {
    return {
      decision: 'force_ask',
      reason: `数据库安全门禁（AGENTS.md 安全底线 6）：检测到通过 ${exe} 重定向导入执行 SQL 脚本，必须经您审核确认。`
    }
  }
  const rest = tokens.slice(1)
  let sqlArg = null
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i]
    if ((t === '-e' || t === '--execute' || t === '-c' || t === '-Q' || t === '--query') && rest[i + 1]) {
      sqlArg = rest[i + 1]
      break
    }
    if (/^--(execute|query)=/i.test(t)) {
      sqlArg = t.slice(t.indexOf('=') + 1)
      break
    }
    if (/^-[ecQ].+/.test(t)) {
      sqlArg = t.slice(2)
      break
    }
  }
  if (!sqlArg) {
    return {
      decision: 'force_ask',
      reason: `数据库安全门禁（AGENTS.md 安全底线 6）：检测到调用 ${exe} 数据库客户端且未识别到显式只读查询参数，须经您审核确认。`
    }
  }
  return checkSqlQueryText(sqlArg, `${exe} 命令行`)
}

function evaluateCommandString(cmdLine, initialDir, depth) {
  if (depth > 3 || !cmdLine) return null
  const segments = splitSegments(cmdLine)
  let currentDir = normalizeSlashes(initialDir || '')
  const dirStack = []
  let pendingDecision = null

  const recordDecision = res => {
    if (!res) return false
    if (res.decision === 'deny') {
      pendingDecision = res
      return true
    }
    if (res.decision === 'force_ask' && !pendingDecision) {
      pendingDecision = res
    }
    return false
  }

  for (const seg of segments) {
    const hasShellWriteSignal =
      /(?:^|[\s;|&])(?:Set-Content|Add-Content|Out-File|sc|ac)\b/i.test(seg) ||
      /\b(?:WriteAllText|WriteAllLines|writeFileSync|appendFileSync|createWriteStream)\s*\(/i.test(seg) ||
      /(?:^|[^0-9&])>>?\s*['"]?[^\s'"|;&>]+/.test(seg)
    if (hasShellWriteSignal) {
      if (recordDecision(evaluateProjectShellWrite(seg, currentDir))) return pendingDecision
    }

    let tokens = tokenize(seg)
    while (tokens.length > 0 && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0]) || tokens[0] === '&')) {
      tokens.shift()
    }
    if (tokens.length === 0) continue

    const exe = stripExeSuffix(tokens[0])

    if (exe === 'cd' || exe === 'chdir' || exe === 'sl' || exe === 'set-location' || exe === 'pushd' || exe === 'push-location') {
      if (exe === 'pushd' || exe === 'push-location') dirStack.push(currentDir)
      let target = null
      for (let i = 1; i < tokens.length; i++) {
        const t = tokens[i]
        if (t === '/d' || t === '/D') continue
        if ((t.toLowerCase() === '-path' || t.toLowerCase() === '-literalpath') && tokens[i + 1]) {
          target = tokens[i + 1]
          break
        }
        if (t.startsWith('-')) continue
        target = t
        break
      }
      if (target) currentDir = resolveTargetPath(target, currentDir)
      continue
    }

    if (exe === 'popd' || exe === 'pop-location') {
      currentDir = dirStack.length > 0 ? dirStack.pop() : normalizeSlashes(initialDir || '')
      continue
    }

    if (exe === 'cmd') {
      const cIdx = tokens.findIndex((t, idx) => idx > 0 && /^\/[cC]$/.test(t))
      if (cIdx !== -1 && cIdx + 1 < tokens.length) {
        const inner = tokens.slice(cIdx + 1).join(' ')
        if (recordDecision(evaluateCommandString(inner, currentDir, depth + 1))) return pendingDecision
      }
      continue
    }

    if (exe === 'powershell' || exe === 'pwsh') {
      const cIdx = tokens.findIndex((t, idx) => idx > 0 && /^-(c|command)$/i.test(t))
      if (cIdx !== -1 && cIdx + 1 < tokens.length) {
        const inner = tokens.slice(cIdx + 1).join(' ')
        if (recordDecision(evaluateCommandString(inner, currentDir, depth + 1))) return pendingDecision
      }
      continue
    }

    if (exe === 'bash' || exe === 'sh' || exe === 'zsh') {
      const cIdx = tokens.findIndex((t, idx) => idx > 0 && /^-([a-zA-Z]*c)$/.test(t))
      if (cIdx !== -1 && cIdx + 1 < tokens.length) {
        const inner = tokens.slice(cIdx + 1).join(' ')
        if (recordDecision(evaluateCommandString(inner, currentDir, depth + 1))) return pendingDecision
      }
      continue
    }

    if (exe === 'git') {
      if (recordDecision(checkGit(tokens))) return pendingDecision
      continue
    }

    if (exe === 'mysql' || exe === 'psql' || exe === 'sqlcmd' || exe === 'sqlite3' || exe === 'mysqladmin') {
      if (recordDecision(checkCliDatabase(exe, tokens, seg))) return pendingDecision
    }

    if (recordDecision(evaluateProjectCommand(exe, tokens, currentDir, seg))) return pendingDecision
  }

  return pendingDecision
}

function evaluateMcpTool(toolName, args, payload) {
  let serverName = ''
  let mcpTool = ''
  let mcpArgs = args || {}

  if (toolName === 'call_mcp_tool') {
    serverName = String(args.ServerName ?? args.serverName ?? '').toLowerCase()
    mcpTool = String(args.ToolName ?? args.toolName ?? '').toLowerCase()
    mcpArgs = args.Arguments ?? args.arguments ?? {}
    if (typeof mcpArgs === 'string') {
      try {
        mcpArgs = JSON.parse(mcpArgs)
      } catch {
        mcpArgs = {}
      }
    }
  } else if (toolName.startsWith('mcp__')) {
    const parts = toolName.slice(5).split('__')
    serverName = parts[0] || ''
    mcpTool = parts.slice(1).join('__')
  } else if (toolName.startsWith('mcp_')) {
    const parts = toolName.split('_')
    serverName = parts[1] || ''
    mcpTool = parts.slice(2).join('_')
  }

  const baseDir = resolveBaseDir(payload, mcpArgs) || resolveBaseDir(payload, args)

  if (mcpTool === 'execute_terminal_command') {
    const termCmd = String(mcpArgs?.command ?? mcpArgs?.cmd ?? '').trim()
    if (termCmd) return evaluateCommandString(termCmd, baseDir, 0)
  }

  if (mcpTool === 'create_new_file') {
    const filePath = mcpArgs?.pathInProject ?? mcpArgs?.path ?? mcpArgs?.Path ?? ''
    const content = mcpArgs?.text ?? mcpArgs?.content ?? mcpArgs?.Content ?? ''
    return evaluateFileWrite('write_file', { Path: filePath, Content: content }, baseDir)
  }

  if (mcpTool === 'apply_patch') {
    return evaluateApplyPatch(mcpArgs, baseDir)
  }

  if (mcpTool === 'create_database_connection' || mcpTool === 'edit_database_connection') {
    return {
      decision: 'force_ask',
      reason: `数据库安全门禁（AGENTS.md 安全底线 6）：通过 MCP (${serverName || 'db'}) 新建或修改数据库连接配置须经您审核确认。`
    }
  }

  if (mcpTool === 'import_data') {
    const targetTable = mcpArgs?.target?.tableName
    const targetSuffix = targetTable ? `（目标表：${targetTable}）` : ''
    return {
      decision: 'force_ask',
      reason: `数据库安全门禁（AGENTS.md 安全底线 6）：通过 MCP (${serverName || 'db'}:import_data) 向数据库写入/导入数据${targetSuffix}必须经您审核确认。`
    }
  }

  const isExplicitSqlExecTool =
    mcpTool === 'execute_sql_query' ||
    mcpTool === 'execute_cross_db_query' ||
    /^(?:execute|run)_?.*sql/i.test(mcpTool) ||
    /sql_?exec/i.test(mcpTool)

  if (isExplicitSqlExecTool || /sql|query/i.test(mcpTool)) {
    const queryText = mcpArgs?.queryText ?? mcpArgs?.sql ?? mcpArgs?.query ?? mcpArgs?.statement
    if (isExplicitSqlExecTool || queryText !== undefined) {
      return checkSqlQueryText(queryText, `MCP ${serverName ? serverName + ':' : ''}${mcpTool}`)
    }
  }

  return null
}

function computeAddedBody(preBody, postBody) {
  const pre = String(preBody || '')
  const post = String(postBody || '')
  if (!pre) return post
  const preCounts = new Map()
  for (const line of pre.split(/\r?\n/)) {
    const key = line.trim()
    if (!key) continue
    preCounts.set(key, (preCounts.get(key) || 0) + 1)
  }
  const added = []
  for (const line of post.split(/\r?\n/)) {
    const key = line.trim()
    if (!key) continue
    const left = preCounts.get(key) || 0
    if (left > 0) {
      preCounts.set(key, left - 1)
    } else {
      added.push(line)
    }
  }
  return added.join('\n')
}

function evaluateFilePathAndHunks(rawPath, fileOp, baseDir) {
  const norm = resolveTargetPath(rawPath, baseDir)
  if (!norm) return null
  if (/(^|\/)(\.gemini|scratch|\.baselines)\//i.test(norm)) return null
  return evaluateProjectFileWrite(norm, fileOp)
}

function evaluateFileWrite(toolName, args, baseDir) {
  const rawPath = String(args?.Path ?? args?.path ?? args?.TargetFile ?? args?.file_path ?? args?.pathInProject ?? '').trim()
  if (!rawPath) return null
  const isCreate = toolName === 'write_file' || toolName === 'write' || toolName === 'create_new_file'
  const editsArr = Array.isArray(args?.Edits) ? args.Edits : Array.isArray(args?.edits) ? args.edits : null

  let hunks
  if (!isCreate && editsArr && editsArr.length > 0) {
    hunks = editsArr.map(item => {
      const preBody = String(item?.Target ?? item?.target ?? item?.old_string ?? item?.oldText ?? '')
      const postBody = String(item?.Replacement ?? item?.replacement ?? item?.new_string ?? item?.newText ?? '')
      return {
        preBody,
        postBody,
        addedBody: computeAddedBody(preBody, postBody)
      }
    })
  } else {
    const preBody = isCreate ? '' : String(args?.Target ?? args?.target ?? args?.old_string ?? args?.oldText ?? '')
    const postBody = String(
      args?.Content ?? args?.Replacement ?? args?.replacement ?? args?.new_string ?? args?.newText ?? args?.content ?? args?.text ?? ''
    )
    hunks = [
      {
        preBody,
        postBody,
        addedBody: isCreate ? postBody : computeAddedBody(preBody, postBody)
      }
    ]
  }

  return evaluateFilePathAndHunks(rawPath, { isCreate, isDelete: false, hunks }, baseDir)
}

function finalizeHunk(hunk) {
  return {
    preBody: hunk.preLines.join('\n'),
    postBody: hunk.postLines.join('\n'),
    addedBody: hunk.addedLines.join('\n')
  }
}

function parseCodexPatch(patchText) {
  const lines = patchText.split(/\r?\n/)
  const ops = []
  let current = null
  let currentHunk = null

  const flushHunk = () => {
    if (current && currentHunk) {
      current.hunks.push(finalizeHunk(currentHunk))
      currentHunk = null
    }
  }

  const startOp = (filePath, isCreate, isDelete) => {
    flushHunk()
    current = { path: filePath.trim(), moveTo: '', isCreate, isDelete, hunks: [] }
    ops.push(current)
  }

  for (const line of lines) {
    if (line === '*** Begin Patch' || line === '*** End Patch' || line === '*** End of File') {
      flushHunk()
      continue
    }
    if (line.startsWith('*** Add File:')) {
      startOp(line.slice('*** Add File:'.length), true, false)
      currentHunk = { preLines: [], postLines: [], addedLines: [] }
      continue
    }
    if (line.startsWith('*** Update File:')) {
      startOp(line.slice('*** Update File:'.length), false, false)
      continue
    }
    if (line.startsWith('*** Delete File:')) {
      startOp(line.slice('*** Delete File:'.length), false, true)
      continue
    }
    if (line.startsWith('*** Move to:') && current) {
      current.moveTo = line.slice('*** Move to:'.length).trim()
      continue
    }
    if (!current) continue

    if (current.isCreate) {
      const contentLine = line.startsWith('+') ? line.slice(1) : line
      currentHunk.postLines.push(contentLine)
      currentHunk.addedLines.push(contentLine)
      continue
    }

    if (!current.isDelete) {
      if (line.startsWith('@@')) {
        flushHunk()
        currentHunk = { preLines: [], postLines: [], addedLines: [] }
        continue
      }
      if (!currentHunk) currentHunk = { preLines: [], postLines: [], addedLines: [] }
      if (line.startsWith('+')) {
        const text = line.slice(1)
        currentHunk.postLines.push(text)
        currentHunk.addedLines.push(text)
      } else if (line.startsWith('-')) {
        currentHunk.preLines.push(line.slice(1))
      } else if (line.startsWith(' ')) {
        const text = line.slice(1)
        currentHunk.preLines.push(text)
        currentHunk.postLines.push(text)
      }
    }
  }
  flushHunk()
  return ops
}

function stripDiffPrefix(p) {
  const clean = p.trim()
  if (clean === '/dev/null') return clean
  return clean.replace(/^[ab]\//, '')
}

function parseUnifiedDiff(patchText) {
  const lines = patchText.split(/\r?\n/)
  const ops = []
  let oldPath = ''
  let current = null
  let currentHunk = null

  const flushHunk = () => {
    if (current && currentHunk) {
      current.hunks.push(finalizeHunk(currentHunk))
      currentHunk = null
    }
  }

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      flushHunk()
      oldPath = ''
      current = null
      continue
    }
    if (line.startsWith('--- ')) {
      oldPath = stripDiffPrefix(line.slice(4))
      continue
    }
    if (line.startsWith('+++ ')) {
      flushHunk()
      const newPath = stripDiffPrefix(line.slice(4))
      const isCreate = oldPath === '/dev/null'
      const isDelete = newPath === '/dev/null'
      const targetPath = isDelete ? oldPath : newPath
      if (targetPath && targetPath !== '/dev/null') {
        current = { path: targetPath, moveTo: '', isCreate, isDelete, hunks: [] }
        ops.push(current)
      } else {
        current = null
      }
      continue
    }
    if (!current || current.isDelete) continue

    if (line.startsWith('@@')) {
      flushHunk()
      currentHunk = { preLines: [], postLines: [], addedLines: [] }
      continue
    }
    if (!currentHunk) continue

    if (line.startsWith('+')) {
      const text = line.slice(1)
      currentHunk.postLines.push(text)
      currentHunk.addedLines.push(text)
    } else if (line.startsWith('-')) {
      currentHunk.preLines.push(line.slice(1))
    } else if (line.startsWith(' ')) {
      const text = line.slice(1)
      currentHunk.preLines.push(text)
      currentHunk.postLines.push(text)
    }
  }
  flushHunk()
  return ops
}

function evaluateApplyPatch(args, baseDir) {
  const patchText =
    typeof args === 'string'
      ? args
      : String(args?.patch ?? args?.input ?? args?.diff ?? args?.raw ?? '')
  if (!patchText.trim()) return null

  const hasCodexHeaders = /^\*\*\* (Begin Patch|Add File:|Update File:|Delete File:)/m.test(patchText)
  const ops = hasCodexHeaders ? parseCodexPatch(patchText) : parseUnifiedDiff(patchText)
  if (ops.length === 0) return null

  let pendingDecision = null
  const record = res => {
    if (!res) return false
    if (res.decision === 'deny') {
      pendingDecision = res
      return true
    }
    if (res.decision === 'force_ask' && !pendingDecision) pendingDecision = res
    return false
  }

  for (const op of ops) {
    if (record(evaluateFilePathAndHunks(op.path, op, baseDir))) return pendingDecision
    if (op.moveTo) {
      if (record(evaluateFilePathAndHunks(op.moveTo, { ...op, isCreate: true, isDelete: false }, baseDir))) {
        return pendingDecision
      }
    }
  }

  return pendingDecision
}

const FILE_WRITE_TOOLS = new Set(['write_file', 'edit_file', 'write', 'edit', 'create_new_file'])
const SHELL_TOOLS = new Set(['run_command', 'exec_command', 'shell_command', 'shell', 'bash'])

function extractInvocation(payload) {
  if (payload && typeof payload === 'object' && payload.toolCall) {
    return {
      protocol: 'antigravity',
      toolName: String(payload.toolCall.name || '').toLowerCase(),
      args: payload.toolCall.args ?? {}
    }
  }
  if (
    payload &&
    typeof payload === 'object' &&
    (payload.tool_name || payload.toolName || payload.hook_event_name || payload.hookEventName)
  ) {
    let args = payload.tool_input ?? payload.toolInput ?? {}
    if (typeof args === 'string') {
      try {
        const parsed = JSON.parse(args)
        if (parsed && typeof parsed === 'object') args = parsed
      } catch {
        // Keep raw string for tools such as apply_patch that send raw text
      }
    }
    return {
      protocol: 'codex',
      toolName: String(payload.tool_name ?? payload.toolName ?? '').toLowerCase(),
      args
    }
  }
  return { protocol: 'antigravity', toolName: '', args: {} }
}

function formatOutput(protocol, result) {
  const out = result || { decision: 'allow' }
  if (protocol !== 'codex') return out

  const permissionDecision = out.decision === 'deny' ? 'deny' : out.decision === 'force_ask' || out.decision === 'ask' ? 'ask' : 'allow'
  const hookSpecificOutput = { hookEventName: 'PreToolUse', permissionDecision }
  if (permissionDecision !== 'allow' && out.reason) {
    hookSpecificOutput.permissionDecisionReason = out.reason
  }
  return { hookSpecificOutput }
}

function evaluate(payload) {
  const { protocol, toolName, args } = extractInvocation(payload)
  const baseDir = resolveBaseDir(payload, args)

  let res = null
  if (FILE_WRITE_TOOLS.has(toolName)) {
    res = evaluateFileWrite(toolName, args, baseDir)
  } else if (toolName === 'apply_patch') {
    res = evaluateApplyPatch(args, baseDir)
  } else if (toolName === 'call_mcp_tool' || toolName.startsWith('mcp_')) {
    res = evaluateMcpTool(toolName, args, payload)
  } else if (!toolName || SHELL_TOOLS.has(toolName)) {
    const cmdLine = String(args?.CommandLine ?? args?.commandLine ?? args?.command ?? args?.cmd ?? '').trim()
    if (cmdLine) {
      res = evaluateCommandString(cmdLine, baseDir, 0)
    }
  }

  return formatOutput(protocol, res)
}

if (require.main === module) {
  let raw = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', chunk => {
    raw += chunk
  })
  process.stdin.on('end', () => {
    try {
      const payload = raw.trim() ? JSON.parse(raw) : {}
      const out = evaluate(payload)
      process.stdout.write(JSON.stringify(out))
    } catch {
      process.stdout.write('{"decision":"allow"}')
    }
  })
} else {
  module.exports = { evaluate, computeAddedBody, checkSqlQueryText }
}
