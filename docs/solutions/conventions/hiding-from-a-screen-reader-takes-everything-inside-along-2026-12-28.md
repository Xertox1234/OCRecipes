---
title: "Hiding a part from screen readers also hides what opens inside it, and does not hide what is drawn beside it"
track: knowledge
category: conventions
module: client
tags: [accessibility, react-native, hooks, testing, voiceover, talkback]
applies_to: ["client/screens/CoachHomeScreen.tsx", "client/components/coach/**/*.tsx", "client/navigation/PagePill.tsx"]
created: 2026-12-28
---

# Hiding a part from screen readers also hides what opens inside it, and does not hide what is drawn beside it
## Rule

When something covers a page, ask four questions before you set `accessibilityElementsHidden` and `importantForAccessibility="no-hide-descendants"`.

1. **What can open inside the hidden part?** While the person talks, the chat is hidden. The calendar and the cooking step are drawn inside it and could still be opened from the header. They showed on screen and didn't exist for a screen reader. Close them, or block what opens them.
2. **What is drawn outside it, but looks as if it were inside?** The pill is above the page, not in it. A page or sheet that hides itself behind a sheet doesn't hide the pill, which needs its own `behind`.
3. **What had the focus?** A control that disappears can't take the focus back. Give it to one that stays: the menu under a reply returns it to the three dots (`focusForScreenReader`).
4. **Who says what changed?** A state set without a word is silent: "Trying again", or a message that turns out to have arrived. And an error that is already there when a page opens has to wait: VoiceOver moves to the new page first and talks over it.

## Examples

- The test mocks turn this pair of props into `aria-hidden`, so a test finds nothing by role inside a hidden part (`accessible={false}` alone does not do that). If `getByRole` suddenly finds no button, look for a hidden parent before you change the test.
- A lit row can't be marked by the accent colour alone. In one colour set the accent **is** the text colour, so the word also gets heavier.

## Why

Sighted people see layers. A screen reader gets one tree, and hiding works on branches of that tree, not on what overlaps on the glass.

## Exceptions

On iOS `accessibilityViewIsModal` hides the siblings for you. Android has nothing like it.

## Related Files

- `client/screens/CoachHomeScreen.tsx`, `client/components/coach/CoachHomeReply.tsx`, `client/navigation/PagePill.tsx`

## See Also

- [an in-screen overlay needs an Android focus trap](in-screen-overlay-needs-android-focus-trap-2026-06-22.md)
- [a trap on the scroll view misses a sibling](../logic-errors/background-trap-on-scrollview-misses-sibling-with-independent-visibility-2026-09-23.md)
