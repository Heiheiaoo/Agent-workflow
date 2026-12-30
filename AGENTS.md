# AGENTS.md - 公共总门禁

本文件定义项目的安全底线和规则入口。处理任务前先读本文件，再按 `.agents/rules/00-entry.md` 的路由按需加载其他规则。子工程规则可以更具体，但不能放宽本文件。

> 首次接入新项目时，请先运行 `.agents/skills/workflow-bootstrap/SKILL.md` 将下方占位配置替换为当前仓库的真实约定。

## 安全底线

以下操作不可逆或风险极高，任何情况下都必须遵守：

1. **Git 写操作需授权**：`git commit`、`git merge`、`git push` 只在用户当前消息明确授权对应操作时执行。授权提交或合并不包含推送。
2. **保护任务前修改**：任务开始前已存在的 dirty 文件属于用户，不得覆盖、删除、清理或混入本次交付。
3. **不写敏感信息**：代码和配置中不写密码、Token、私钥、签名材料或生产环境真实地址。
4. **白名单暂存**：只按文件清单 `git add`，不用 `git add .`、`git add -A` 等全量暂存。
5. **未授权不编码**：除低风险快速路径外，方案获用户批准后才修改业务代码（见 `20-delivery-process.md`）。
6. **数据库写操作需授权**：通过 MCP 或命令行操作数据库时，仅只读查询（`SELECT` / `SHOW` / `DESC` / `EXPLAIN`）免审执行；任何数据修改或结构变更（`INSERT` / `UPDATE` / `DELETE` / `ALTER` / `DROP` / `TRUNCATE` / `CREATE` 等）必须先经用户审核授权。

## 协作约定

- **分支与 Worktree**：
  - 仅在用户要求时创建。创建前先 `git fetch origin`，默认显式基于 `<origin/main 或 origin/master>`（如 `git checkout -b <branch> <origin/main>`），用户另行指定除外。
  - 不要从当前开发分支或集成测试分支隐式切出，以免污染基线。
  - 分支命名规则：`<由 workflow-bootstrap 从项目约定填充，如 feat/<date>_<issue-key>>`。
  - 用户确认清理 Worktree 时执行 `git worktree remove` 与 `git worktree prune`。
- **提交信息**：格式遵循 `<由 workflow-bootstrap 从 git log 填充，如 <type>(<scope>): <中文摘要>>`。摘要只写业务变更，不写“及单测”“及测试”。
- **多 Agent 调度**：`invoke_subagent` 指宿主提供的 Subagent 调度能力。用户未指定模型时一律用 `inherit`（跟随主窗口模型）。实施子 Agent 运行期间，主 Agent 不写该工程的业务代码，也不提前宣告完成。
- **测试与临时文件**：针对性单元测试保留，并合并到对应业务类的单个测试文件中维护，不按修复轮次或功能后缀新建碎片化测试文件。一次性脚本、临时日志和基线快照放会话 `scratch/`，不放项目工作区；一次性脚本在交付前清理。
- **测试用例与真实菜单/UI 名称**：若项目在 `.agents/reference/` 维护了真实菜单与按钮速查表，编写业务测试用例、点检清单或交付人工自测入口前须先读取该表（弹窗等未配置权限码的静态按钮以对应源码文案复核），不凭组件名或变量名臆造；独立测试用例/点检清单统一放 `docs/testing/`，不混入 `docs/changes/`。

## 命令钩子

`.agents/hooks.json` 在每次 `run_command`、`call_mcp_tool`、`write_file`、`edit_file`、`apply_patch` 前运行 `hooks/command-guard.js`，在会话启动时运行 `hooks/session-baseline.js`：

- **直接拒绝**：全量暂存（`git add .` / `-A` / `-u` / `:/` 与 `git commit -a` / `--all`）；不指定基准分支的新建分支；项目适配后追加的专属红线（如包管理器混用、禁写路径等）。
- **强制确认**：非纯查询 SQL（`SELECT`/`SHOW`/`DESC`/`EXPLAIN` 之外的一切数据库写操作、`import_data` 导数与连接变更）；`commit`、`merge`、`push`，以及可能丢弃既有修改的 `checkout -- <path>`、`restore`、`reset --hard`、`clean`、`stash`、`branch -D`、`worktree remove --force`。

被钩子拒绝时，按提示改用正确写法，不要尝试绕过。修改钩子后运行 `node .agents/hooks/command-guard.test.js` 验证。

## 规则地图

| 职责 | 文件 | 内容 |
| :--- | :--- | :--- |
| 入口路由 | `.agents/rules/00-entry.md` | 任务分流、按需加载、基线采集 |
| 需求审视 | `.agents/rules/10-requirement-alignment.md` | 批判性审视、四类信息与 OPEN 停止条件 |
| 交付流程 | `.agents/rules/20-delivery-process.md` | 风险分流、生命周期、验证、审查、交付 |
| 编码规则 | `.agents/rules/25-coding-redlines.md` | 安全写入、单源真值、零冗余、开发自查（写代码和审代码时读） |
| 多仓路由 | `.agents/rules/30-subproject-routing.md` | 多独立仓库协同、任务记录与契约（单仓项目可省略） |
| 验证入口 | `.agents/skills/feature/resources/verification-matrix.md` | 各工程最小验证命令与扩大条件 |
| 留档 | `docs/templates/`、`docs/changes/`、`docs/sql/`、`docs/testing/` | 任务记录 `docs/changes/YYYY-MM-DD-<功能简述>.md`，SQL 脚本 `docs/sql/YYYY-MM-DD-<功能简述>.sql`，测试用例/点检清单放 `docs/testing/`（长期工程参考基线如菜单速查表放 `.agents/reference/`） |
