---
name: work-report
description: >-
  Generate weekly, biweekly (deployed vs undeployed), or monthly development work reports
  from Git history and docs/changes/ records into docs/reports/.
  Use when the user asks to summarize recent weekly, 15-day, biweekly, or monthly development work.
---

# Development Work Report Workflow

只读采集当前工作区各 Git 仓库提交记录与 `docs/changes/` 方案记录，聚合生成精炼、务实的个人研发工作汇报。不执行任何业务交付门禁或代码审查。

## 1. 数据采集规则（只读）

1. **自动扫描范围**：单仓扫描当前仓库，多仓依次扫描所有业务子仓库，并结合 `docs/changes/` 补全单号与业务背景。
2. **作者与时间口径**：
   - 自动读取 `git config user.name` / `git config user.email`（或用户指定的作者标识），排除他人无关提交；
   - 按用户指定周期（周报、最近 15 天、或当月起止自然日）过滤提交时间。
3. **聚合去噪**：将同一需求或同一单号下的多笔细碎修复、单测补充、合并提交（Merge commit）聚合提炼为一条清晰的业务交付项，禁止流水账式罗列原始 commit message。

## 2. 输出模式

按用户诉求选择对应模式（没有内容的分类或仓库直接省略，不输出占位行）：

### 模式 A：周期交付对比（默认用于周报 / 最近 15 天）
- 顶部保留标题与单行统计周期：`统计周期：YYYY 年 M 月 D 日—M 月 D 日。`
- 若仓库存在主干与测试/开发分支，按是否已合入主干拆分为 `### 已上线` 与 `### 未上线`（不暴露杂乱分支名）。
- 每条前缀 `- 【功能】` 或 `- 【Bug 修复】`。

### 模式 B：月度开发总结（用于“本月开发工作”）
- 按模块/平台分组，每条按类型标注：`- 【功能】`、`- 【Bug 修复】`、`- 【工程支撑】`、`- 【协助排查】`。
- 保持一线研发工程师的务实、精炼口吻，突出解决的业务痛点、性能优化或稳定性闭环，严禁编造脱离岗位的空洞套话。

## 3. 落盘归档

生成的报告按日期命名写入 `docs/reports/YYYY-MM-DD-<报告简述>.md`。写入后向用户汇报文件路径与简要统计。
