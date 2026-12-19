---
title: "Coach v2 audit: low-severity security findings (feedback review script, metadata, limiters)"
status: backlog
priority: low
created: 2026-12-19
updated: 2026-12-19
assignee:
labels: [deferred, security, coach]
github_issue:
---

# Coach v2 audit: low-severity security findings

## Summary

Five Low findings from the 2026-12-19 Coach v2 audit that touch data exposure or rate limiting. None is exploitable today; each removes a way for a later change to open a hole.

## Background

Deferred at triage (owner chose "Fix all Medium"). L6–L8 are reviewer reports that were not reproduced. The `security` label keeps the PR out of auto-merge.

## Acceptance Criteria

- [ ] L4 — `metadata.ai` is stripped route by route: `toClientChatMessage` runs on two read routes while `server/routes/chat-photo.ts:221` and the barcode POST return the stored row. No leak today (those replies carry no `metadata.ai`). Strip in one place or pin it with a test.
- [ ] L5 — `server/routes/coach-timeline.ts:42,63` use the factory limiter `chatReadRateLimit`, which CodeQL cannot trace; the feedback routes in the same stack are inline for that reason. Make them inline (CodeQL is a required check).
- [ ] L6 — `scripts/feedback-review-utils.ts:31-49` decides "local database" from the URL host; a local port-forward to production reads as local and prints user chat text without `--allow-prod`.
- [ ] L7 — `scripts/feedback-review.ts:36-90` selects thumbs-down replies from every conversation type with up to 20 earlier messages each; limit it to coach conversations and enforce its handling rules in code.
- [ ] L8 — `server/storage/chat.ts:414-426` accepts a rating on any of the caller's assistant messages; "no thumbs on a safety reply" and "coach only" are client-side. Affects review data only.

## Implementation Notes

- Never point a cheap-worker script at these files (user chat text, limiters).
- No new Coach safety or calorie blocks: L8 is about which messages can be rated, not about what the Coach says.
