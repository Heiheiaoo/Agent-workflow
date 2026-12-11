---
name: grill-me
description: A focused interview for release-blocking business decisions before implementation.
---

# Grill Me

Interview the user until all release-blocking business decisions are aligned. Map only the in-scope part of the **design tree**: every decision branches into the decisions required to determine this release's external behavior.

## The Core Loop

1. **Map the Design Tree**:
   - Every in-scope decision branches into the dependent decisions required for this release.
   - Separate **facts** from **decisions**:
     - **Facts**: Finding facts from the codebase/environment is the agent's job using read-only file, search, or command tools. Never ask the user for facts you can look up yourself.
     - **Decisions**: Business/architectural decisions belong to the user. Present the question, your recommendation, and wait.

2. **Work the Release Frontier in Rounds**:
   - The **frontier** is every release-blocking decision whose prerequisites are settled and can be asked now without guessing future answers.
   - Ask the entire frontier in one round: number each question and provide your recommended answer.
   - Do NOT ask questions that depend on unsettled answers in the current round (those belong to later rounds).

3. **Question Format**:
   - When the host provides the `ask_question` tool and the current frontier questions have clear discrete choices (2–4 options, single or multi-select), **prefer calling `ask_question`** in a single batch for the round. Put the recommended option first and prefix it with `(Recommended)`, explaining key tradeoffs concisely in the question text.
   - When a question is open-ended (needs free-form input, custom rules, or nuanced explanation) or `ask_question` is unavailable, fall back to the text format below:

   ❓ **Q1** - **<question title>**: <question body, explaining the tradeoff, context, or choices>

   ➡️ <your recommended answer and rationale>

4. **Iterate**:
   - Each time the user answers, update the settled decisions and recompute the frontier.
   - Ask the new frontier in the next round.
   - Repeat until the release frontier is empty. Do not open future roadmap, pure implementation preference, or code-verifiable fact branches.

5. **Completion**:
   - The session is complete when the release frontier is empty: every decision that can change this release's external behavior, acceptance result, or compatibility strategy is settled.
   - Summarize the agreed decisions in the task's root record. With business OPEN decisions resolved, use `AWAITING_APPROVAL` unless the user has already explicitly authorized the current concrete plan; then `APPROVED` applies under `.agents/rules/20-delivery-process.md`.
