---
title: Swapping a placeholder for the real thing — one wrapper for both, never clear the placeholder state at the handover, unmount it after its fade
track: knowledge
category: design-patterns
module: client
tags: [react-native, performance, client-state, reanimated, skeleton, streaming]
applies_to: [client/components/coach/StreamingBubble.tsx, client/components/coach/blocks/PendingCardOutline.tsx, client/hooks/useCoachStream.ts, client/components/**/*.tsx]
created: '2026-12-04'
---

# Swapping a placeholder for the real thing — one wrapper for both, never clear the placeholder state at the handover, unmount it after its fade

## When this applies

A placeholder (an outline, a skeleton) holds the place of content that will
replace it, and the two are driven by **different state**: here the outline
slots live in the stream's text store and the cards in the screen's React
state. First built for the Coach's card outlines (roadmap C4, PR #2252).

## Why

Three things each produce a visible fault, and none shows in a unit test that
only asserts the final tree.

1. **A blank frame at the handover.** A store write and a `setState` are not
   guaranteed to land in the same render. If the placeholder's state is
   cleared when the reply finishes, one frame can have neither placeholder
   nor content. And content with an entrance animation starts invisible, so
   removing the placeholder in the same render as the content mounts leaves
   a blank beat even when both updates do batch.
2. **A jump.** If the placeholder and the content sit in differently shaped
   trees, the content lands somewhere else: a line lower when a caption line
   above it was not held, or re-mounted because the key changed.
3. **Unseen work.** A placeholder left mounted at opacity 0 keeps its shimmer
   loop running for as long as the content stays.

## Examples

- **One wrapper per place, same key before and after**
  (`StreamingBubble.tsx`, key `stream-block-${i}`). The wrapper holds the
  placeholder and, once it exists, the content. The placeholder turns
  absolute (`behind`) and fades out over the content's own entrance duration
  and stagger delay.
- **Do not clear the placeholder state at the finish.** Clear it at the next
  start, on a stop, an error and any replacement of the reply
  (`useCoachStream.ts`, `pendingSlots`). The view stops drawing placeholders
  in the "waiting" state as soon as it has content; it does not need the
  state to be empty.
- **Hold the place of everything above the content too.** The trail line
  above a card gets a spacer of its line height, and nothing for a trail that
  draws nothing (`pending-card-utils.ts`).
- **Unmount after the fade** with a plain timer of delay + duration and a
  cleanup (`PendingCardOutline.tsx`). A timer can be driven by fake
  timers in Vitest, so the unmount has a test.
- **Reduced motion:** the placeholder is still, and it is removed in the same
  render as the content appears.

## Exceptions

- Placeholder and content driven by one piece of state in one component: a
  plain conditional is enough.
- Heights only need to be near. Say so in the comment; do not write "exact"
  unless the placeholder is measured from the content.

## Smell patterns

- `setPlaceholder([])` next to the call that hands the content to another
  owner.
- `{loading ? <Skeleton /> : <Content entering={...} />}` where the content
  fades in.
- A hidden skeleton (`opacity: 0`) that is never unmounted.

## Related Files

- `client/components/coach/StreamingBubble.tsx`
- `client/components/coach/blocks/PendingCardOutline.tsx`
- `client/components/coach/blocks/pending-card-utils.ts`
- `client/hooks/useCoachStream.ts`
- `docs/superpowers/specs/2026-12-04-coach-streaming-cards-design.md`

## See Also

- `docs/solutions/design-patterns/measure-then-animate-collapsible-height-2026-05-13.md`
- `docs/solutions/code-quality/react-compiler-bails-on-shared-value-dot-value-writes-2026-12-04.md`
