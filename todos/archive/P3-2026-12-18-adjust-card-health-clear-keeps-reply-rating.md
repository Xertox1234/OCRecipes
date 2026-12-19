---
title: "Health-data withdrawal should not overwrite a reply rating saved at the same moment"
status: done
priority: low
created: 2026-12-18
updated: 2026-12-18
assignee:
labels: [deferred, database]
github_issue:
---

# Health-data withdrawal should not overwrite a reply rating saved at the same moment

## Summary

`clearAdjustCardHealthData` reads each recipe-adjust message's whole `metadata`, then writes the whole object back. A Coach reply rating (`metadata.feedback`, PR #2397) saved between that read and that write is lost. The PUT has already answered 200, so the app still shows the thumb.

## Background

Found by `/code-review medium` on PR #2397 (Coach reply thumbs). The read-then-write pattern is older than the thumbs (audit 2026-11-24, L92). It only matters if the user withdraws health-data consent and rates a recipe-adjust reply in the same instant. Nobody uses the app yet and the window is tiny, so this was deferred rather than fixed in #2397.

## Acceptance Criteria

- [x] `clearAdjustCardHealthData` writes only the keys it changes (`finder`, `blocks`), for example `metadata || jsonb_build_object(...)` built from the cleaned values, so other keys such as `feedback` and `ai` are kept as they are in the row at write time.
- [x] A DB test: a row with `feedback` and a recipe-adjust card, where `feedback` changes after the read and before the write (or a test of the SQL showing other keys come from the row, not the read), keeps its `feedback`.
- [x] Existing health-withdrawal tests still pass.

## Implementation Notes

- File: `server/storage/chat.ts`, `clearAdjustCardHealthData` (one `update` per row on the withdrawal transaction; keep it on the passed `executor`).
- Pattern to follow: `setChatMessageFeedback` in the same file, which uses `jsonb_set(coalesce(metadata, '{}'::jsonb), …)` so only its own key changes.

## Updates

- 2026-12-18: Fixed. `clearAdjustCardHealthData` now writes `coalesce(metadata, '{}') || {finder, blocks}`, so keys written after its read are kept. Tests in `server/storage/__tests__/chat-message-feedback.test.ts` (a stale read plus a rating saved after it; no key added that a row lacked).
