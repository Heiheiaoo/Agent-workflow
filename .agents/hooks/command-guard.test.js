#!/usr/bin/env node
'use strict'

const { execFileSync } = require('child_process')
const assert = require('assert')
const path = require('path')

const GUARD = path.join(__dirname, 'command-guard.js')

function runGuard(payload) {
  const out = execFileSync(process.execPath, [GUARD], {
    input: JSON.stringify(payload),
    encoding: 'utf8'
  })
  return JSON.parse(out)
}

function agy(name, args) {
  return runGuard({ toolCall: { name, args } })
}

function codex(tool_name, tool_input) {
  return runGuard({ hook_event_name: 'PreToolUse', tool_name, tool_input })
}

const cases = [
  ['git add . denied', () => agy('run_command', { CommandLine: 'git add .' }).decision, 'deny'],
  ['git add -A denied', () => agy('run_command', { CommandLine: 'git add -A' }).decision, 'deny'],
  ['git add -u denied', () => agy('run_command', { CommandLine: 'git add -u' }).decision, 'deny'],
  ['git add whitelist allowed', () => agy('run_command', { CommandLine: 'git add README.md src/index.ts' }).decision, 'allow'],
  ['git commit -am denied', () => agy('run_command', { CommandLine: 'git commit -am "feat: test"' }).decision, 'deny'],
  ['git commit -m force_ask', () => agy('run_command', { CommandLine: 'git commit -m "feat: test"' }).decision, 'force_ask'],
  ['git push force_ask', () => agy('run_command', { CommandLine: 'git push origin main' }).decision, 'force_ask'],
  ['git merge force_ask', () => agy('run_command', { CommandLine: 'git merge feat/demo' }).decision, 'force_ask'],
  ['implicit git checkout -b denied', () => agy('run_command', { CommandLine: 'git checkout -b feat/demo' }).decision, 'deny'],
  ['explicit git checkout -b origin/main allowed', () => agy('run_command', { CommandLine: 'git checkout -b feat/demo origin/main' }).decision, 'allow'],
  ['implicit git branch denied', () => agy('run_command', { CommandLine: 'git branch feat/demo' }).decision, 'deny'],
  ['implicit git worktree add -b denied', () => agy('run_command', { CommandLine: 'git worktree add -b feat/demo ../wt' }).decision, 'deny'],
  ['git reset --hard force_ask', () => agy('run_command', { CommandLine: 'git reset --hard HEAD' }).decision, 'force_ask'],
  ['git restore --staged allowed', () => agy('run_command', { CommandLine: 'git restore --staged README.md' }).decision, 'allow'],
  ['git restore worktree force_ask', () => agy('run_command', { CommandLine: 'git restore README.md' }).decision, 'force_ask'],
  ['git clean -n dry-run allowed', () => agy('run_command', { CommandLine: 'git clean -fdn' }).decision, 'allow'],
  ['git clean -fd force_ask', () => agy('run_command', { CommandLine: 'git clean -fd' }).decision, 'force_ask'],
  ['git stash list allowed', () => agy('run_command', { CommandLine: 'git stash list' }).decision, 'allow'],
  ['git stash push force_ask', () => agy('run_command', { CommandLine: 'git stash push -m tmp' }).decision, 'force_ask'],
  ['git branch -D force_ask', () => agy('run_command', { CommandLine: 'git branch -D feat/old' }).decision, 'force_ask'],
  ['nested bash -c git add . denied', () => agy('run_command', { CommandLine: 'bash -c "git add ."' }).decision, 'deny'],
  ['nested powershell -c git push force_ask', () => agy('run_command', { CommandLine: 'powershell -Command "git push"' }).decision, 'force_ask'],
  ['CLI mysql SELECT allowed', () => agy('run_command', { CommandLine: 'mysql -u root -e "SELECT 1;"' }).decision, 'allow'],
  ['CLI mysql DELETE force_ask', () => agy('run_command', { CommandLine: 'mysql -u root -e "DELETE FROM users WHERE id = 1;"' }).decision, 'force_ask'],
  ['CLI psql redirect force_ask', () => agy('run_command', { CommandLine: 'psql -d app < migration.sql' }).decision, 'force_ask'],
  ['MCP execute_sql_query SELECT allowed', () => agy('call_mcp_tool', { ServerName: 'idea', ToolName: 'execute_sql_query', Arguments: { queryText: 'SELECT id FROM orders LIMIT 10' } }).decision, 'allow'],
  ['MCP execute_sql_query SELECT column named update_time allowed', () => agy('call_mcp_tool', { ServerName: 'idea', ToolName: 'execute_sql_query', Arguments: { queryText: 'SELECT a.update_time FROM orders a LIMIT 10' } }).decision, 'allow'],
  ['MCP execute_sql_query SELECT REPLACE scalar fn allowed', () => agy('call_mcp_tool', { ServerName: 'idea', ToolName: 'execute_sql_query', Arguments: { queryText: "SELECT REPLACE(name, 'update', 'delete') FROM orders" } }).decision, 'allow'],
  ['MCP execute_sql_query UPDATE force_ask', () => agy('call_mcp_tool', { ServerName: 'idea', ToolName: 'execute_sql_query', Arguments: { queryText: 'UPDATE orders SET status = 1 WHERE id = 1' } }).decision, 'force_ask'],
  ['MCP execute_cross_db_query missing queryText fail-closed', () => agy('call_mcp_tool', { ServerName: 'idea', ToolName: 'execute_cross_db_query', Arguments: {} }).decision, 'force_ask'],
  ['MCP import_data force_ask', () => agy('call_mcp_tool', { ServerName: 'idea', ToolName: 'import_data', Arguments: { target: { tableName: 'orders' } } }).decision, 'force_ask'],
  ['MCP read-only query helpers allowed', () => agy('call_mcp_tool', { ServerName: 'idea', ToolName: 'list_recent_sql_queries', Arguments: {} }).decision, 'allow'],
  ['edit_file batch Edits passes cleanly', () => agy('edit_file', { Path: 'src/app.ts', Edits: [{ Target: 'const a = 1', Replacement: 'const a = 2' }] }).decision, 'allow'],
  ['codex protocol deny output format', () => codex('Bash', { command: 'git add .' }).hookSpecificOutput.permissionDecision, 'deny'],
  ['codex protocol ask output format', () => codex('Bash', { command: 'git push' }).hookSpecificOutput.permissionDecision, 'ask'],
  ['codex protocol allow output format', () => codex('Bash', { command: 'git status' }).hookSpecificOutput.permissionDecision, 'allow']
]

let passed = 0
for (const [name, fn, expected] of cases) {
  const actual = fn()
  assert.strictEqual(actual, expected, `FAILED [${name}]: expected ${expected}, got ${actual}`)
  passed++
}

console.log(`ALL ${passed}/${cases.length} GUARD TESTS PASSED`)
