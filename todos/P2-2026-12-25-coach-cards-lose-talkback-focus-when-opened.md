---
title: "Older Coach cards lose TalkBack's place when a receipt opens into its card"
status: backlog
priority: medium
created: 2026-12-25
updated: 2026-12-29
assignee:
labels: [deferred, accessibility]
github_issue:
human_led: true
blocked_reason: "Needs TalkBack and VoiceOver checks by a person, and the Coach cards are being rebuilt in another session; re-check these files after that lands"
---

# Older Coach cards lose TalkBack's place when a receipt opens into its card

## Summary

Opening a folded Coach card sends screen reader focus to a plain wrapper `View`. TalkBack ignores that kind of target, and the line it was on has just been removed.

## Background

Seen on the Android 16 emulator on 2026-12-25 while checking `ExpandCard`: with TalkBack on, a focus event sent to a non-accessible `View` (`collapsable={false}`) did not move the focus box, and the same event sent to a `Pressable` did. With TalkBack, opening a part of `ExpandCard` leaves focus on its heading instead of moving into the part; that is acceptable, because the heading stays. These three are different: the control that was pressed unmounts. They were read in the code, not tried with TalkBack. Deferred because the Coach cards are being rebuilt in another session.

Update 2026-12-28 (stage 4, PR 1): `CoachCardHost` now aims at the recipe card's own row, a button. The other cards get a row in the later PRs of `docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md`; until then they keep the wrapper. With TalkBack on, the focus box landed on the recipe card's row (Android 16 emulator), once it was sent after the card's fade: aim the other two after `MORPH_SHOWN_MS` as well if they fade in. Still to be tried: VoiceOver.

Update 2026-12-28 (stage 4, PR 2): `SaveCardFrame` aims at the card's row, a button, after "Add again", once the card has faded in, and keeps focus on the line after "Ask again". Covered by tests; still to be tried with TalkBack and VoiceOver.

Update 2026-12-29 (stage 4, PR 8): `CoachGeneratedRecipe` aims at the card's row, a button, once it has faded in. Still open in `CoachCardHost`: only the day, week, grocery, progress and recipe cards have a row to aim at. The others (such as `composed_card`, `meal_plan_card`, `recipe_results`, the charts, and a save card on an older reply) still use the wrapper. Covered by tests; still to be tried with TalkBack and VoiceOver. The area around a reply that can be held is no longer a stop of its own on Android: it read a card's loose text before the card's name.

## Acceptance Criteria

- [ ] With TalkBack on, opening a folded card in `CoachCardHost` moves the focus box into the opened card
- [ ] The same for `CoachGeneratedRecipe`
- [ ] The same for `SaveCardFrame`, after "Add again" or "Ask again"
- [ ] VoiceOver still moves into the card in all three

## Implementation Notes

- `client/components/coach/CoachCardHost.tsx` (`openedRef`), `client/components/coach/CoachGeneratedRecipe.tsx` (`rowRef`), `client/components/coach/blocks/write-cards/SaveCardFrame.tsx` (`rowRef`, `lineRef`)
- Aim at an accessible element inside the card (its title), not at the wrapper. Making the wrapper itself `accessible` would hide the card's buttons.
- Rule: `docs/solutions/logic-errors/screen-reader-focus-moves-need-the-modal-gone-and-a-real-native-view-2026-12-19.md`
