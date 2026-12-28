import { describe, it, expect, vi, beforeEach } from "vitest";
import { CommonActions, StackRouter } from "@react-navigation/core";

const { mockNavigationRef } = vi.hoisted(() => ({
  mockNavigationRef: { isReady: vi.fn(() => true), navigate: vi.fn() },
}));
vi.mock("@/navigation/navigationRef", () => ({
  navigationRef: mockNavigationRef,
}));

const { openCoachAtMessage, openCoachConversation, openCoachWithMessage } =
  await import("../openCoachConversation");

beforeEach(() => {
  vi.clearAllMocks();
  mockNavigationRef.isReady.mockReturnValue(true);
});

// One Coach chat for every plan (owner decision 2026-11-30): both helpers
// land on CoachPro, spelled from the root (Main → CoachTab → CoachPro) and
// popping back at both levels, so a root modal is dismissed and the Coach
// stack returns to its CoachPro instead of stacking a second one.
describe("openCoachConversation", () => {
  it("opens CoachPro on the conversation for every plan", () => {
    openCoachConversation(5);

    expect(mockNavigationRef.navigate).toHaveBeenCalledOnce();
    expect(mockNavigationRef.navigate).toHaveBeenCalledWith(
      "Main",
      {
        screen: "CoachTab",
        params: {
          screen: "CoachPro",
          params: { selectedConversationId: 5 },
          pop: true,
        },
      },
      { pop: true },
    );
  });

  it("does nothing before the navigation container is ready", () => {
    mockNavigationRef.isReady.mockReturnValue(false);
    openCoachConversation(5);
    expect(mockNavigationRef.navigate).not.toHaveBeenCalled();
  });

  // A mocked navigationRef cannot tell "return to the existing Main" from
  // "push a second Main": both are one navigate() call. So run the exact
  // arguments it produced through the REAL root StackRouter (a pure
  // reducer), with the modal open and with it closed, plus the no-pop control.
  describe("against the real root StackRouter", () => {
    const routerOptions = {
      routeNames: ["Main", "Scan"],
      routeParamList: {},
      routeGetIdList: {},
    };
    const router = StackRouter({});
    const names = (state: { routes: { name: string }[] }) =>
      state.routes.map((route) => route.name);

    function openedArgs() {
      openCoachConversation(5);

      return mockNavigationRef.navigate.mock.calls[0] as [
        string,
        Record<string, unknown>,
        { pop?: boolean } | undefined,
      ];
    }

    function rootState(withModal: boolean) {
      const main = router.getInitialState(routerOptions);
      if (!withModal) return main;
      const stacked = router.getStateForAction(
        main,
        CommonActions.navigate("Scan"),
        routerOptions,
      );
      // `getStateForAction` may answer with a partial state; a pushed route is
      // always a full one, so narrow on `stale` for the next dispatch.
      if (!stacked || stacked.stale !== false) {
        throw new Error("expected the modal route to be pushed");
      }
      // Positive control: the modal really is on top of Main.
      expect(names(stacked)).toEqual(["Main", "Scan"]);
      return stacked;
    }

    it("plain case: stays on the one Main and delivers the nested params to it", () => {
      const [name, params, options] = openedArgs();

      const next = router.getStateForAction(
        rootState(false),
        CommonActions.navigate(name, params, options),
        routerOptions,
      )!;

      expect(names(next)).toEqual(["Main"]);
      expect(next.routes[0].params).toEqual(params);
    });

    it("modal open: pops back to the existing Main instead of pushing a second one", () => {
      const [name, params, options] = openedArgs();

      const next = router.getStateForAction(
        rootState(true),
        CommonActions.navigate(name, params, options),
        routerOptions,
      )!;

      expect(names(next)).toEqual(["Main"]);
      expect(next.routes[0].params).toEqual(params);

      // Control: the same payload WITHOUT pop stacks a second Main on the modal.
      const withoutPop = router.getStateForAction(
        rootState(true),
        CommonActions.navigate(name, params),
        routerOptions,
      )!;
      expect(names(withoutPop)).toEqual(["Main", "Scan", "Main"]);
    });
  });

  // Same recipe one level down: the nested action the Coach stack receives is
  // derived FROM THOSE ARGS the way useNavigationBuilder does (name =
  // params.screen, params = params.params, pop = params.pop).
  describe("against the real Coach StackRouter", () => {
    const options = {
      routeNames: ["CoachPro", "GroceryLists"],
      routeParamList: {},
      routeGetIdList: {},
    };
    const router = StackRouter({});
    const names = (state: { routes: { name: string }[] }) =>
      state.routes.map((route) => route.name);

    function nestedAction(stripPop = false) {
      openCoachConversation(5);

      const [, params] = mockNavigationRef.navigate.mock.calls[0] as [
        string,
        { params: { screen: string; params: object; pop?: boolean } },
      ];
      const nested = params.params;
      return CommonActions.navigate({
        name: nested.screen,
        params: nested.params,
        pop: stripPop ? undefined : nested.pop,
      });
    }

    function onLibraryScreen() {
      const initial = router.getInitialState(options);
      const next = router.getStateForAction(
        initial,
        CommonActions.navigate("GroceryLists"),
        options,
      );
      if (!next || next.stale !== false) {
        throw new Error("expected GroceryLists to be pushed");
      }
      expect(names(next)).toEqual(["CoachPro", "GroceryLists"]);
      return next;
    }

    it("pop is forwarded: pops back to the existing CoachPro, discarding what sits above it", () => {
      const state = onLibraryScreen();
      const action = nestedAction();

      const next = router.getStateForAction(state, action, options)!;

      expect(names(next)).toEqual(["CoachPro"]);
      expect(next.routes[0].key).toBe(state.routes[0].key);
      expect(next.routes[0].params).toEqual({ selectedConversationId: 5 });

      // Control: with the nested pop stripped a second CoachPro is stacked.
      const stripped = router.getStateForAction(
        onLibraryScreen(),
        nestedAction(true),
        options,
      )!;
      expect(names(stripped)).toEqual(["CoachPro", "GroceryLists", "CoachPro"]);
    });
  });
});

describe("openCoachAtMessage", () => {
  it("opens the one CoachPro on that message", () => {
    openCoachAtMessage(7);
    expect(mockNavigationRef.navigate).toHaveBeenCalledWith(
      "Main",
      {
        screen: "CoachTab",
        params: { screen: "CoachPro", params: { messageId: 7 }, pop: true },
      },
      { pop: true },
    );
  });

  it("does nothing before the navigation container is ready", () => {
    mockNavigationRef.isReady.mockReturnValue(false);
    openCoachAtMessage(7);
    expect(mockNavigationRef.navigate).not.toHaveBeenCalled();
  });
});

describe("openCoachWithMessage (Weekly Report's Ask Coach)", () => {
  it("opens CoachPro with the message as its one-shot initialMessage", () => {
    openCoachWithMessage("How did my week go?");

    expect(mockNavigationRef.navigate).toHaveBeenCalledOnce();
    expect(mockNavigationRef.navigate).toHaveBeenCalledWith(
      "Main",
      {
        screen: "CoachTab",
        params: {
          screen: "CoachPro",
          params: { initialMessage: "How did my week go?" },
          pop: true,
        },
      },
      { pop: true },
    );
  });

  it("does nothing before the navigation container is ready", () => {
    mockNavigationRef.isReady.mockReturnValue(false);
    openCoachWithMessage("hi");
    expect(mockNavigationRef.navigate).not.toHaveBeenCalled();
  });
});
