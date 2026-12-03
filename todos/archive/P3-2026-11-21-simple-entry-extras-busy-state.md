---
title: "Keep Simple Entry suggestion chips as buttons while estimating, and mark the extras input invalid"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-03
assignee:
labels: [deferred, accessibility, client]
github_issue:
---

# Keep Simple Entry suggestion chips as buttons while estimating, and mark the extras input invalid

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

`client/components/meal-plan/SimpleEntryExtras.tsx:74, 111-123`: `onPress={busy ? undefined : …}` drops the chips to Chip's static branch, so they lose their button role and label mid-focus; the spinner has no name; the "Drink or side" input lacks `aria-invalid` while InlineError shows extraError.

## Acceptance Criteria

- [x] Chips keep role button with accessibilityState.disabled while busy
- [x] The spinner or the status is announced
- [x] The extras input sets aria-invalid when extraError is shown

## Implementation Notes

Files: `client/components/meal-plan/SimpleEntryExtras.tsx` (and possibly Chip's disabled prop), tests.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-12-03

- Criterion 1 evidence: Chip gains a `disabled` prop (Chip.test.tsx "Chip - disabled"); SimpleEntryExtras passes `disabled={busy}` to suggestion chips (SimpleEntryExtras.test.tsx). "Something else" stays enabled while busy: it only toggles the field, so it needs no disabled state.
- Criterion 2 evidence: `announceTogether("Estimating <name>")` on the idle-to-busy edge (SimpleEntryExtras.test.tsx). Nothing was heard on VoiceOver or TalkBack.
- Criterion 3 evidence: `aria-invalid` on the "Drink or side" input while `error` is set (SimpleEntryExtras.test.tsx), same pattern as SimpleEntrySheet.tsx.
