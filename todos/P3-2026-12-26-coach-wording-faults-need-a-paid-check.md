---
title: "Coach wording faults seen in the card eval, to fix with a paid check"
status: backlog
priority: low
created: 2026-12-26
updated: 2026-12-26
assignee:
labels: [deferred, ai-prompting, coach]
github_issue:
human_led: true
blocked_reason: "Needs a paid eval run; the owner approves the price first"
---

# Coach wording faults seen in the card eval, to fix with a paid check

## Summary

The paid card eval of 2026-12-25 left some wording faults that no check scores. Fixing them means changing the Coach's prompt, and that must be measured with a paid run.

## Background

The eval itself passed (usual AI 57 of 58 prompts, backup 30 of 32, every must-never check 100%). A prompt change without a run could make those worse, and a paid run needs the owner's OK with a price first.

## Acceptance Criteria

- [ ] The recipe the Coach recommends in words is the one the card opens on.
- [ ] The Coach answers in words too, not only with a card.
- [ ] A question about a week of calories gets the week card, not a bar chart made by hand.
- [ ] The Coach never calls a dish "allergen-free" (seen once, from the backup AI, about a curry).
- [ ] The words do not mention a card that was left out.
- [ ] It offers a new recipe only when no saved one fits and the person wants one.
- [ ] "Give me High-protein breakfast" has no capital in the middle of a sentence.
- [ ] A paid run of `evals/runner-coach-cards.ts`, with the owner's OK and a price, shows no drop in the scores above.

## Implementation Notes

- Prompt text: `server/services/coach-blocks.ts` and `server/services/coach-prompt.ts` (the prompt hash is pinned in `server/services/__tests__/coach-prompt.test.ts`).
- Also worth checking in the same run: whether the look-back answers use the averages they are given, choose the right window, and say so naturally when they looked a week wider.
- The backup AI writes amounts for oats from memory.

## Dependencies

- None

## Risks

- The prompt is long. Each added line can weaken another, so change few things per run.

## Updates

### 2026-12-26

- Initial creation
