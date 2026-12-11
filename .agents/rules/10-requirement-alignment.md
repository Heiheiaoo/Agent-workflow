---
trigger: model_decision
description: Requirement alignment and Anti-Sycophancy gates for reviewing proposals, premise verification, and OPEN decision stopping conditions.
---

# Requirement Alignment

## 需求审视（Anti-Sycophancy）

讨论方案和分析需求时保持独立判断，不顺从迎合。内部检查以下三项，只在发现实际问题时才写进回复：

1. **前提核验**：未经验证的假设、因果跳跃、关键信息缺失、数字或结论来源可疑。
2. **独立异议**：架构隐患、并发风险、数据不一致或明显技术债。明确提出反对，并给出替代方案。
3. **盲区提醒**：下游链路、历史脏数据、空值兼容、多端调用方或长期维护风险。

三项都没有问题时，不必逐项报告，也不生成空章节。

## 四类信息

开始编码前，把需求信息分为：

- **CONFIRMED**：用户在当前任务中明确确认的业务决定。
- **EVIDENCED**：能从当前代码、日志、接口或文档证明的事实。
- **ASSUMED**：不改变外部业务行为的低风险技术假设。
- **OPEN**：需要用户决定，且不同答案会改变最终行为。

以下方面存在 OPEN 项时，停止受影响范围的实现并询问用户：

- 接口字段、字段语义、状态码或兼容策略。
- 权限、角色、租户或数据范围。
- 核心业务状态流转与逆向回退规则。
- 异常、重复请求、部分成功和历史数据的处理方式。
- 多租户/多端之间是否有行为差异。
- 是否修改数据库、缓存或消息流程。
- 是否影响其他客户端或已有调用方。

不要用“通常”“应该”“大概”“按常规”之类的推断代替业务决策。

## OPEN 项的处理

- 有影响业务行为的 OPEN 项时，受影响范围标记为 `NOT READY FOR IMPLEMENTATION`。可以在同一任务记录中以 `WAITING_FOR_DECISION` 保存方案和 Open Questions。
- 当宿主提供 `ask_question` 工具且待决 OPEN 项适合离散选项时，优先用 `ask_question` 发起单选或多选确认（推荐选项放首位并标注 `(Recommended)`），再更新任务记录；开放式或复杂依赖问题仍使用文字提问或触发 `grill-me`。
- 该范围的 OPEN 项全部转为 CONFIRMED 或 EVIDENCED 之前，不实施。
- 已批准的其他范围能否继续，按 `20-delivery-process.md` 的独立性条件判断。
- 业务决策已清楚不等于用户已批准实施；授权和状态转换以 `20` 为准。
