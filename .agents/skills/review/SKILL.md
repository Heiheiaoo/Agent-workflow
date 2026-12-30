---
name: review
description: Orchestrate a read-only implementation review against requirements, applicable plans or contracts, repository diffs, baseline, and verification evidence. Do not use it to modify files.
---

# Implementation Review Workflow

本 Skill 是主 Agent 的审查编排入口。`integration-reviewer` 的检查项以 `.agents/agents/integration-reviewer.md` 为准；Reviewer 不加载本 Skill，也不再派发审查 Agent。

1. 只读执行，不修改文件、项目设置、Git 状态或生成物。审查前读取 `.agents/rules/20-delivery-process.md` 的 REVIEW；审查方式、结果与延期条件由该节统一定义。
2. 收集轻量审查包：原始需求与用户确认、初始分支/HEAD/dirty 基线、验证输出及各仓库 `git status --short` / `git diff --stat` 改动清单。**若将委派独立 `integration-reviewer`，主 Agent 严禁预先逐个 `read_file` 通读业务源码或拉取整仓完整 `git diff`**（避免主从双倍读代码刷缓存），只把路径级清单、任务记录与基线传给 Reviewer 由其直接阅读；仅快速路径主 Agent 亲自复核时才直接读 diff 与源码。
3. 非快速路径提供任务记录中已批准的方案和适用冻结契约章节，不要求两份文档。低风险单仓变更快速路径改用原始需求、简短变更说明、现状/验收证据、diff、基线和验证结果。所有代码路径均附实施者按 `25-coding-redlines.md` 第 6 节提交的自查摘要及必要证据。
4. 对照每个受影响仓库的初始基线审查当前改动，明确本次审查文件，并排除预存用户修改。若范围与预存改动重叠且无法可靠区分，报告无法审核的路径与范围，并按 REVIEW 处理。
5. 按 REVIEW 的启动时机和执行者规则编排：快速路径由主 Agent 复核；普通与复杂任务（含跨多工程任务）默认单次调用 `invoke_subagent` 派发 **1 个**独立 `integration-reviewer`（`Model: 'inherit'`，用户另行指定除外）统审全部受影响仓库，使公共规则与核心源码只读 1 遍。
6. 按 Reviewer 的通用检查和相关追加检查复核，不凭自查结论直接放行。若是同一任务修复审查问题后的**返工复审（第 2+ 轮）**，优先通过 `send_message` 唤醒复用本单已休眠的同一个 `integration-reviewer` 会话（仅当原会话因重启失效或步数过重时才新起一个），传入上一轮待闭环问题与本轮增量修改范围：要求 Reviewer 不重读已加载规则与未变动旧文件，**既核实原问题已修复，又顺着新改动点追查未改动的上下游调用方、共用方法与关联端页面是否受连带影响**；对开发已跑通且覆盖最新代码的校验/单测命令直接采信结果，严禁重复运行耗时命令。
7. **已完成任务的独立二次复审**：对已标 `COMPLETED` / `PASS` 的任务记录重审时，仅将记录作为需求、契约、初始基线与验证证据输入，忽略其中已有的首轮 `PASS` 结论，基于真实 `git diff` 与源码独立重审。
8. 披露已审范围、未验证项和缺失证据，按 REVIEW 与 `integration-reviewer.md` 末尾的输出结构呈现审查方式与审查结果，不输出无关空章节。

规则或文档维护、流程设计和普通可行性咨询不使用本实现审查流程。
