/**
 * Where "open this Coach conversation" lands, extracted for testability (no
 * React or RN dependencies): CoachPro, for every plan (one Coach chat, owner
 * decision 2026-11-30). CoachChat hides the Pro tools for a free user.
 */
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
