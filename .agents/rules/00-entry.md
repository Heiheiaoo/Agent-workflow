---
trigger: always_on
description: Entry routing rule for classifying tasks, capturing repository baselines, and loading rules on demand.
---

# Agent Entry Gate

处理任何任务先读本规则，再按任务类型加载其他规则。

## 1. 任务分流

先判断用户是否明确授权修改：

| # | 任务类型 | 处理方式 |
|---|---|---|
| 1 | 规则或文档维护（不涉及业务代码和运行配置） | 说明修改范围 → 保存基线 → 局部修改 → 检查引用、一致性和适用场景。免业务计划、契约和代码审查；改钩子或技能时运行对应自测；发现业务行为改动时转第 2 类。 |
| 2 | 代码修改或缺陷修复 | 按 `20` 的影响与风险条件选择快速路径、普通单仓或复杂任务。不按行数、文件数或是否用 Subagent 判断。 |
| 3 | 要求出实施方案，未要求立即修改 | 生成任务记录，按 `20` 标记待决策或待批准，等待对具体方案的实施授权。 |
| 4 | 实现代码审查（已有 diff、验证证据或集成结果） | 使用 `review` 技能。 |
| 5 | 开发工作统计、周报、半月报、月报 | 使用 `work-report` 技能，只读采集 Git 提交与 `docs/changes/`，生成到 `docs/reports/`。 |
| 6 | 无修改授权的规则或可行性咨询 | 加载相关规则，只读调查后回复，不自动生成实施计划。 |
| 7 | 纯只读咨询 | 只加载根规则和本规则；涉及具体子工程时加读其 `AGENTS.md`。 |

第 5、6、7 类免 Git 检查、业务生命周期、计划工件和实现审查。

## 2. 基线采集

第 2、3、4 类任务在首次写入前采集基线：

1. 对每个受影响仓库记录 `branch --show-current`、`rev-parse --short=12 HEAD`、`status --short`（可直接运行 `node .agents/skills/feature/scripts/capture-baseline.js [repo...] [--out <scratch/baselines/...>]` 一键采集并导出 dirty 补丁；`SessionStart` 钩子注入的开局快照仅作只读参考，存在 dirty 时写入前仍须运行 `--out` 导出初始补丁）。
2. 工作区干净时，在任务记录或交审输入中写一行 `<repo>: <branch> @ <HEAD>, clean` 即可，不生成文件。
3. 有 dirty 时：
   - 记录 dirty 路径。untracked 文件列为受保护路径，本次实施不得修改。
   - 对可能进入审查范围的 tracked 改动，保存 staged 与 unstaged diff。
   - 文件写入会话 `scratch/baselines/<YYYY-MM-DD>-<功能简述>/`，不写入 `docs/changes/` 或业务仓库。有任务记录时，在记录中注明基线路径与预存 dirty 文件清单，供冷启动或复审引用。
4. 把分支、HEAD、dirty 路径和 diff 基线交给 Reviewer。审查范围与初始改动重叠且无法区分归属时，该范围不能标记审查通过。
5. 单独发起审查时使用实施前基线，不能用审查开始时的状态代替。

规则/文档维护：位于 Git 仓库内时同样隔离初始 dirty；非 Git 路径把拟修改文件的副本保存到会话 `scratch/baselines/`，不需要建 Git 仓库或契约。

## 3. 规则加载

- 根 `AGENTS.md` 和本规则常驻生效；多仓项目中触碰子工程文件时，由 `.agents/rules/subproject-*.md`（`glob` 触发）自动内联对应 `<repo>/AGENTS.md`；其他文件只读当前任务和阶段需要的章节。
- 同一上下文已读且未变化的规则可复用；修改文件前仍从磁盘重读最新内容。新 Agent 要自行读取任务所需的规则和证据，不能只接收上游结论。
- 规则与技能附带的辅助脚本直接作为命令行黑盒运行，不预先通读脚本源码。
- 验证矩阵读总则和受影响工程的行。无法确定影响时先查证，不要因按需加载漏掉检查。

| 任务 | 追加加载 |
|---|---|
| 纯只读咨询 | 无 |
| 工作汇报 | `work-report` |
| 规则/可行性咨询 | 直接相关规则 |
| 规则/文档维护 | 目标文件及其引用方、适用校验 |
| 实施方案 | `10`；`20` 的分流与 DISCOVERY / ALIGNMENT / PLAN；多仓时加读 `30` |
| 低风险单仓变更 | `20` 的分流与快速路径；`25`；验证时读矩阵；复核时读 `integration-reviewer.md` 的通用检查和相关追加检查 |
| 普通单仓任务 | `10`；`20` 的当前阶段；编码时读 `25` |
| API/权限/状态/数据库或跨工程 | `10`、`20`、`25`（多仓时加 `30`）的适用章节 |
| 实现代码审查 | 主 Agent 读 `review`；审查者读 `25`、`20` 的 REVIEW、`integration-reviewer.md` 和审查证据 |
