---
name: bugfix
description: Run the gated defect-fix workflow when a bug has concrete reproduction, code, log, test, or interface evidence and no new business decision is required. Escalate behavior changes to feature.
---

# Bug Fix Workflow

1. Follow `.agents/rules/00-entry.md` and the applicable requirement, delivery, coding, and routing rules.
2. Reproduce the defect or locate concrete code, log, test, or interface evidence. Invoke `requirement-analyst` only under the ALIGNMENT conditions in `.agents/rules/20-delivery-process.md`, reusing reliable facts already established by the main agent.
3. State actual and expected behavior, separating evidence from inference.
4. Confirm that the smallest root-cause fix introduces no new business decision. If it does, stop and use `feature`.
5. If the defect satisfies the low-risk single-repository quick-path criteria in `.agents/rules/20-delivery-process.md`, use the quick path; otherwise follow its applicable plan, one-time approval, implementation, verification, independent review, and delivery requirements.
6. Apply `.agents/rules/25-coding-redlines.md` before and after edits, including on the quick path; fix issues found in the current change before handing it to review. Select checks from `.agents/skills/feature/resources/verification-matrix.md`.
