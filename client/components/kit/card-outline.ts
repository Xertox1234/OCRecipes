/**
 * The outline every card has, with no fill: a card is the page with a line
 * around it. The Coach's cards, `ExpandCard`, `Section` and `SkeletonCard`
 * all draw this one.
 */
export const cardOutline = (theme: { border: string }) => ({
  borderWidth: 1,
  borderRadius: 16,
  borderColor: theme.border,
});
