---
name: feature
description: Canonical entry for new features, API changes, permissions, state flows, database changes, and cross-project delivery.
---

# Feature Delivery Entry

Use this as the primary delivery entry for new functionality and changes to APIs, permissions, business state, database structure, or multiple repositories.

1. Follow `.agents/rules/00-entry.md` and the applicable requirement, delivery, coding, and routing rules.
2. Select the low-risk single-repository quick path or the planned path under `.agents/rules/20-delivery-process.md`; a small, clearly defined change does not automatically require the full lifecycle. During DISCOVERY, search directly with `git grep -n` (or `rg` if available) by default to avoid unnecessary multi-context overhead. Invoke `requirement-analyst` only under ALIGNMENT conditions, reusing facts already established by the main agent.
3. If a business-affecting OPEN decision remains after read-only investigation, mark the affected scope `NOT READY FOR IMPLEMENTATION`. Save options in the task record as `WAITING_FOR_DECISION`, or use `grill-me` when prerequisites are entangled; do not implement around an assumption.
4. For work requiring a plan, maintain one task record at `docs/changes/YYYY-MM-DD-<功能简述>.md` for the applicable plan, decisions, frozen contract, and verification evidence. Do not copy the plan into a second contract file or create empty sections.
5. Follow the approval states and lifecycle in `.agents/rules/20-delivery-process.md`. Resolving business decisions is not implementation approval; explicit user authorization for the current concrete plan counts once without repeating.
6. Apply `.agents/rules/25-coding-redlines.md` before and after edits. Use `./resources/verification-matrix.md` for applicable checks; review output follows `.agents/agents/integration-reviewer.md` directly without loading extra template files or outputting empty sections.
