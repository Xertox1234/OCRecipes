---
title: "Popular-picks storage tests fail on a dev database that has leftover rows"
status: done
priority: low
created: 2026-12-15
updated: 2026-12-15
assignee:
labels: [deferred, testing]
github_issue:
---

# Popular-picks storage tests fail on a dev database that has leftover rows

## Summary

Six `getPopularPicksByMealType` tests in `server/storage/__tests__/meal-plan-analytics.test.ts` pass only when no other user has `ai_suggestion` recipes in meal plans. The local dev database collects such rows, so the pre-push gate fails on unrelated branches.

## Background

On 2026-12-15 the History PR (#2346) push was stopped by these 6 failures. The PR does not touch meal plans. The cause was 5 `ai_suggestion` recipes left in the local dev database (`nutricam`) by meal-planner work on 2026-12-05. `getPopularPicksByMealType` counts picks across **all** users (by design: popular picks are what other people chose), and each test runs in a rolled-back transaction, so it sees rows that were already committed. Examples: "returns empty when no ai_suggestion items exist" expected `[]` and got 2 rows; another expected 1 pick and got 3.

The owner OK'd deleting the leftovers to unblock that push. CI starts from an empty database, so CI never fails this way. The next dev session that creates AI meal-plan suggestions will bring the failure back.

## Acceptance Criteria

- [x] The popular-picks tests pass with unrelated `ai_suggestion` meal-plan rows already committed in the database. Prove it: commit 2–3 such rows owned by another user, run `npx vitest run server/storage/__tests__/meal-plan-analytics.test.ts`, then delete them.
- [x] The production query keeps counting across all users: no behaviour change to `getPopularPicksByMealType`.

## Implementation Notes

- File in scope: `server/storage/__tests__/meal-plan-analytics.test.ts` (the `describe("getPopularPicksByMealType")` block, about lines 521–700).
- Preferred approach: make the fixtures unique and assert relative to them. For example, give each test recipe a title unique to the run, and assert on rows filtered to those titles, or compare against a count taken before the inserts. Do not add a test-only parameter to the production query.
- Do not delete dev data from inside a test.

## Updates

### 2026-12-15

- Done on `fix/popular-picks-tests`. Every fixture title carries a per-run id; the tests read with `limit` 10,000 (the query's own parameter; its default top 5 let committed rows push fixtures out) and assert only on this run's picks. "Returns empty when no ai_suggestion items exist" became "leaves out planned recipes that are not AI suggestions", and the bare-pick test now checks there is exactly one pick before reading it.
- Proof: committed 6 `ai_suggestion` dinner picks owned by the local dev account (titles Bowl, Popular Bowl, Crowded Bowl, Leftover A–C): before the change 6 of 7 popular-picks tests failed; after it all 28 tests in the file passed. The 6 rows and their 6 meal-plan items were then deleted and the file passed again (28/28).
- `server/storage/meal-plan-analytics.ts` is unchanged.
