import { navigationRef } from "@/navigation/navigationRef";
import { coachConversationParams } from "@/navigation/coachConversationRoute";

/**
 * Open a Coach conversation from anywhere, including from under a root modal.
 * `navigationRef` sits outside every navigator, so the route is spelled out
 * (Main → CoachTab → CoachPro): a bare `navigate("CoachPro")` is silently
 * dropped because CoachPro is not on the outward path from the root. `pop: true`
 * returns to the EXISTING Main (dismissing any root modal above it) — without
 * it a tap while a modal is open pushes a second Main. The outer `pop` stops
 * at the root stack; the nested one is what the Coach stack sees (see
 * coachConversationParams). See
 * docs/solutions/logic-errors/bare-navigate-cannot-descend-into-an-unrelated-nested-navigator-2026-09-29.md.
 *
 * Every plan lands on CoachPro (one Coach chat, owner decision 2026-11-30).
 *
 * Its own module (not MainTabNavigator) so screens and components can import
 * it without pulling in the tab navigator.
 */
export function openCoachConversation(conversationId: number): void {
  if (!navigationRef.isReady()) return;
  navigationRef.navigate(
    "Main",
    {
      screen: "CoachTab",
      params: coachConversationParams(conversationId),
    },
    { pop: true },
  );
}

/**
 * Open the new Coach's chat at one of its messages. Same route as
 * openCoachConversation. The new Coach reads the one-shot `messageId`; today's
 * CoachPro doesn't know it, so offer this only with `coachV2` on.
 */
export function openCoachAtMessage(messageId: number): void {
  if (!navigationRef.isReady()) return;
  navigationRef.navigate(
    "Main",
    {
      screen: "CoachTab",
      params: { screen: "CoachPro", params: { messageId }, pop: true },
    },
    { pop: true },
  );
}

/**
 * Open a NEW Coach chat that starts with `message` (sent as the user's first
 * message). Same root-spelled route as openCoachConversation, with the same
 * nested `pop: true` back to the existing CoachPro, which reads the one-shot
 * `initialMessage` param, starts a brief-less draft with it and clears it
 * (holding it while a reply is still streaming).
 */
export function openCoachWithMessage(message: string): void {
  if (!navigationRef.isReady()) return;
  navigationRef.navigate(
    "Main",
    {
      screen: "CoachTab",
      params: {
        screen: "CoachPro",
        params: { initialMessage: message },
        pop: true,
      },
    },
    { pop: true },
  );
}
