---
title: "A suggestion card is dropped whole when one item names an unknown screen"
status: backlog
priority: medium
created: 2026-12-04
updated: 2026-12-04
assignee:
labels: [deferred, ai]
github_issue:
---

# A suggestion card is dropped whole when one item names an unknown screen

## Summary

When the Coach writes a `suggestion_list` and one item's `navigate` action names a screen that is not in `NAVIGABLE_SCREENS`, the whole card fails validation and the user sees no card at all. Only that one item's action should be lost.

## Background

Seen during the live check for Coach roadmap C1 (PR #2245, 2026-12-04): a reply about dinner ideas arrived with its text and no suggestion card. It was out of scope for C1 (which only reads stored cards), so it was deferred.

`navigateActionSchema` in `shared/schemas/coach-blocks.ts` uses `z.enum(NAVIGABLE_SCREENS)` for `screen`, and a `suggestion_list` item's action is that schema or null. One bad screen name therefore fails the item, the item fails the list, and the block parser drops the block.

Not confirmed: how often the model does this. One sighting, in one local run.

## Acceptance Criteria

- [ ] A `suggestion_list` whose one item has a navigate action with an unknown screen still renders, with that item shown without an action (not tappable).
- [ ] An item whose screen is known but whose params fail that screen's param schema is treated the same way.
- [ ] A list in which every item is otherwise valid is unchanged.
- [ ] An `action_card` with an unknown screen is still dropped (its only purpose is the action).
- [ ] Tests cover each case above, at the place the server parses the model's blocks.

## Implementation Notes

- Repair on the server, where the model's blocks are parsed (`server/services/coach-blocks.ts`): before validating a `suggestion_list`, set an item's `action` to null when it does not parse on its own. Keep the shared schema strict, so the app never receives an unknown screen.
- The card line the Coach reads back (C1, `server/services/coach-pro-chat/card-lines.ts`) and the tap line (C2) already treat an item without an action as not tappable.

## Scope Contract

- **Mechanisms to use:** a per-item repair step before the existing block validation; nothing new.
- **Files in scope:** `server/services/coach-blocks.ts`, `server/services/__tests__/coach-blocks.test.ts`
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None
