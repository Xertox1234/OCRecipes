---
title: "AllConversations' Coach/Recipes tabs are not exposed as tappable in the accessibility tree"
status: backlog
priority: low
created: 2026-11-30
updated: 2026-12-01
assignee:
labels: [deferred, accessibility]
github_issue:
human_led: true
blocked_reason: "VoiceOver check first; code changes only if VoiceOver confirms the problem"
---

# AllConversations' Coach/Recipes tabs are not exposed as tappable in the accessibility tree

## Summary

The Coach / Recipes segment on AllConversationsScreen uses `accessibilityRole="tab"` Pressables inside a `View` with `accessibilityRole="tablist"`. An XcodeBuildMCP UI snapshot on the simulator listed them only as role "other", not as tap targets. VoiceOver may not offer them as tabs or buttons.

## Background

Seen 2026-11-30 while checking the one Coach chat work on the simulator (`docs/superpowers/plans/2026-11-30-one-coach-chat.md`; AllConversations is now the only conversation list). Code: `client/screens/AllConversationsScreen.tsx` (~lines 286–319, the `segmentContainer` View and its two `segmentTab` Pressables, `accessibilityState={{ selected }}`, labels "Coach chats" / "Recipe chats"). Not verified with VoiceOver yet: the snapshot is the only evidence. `docs/rules/accessibility.md` notes that iOS Fabric drops the announcement for ARIA group roles such as `tablist` (accept-and-document); whether the per-item `tab` role is also lost is the open question.

## Acceptance Criteria

- [ ] Checked with VoiceOver on a device or the simulator: each segment is reachable, announced with its label, its selected state and a tab (or button) role, and double-tap switches the list.
- [ ] If it is not, the segments are made reachable as tabs or buttons per `docs/rules/accessibility.md` (keep the `tablist` wrapper and `selected` state; no iOS-only announcement cue), with a test for the roles and state.
- [ ] TalkBack checked as well, or the reason it was not.

## Implementation Notes

- Start with the check; change code only if VoiceOver confirms the problem (the snapshot tool may simply map `tab` to "other").
- File in scope: `client/screens/AllConversationsScreen.tsx` and its test `client/screens/__tests__/AllConversationsScreen.test.tsx`.
- Other screens with a `tablist` segment may share the result; grep `accessibilityRole="tablist"` before choosing a fix.

## Updates

### 2026-11-30

- Initial creation (XcodeBuildMCP snapshot on the simulator).
- Code check (React Native 0.88.1 source, no device): role "tab" maps to no iOS trait on purpose
  (`React/Views/RCTViewManager.m`: `@"tab" : @(UIAccessibilityTraitNone)`; `tablist` is
  `UIAccessibilityTraitNone` too). Fabric still counts `tab` as interactive for Full Keyboard Access
  (`RCTViewComponentView.mm`, `RCTViewIsInteractiveAccessibilityElement`). So the snapshot's "other"
  is expected and is not evidence that the segments are unreachable. Likely VoiceOver behaviour,
  still unverified: each segment is focusable and reads its label plus "selected", double-tap
  switches, but no "tab" or "button" is spoken (UIKit says "tab, n of m" only inside a container with
  `UIAccessibilityTraitTabBar`, i.e. RN role `tabbar`). The same pattern is in
  `client/components/cookbook/WizardRecipesStep.tsx`, `client/components/weekly-report/GoalChart.tsx`
  and `client/components/weekly-report/TrendsCard.tsx`, so a fix applies to all four. No code changed:
  criterion 1 still needs a real VoiceOver check, criterion 3 a TalkBack check.

### 2026-12-01

- Triage: human-led. Criterion 1 is a VoiceOver check and decides whether any code changes, so an executor cannot start it.
