import { describe, it, expect } from "vitest";
import { CommonActions, StackRouter } from "@react-navigation/core";
import { coachConversationParams } from "../coachConversationRoute";

/**
 * Where "open this Coach conversation" lands: CoachPro, for every plan (one
 * Coach chat, owner decision 2026-11-30).
 */
describe("coachConversationParams", () => {
  it("sends every plan to CoachPro with the conversation selected, popping back to it", () => {
    expect(coachConversationParams(5)).toEqual({
      screen: "CoachPro",
      params: { selectedConversationId: 5 },
      pop: true,
    });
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
