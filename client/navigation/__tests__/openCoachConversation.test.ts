import { describe, it, expect, vi, beforeEach } from "vitest";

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
