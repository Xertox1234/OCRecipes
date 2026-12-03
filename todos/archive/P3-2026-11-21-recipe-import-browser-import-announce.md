---
title: "Announce the Import press in the recipe import browser"
status: done
priority: low
created: 2026-11-21
updated: 2026-11-21
assignee:
labels: [deferred, accessibility, client]
github_issue:
---

# Announce the Import press in the recipe import browser

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

`client/screens/meal-plan/RecipeImportBrowserScreen.tsx:107-117, 350-378`: pressing Import swaps the label for a spinner with no announce on either platform, and the footer's polite live region wraps a Pressable (Android re-reads the subtree).

## Acceptance Criteria

- [x] "Importing recipe" is announced when importing starts
- [x] The live region covers only the status text, not the button

## Implementation Notes

Files: `client/screens/meal-plan/RecipeImportBrowserScreen.tsx` and its test.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-12-02

- Implemented: imperative "Importing recipe" announce on the idle->importing edge (both platforms; the text is not rendered, so no Android double-announce); live region now wraps only the status text.
- Criterion 1 evidence: RecipeImportBrowserScreen.test.tsx "announcing the import press" (iOS + Android)
- Criterion 2 evidence: same describe, "polite live region wraps only the status text"
- needs a person: TalkBack/VoiceOver behaviour on a device (not exercisable in jsdom)
