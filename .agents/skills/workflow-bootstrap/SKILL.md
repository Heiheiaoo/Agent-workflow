---
name: workflow-bootstrap
description: Bootstrap and tailor this AI workflow to a new repository or multi-repo workspace on Day 1. Scans real tech stacks, Git conventions, and verification commands, adapts rules/hooks, and cleans up scaffolding.
---

# Workflow Bootstrap（新项目自举适配技能）

将通用工作流底座快速裁剪并适配为贴合当前项目的原生工作流。全程遵循**先只读调研、一次确认、再精准改写、最后自测并清理脚手架**。

## Step 1：只读环境与仓库侦测（严禁修改文件）

1. **运行环境**：识别当前操作系统、默认 Shell（Windows PowerShell / macOS zsh / Linux bash），以及是否安装 `rg`、`node`、`git`。
2. **仓库拓扑**：
   - 若工作区根目录本身存在 `.git` → 判定为**单仓模式（single-repo）**；
   - 若根目录无 `.git` 而一级子目录存在多个 `.git` → 判定为**多仓模式（multi-repo）**，列出全部子仓库。
3. **Git 规范反推**：对每个仓库执行只读 `git log -n 20 --oneline` 与 `git branch -r`，识别：
   - 默认主干分支（`origin/main`、`origin/master` 或 `origin/develop`）及集成/测试分支名；
   - 提交信息风格（Conventional Commits、单号格式、中英文习惯）与分支命名习惯。
4. **技术栈与真实命令**：按仓库只读检查构建与配置文件（如 `package.json` 及锁文件、`pom.xml`、`build.gradle*`、`go.mod`、`pyproject.toml`、`Cargo.toml`、`.eslintrc*`、`.prettierrc*`、`tsconfig.json`、CI 工作流文件），提取：
   - 语言、框架、运行时版本、唯一合法包管理器；
   - 仓库中**真实存在**的 lint / typecheck / test / build 命令（严禁凭猜测编造命令）；
   - 模块拓扑、明显的停用/归档目录或特殊配置约束。
5. **本地隐身需求**：若为单仓项目，检查 `.git/info/exclude` 现状，准备向用户确认是否把 `.agents/`、`AGENTS.md`、`docs/{changes,sql,testing,reports}/` 隐藏在本地排除列表，避免污染团队仓库。

## Step 2：输出精简适配方案并等待一次确认

向用户提交一页以内的适配清单，包含：
- 识别到的拓扑模式（单仓 / 多仓）、技术栈、运行时版本与包管理器；
- 反推出的默认主干分支与提交格式；
- 拟写入 `verification-matrix.md` 的真实命令列表；
- 拟裁剪掉的无用文件（例如单仓删除 `30-subproject-routing.md` 和 `developer.template.md`）；
- 拟在 `command-guard.js` 扩展槽位追加的项目专属红线（克制，只加真正高风险的：如锁死包管理器、禁裸全仓 lint、禁写废弃目录等）；
- （单仓）是否写入 `.git/info/exclude` 保持本地隐身。

等待用户确认（以及补充停用模块、分支前缀或公司特殊口径）后再执行写入。

## Step 3：精准适配落位

1. **更新根 `AGENTS.md`**：填入真实项目名称、默认基准分支、分支命名与提交格式、项目专属钩子摘要，删除顶部的首次接入引导提示。
2. **填写真实验证矩阵**：更新 `.agents/skills/feature/resources/verification-matrix.md`，只写本仓库真实存在且与技术栈匹配的命令与扩大条件。
3. **对齐检索习惯**：按本机实际 OS/Shell（是否有 `rg`）微调 `.agents/agents/requirement-analyst.md` 和 `.agents/agents/integration-reviewer.md` 的检索约定。
4. **按拓扑裁剪**：
   - **单仓模式**：删除 `.agents/rules/30-subproject-routing.md`、`.agents/agents/developer.template.md` 与 `AGENTS.md` 中多余的多仓索引；若用户确认个人隐身模式，将 `.agents/`、`AGENTS.md`、`docs/changes/`、`docs/sql/`、`docs/testing/`、`docs/reports/` 去重追加到 `.git/info/exclude`。
   - **多仓模式**：填写 `.agents/rules/30-subproject-routing.md`；为每个业务子仓生成精简 `<repo>/AGENTS.md` 及对应 `.agents/rules/subproject-<repo>.md`（`trigger: glob`）；仅对需要独立并发实施的端基于 `developer.template.md` 实例化 `<repo>-developer.md`，完成后删除 `developer.template.md`。
   - **可选 UI/菜单参考基线**：若项目包含后台动态菜单或多端页面，可只读采集真实菜单/路由/按钮清单保存至 `.agents/reference/menu-button-map.md`，供编写测试用例与快速定位组件复用。
5. **按需扩展 `command-guard.js`**：只在 `evaluateProjectCommand` / `evaluateProjectShellWrite` / `evaluateProjectFileWrite` 扩展槽位追加经用户确认的专属规则，并同步往 `.agents/hooks/command-guard.test.js` 补充对应测试用例。

## Step 4：验证并清理脚手架

1. 运行以下 4 项验证并确认全部通过：
   - `node .agents/hooks/command-guard.test.js`
   - `node .agents/hooks/session-baseline.js`（传入 `{}` stdin 验证输出有效 JSON）
   - `node .agents/skills/feature/scripts/capture-baseline.js`（确认能正确识别当前仓库）
   - `node .agents/skills/feature/scripts/check-delivery.js`（确认交付前只读检查运行正常）
2. 抽检验证矩阵中的轻量命令确保真实可执行。
3. 确认适配完成后，删除 `.agents/skills/workflow-bootstrap/` 目录，避免脚手架残留在正式工作区中；向用户汇报最终保留的文件清单与使用提示。
