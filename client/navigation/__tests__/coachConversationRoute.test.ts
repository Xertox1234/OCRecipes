import { describe, it, expect } from "vitest";
import { CommonActions, StackRouter } from "@react-navigation/core";
import {
  coachConversationParams,
  shouldHandOffToCoachPro,
  showsCoachPro,
} from "../coachConversationRoute";

/**
 * Where "open this Coach conversation" lands: CoachPro, for every plan (one
 * Coach chat, owner decision 2026-11-30). `showsCoachPro` and
 * `shouldHandOffToCoachPro` now serve only the unrouted ChatScreen, deleted
 * with it in PR 4 of docs/superpowers/plans/2026-11-30-one-coach-chat.md.
 */
describe("showsCoachPro (pending deletion with ChatScreen)", () => {
  it("is true for a Coach Pro user", () => {
    expect(showsCoachPro(true, true)).toBe(true);
  });

  it("is false for a free user once the plan is known", () => {
    expect(showsCoachPro(false, true)).toBe(false);
  });

  it("is true while the plan is still loading (owner ruling 2026-11-02)", () => {
    expect(showsCoachPro(false, false)).toBe(true);
  });
});

describe("coachConversationParams", () => {
  it("sends every plan to CoachPro with the conversation selected, popping back to it", () => {
    expect(coachConversationParams(5)).toEqual({
      screen: "CoachPro",
      params: { selectedConversationId: 5 },
      pop: true,
    });
  });
});

describe("shouldHandOffToCoachPro (pending deletion with ChatScreen)", () => {
  it("hands a Chat opened on a conversation over to CoachPro for a Pro user", () => {
    expect(shouldHandOffToCoachPro(5, true)).toBe(true);
  });

  it("keeps a free user on Chat", () => {
    expect(shouldHandOffToCoachPro(5, false)).toBe(false);
  });

  it("keeps a new chat (no id: the Weekly Report's initialMessage path) on Chat", () => {
    expect(shouldHandOffToCoachPro(null, true)).toBe(false);
  });

  it("keeps a malformed link id (0 or negative) on Chat, which shows its error", () => {
    expect(shouldHandOffToCoachPro(0, true)).toBe(false);
    expect(shouldHandOffToCoachPro(-3, true)).toBe(false);
  });
});

// The helper only picks a name and params; whether those land on the right
// screen is the Coach stack's doing. Run it through the REAL StackRouter (a
// pure reducer) for the Coach stack, whose first screen is CoachPro.
describe("against the real Coach StackRouter", () => {
  const options = {
    routeNames: ["CoachPro", "GroceryLists"],
    routeParamList: {},
    routeGetIdList: {},
  };
  const router = StackRouter({});
  const names = (state: { routes: { name: string }[] }) =>
    state.routes.map((route) => route.name);

  it("pops back to the existing CoachPro and selects the conversation", () => {
    const initial = router.getInitialState(options);
    const state = router.getStateForAction(
      initial,
      CommonActions.navigate("GroceryLists"),
      options,
    )!;
    expect(names(state)).toEqual(["CoachPro", "GroceryLists"]);
    const target = coachConversationParams(5);

    const next = router.getStateForAction(
      state as typeof initial,
      CommonActions.navigate({
        name: target.screen,
        params: target.params,
        pop: target.pop,
      }),
      options,
    )!;

    expect(names(next)).toEqual(["CoachPro"]);
    expect(next.routes[0].key).toBe(state.routes[0].key);
    expect(next.routes[0].params).toEqual({ selectedConversationId: 5 });
  });
});
