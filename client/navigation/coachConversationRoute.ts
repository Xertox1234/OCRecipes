/**
 * Where "open this Coach conversation" lands, extracted for testability (no
 * React or RN dependencies): CoachPro, for every plan (one Coach chat, owner
 * decision 2026-11-30). CoachChat hides the Pro tools for a free user.
 */

/**
 * Pending deletion with the unrouted ChatScreen (PR 4 of
 * docs/superpowers/plans/2026-11-30-one-coach-chat.md), its only caller via
 * useShowsCoachPro. Whether Coach routes go to CoachPro. While the plan is unknown (loading, or
 * a failed check whose features read free) keep Coach Pro routing, so a Coach
 * Pro user is never routed to Chat (owner ruling 2026-11-02; CoachProScreen
 * assumes access until the plan is known too).
 */
export function showsCoachPro(
  isCoachPro: boolean,
  isPremiumResolved: boolean,
): boolean {
  return isCoachPro || !isPremiumResolved;
}

export type CoachConversationParams = {
  screen: "CoachPro";
  params: { selectedConversationId: number };
  pop: true;
};

/**
 * The Coach-stack half of the route to a conversation (the caller wraps it in
 * Main → CoachTab). `pop: true` is the one the Coach stack sees: it returns
 * to the existing CoachPro instead of pushing a second copy.
 */
export function coachConversationParams(
  conversationId: number,
): CoachConversationParams {
  return {
    screen: "CoachPro",
    params: { selectedConversationId: conversationId },
    pop: true,
  };
}

/**
 * Pending deletion with the unrouted ChatScreen (PR 4), its only caller.
 * Whether a Chat screen opened on `openedConversationId` should hand over to
 * CoachPro. This is what catches the `ocrecipes://chat/<id>` link, whose
 * route is fixed in linking.ts before the plan can be read.
 *
 * Pass the id the screen was OPENED with, not its live one: a new chat (no
 * id, e.g. the Weekly Report's initialMessage path) gains an id after its
 * first send, and must stay where it is. A malformed link id (0 or negative)
 * stays on Chat, which shows the error for it.
 */
export function shouldHandOffToCoachPro(
  openedConversationId: number | null,
  showCoachPro: boolean,
): boolean {
  return (
    showCoachPro && openedConversationId !== null && openedConversationId > 0
  );
}
