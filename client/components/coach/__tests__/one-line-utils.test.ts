import { oneLine } from "../one-line-utils";
import { NO_PENDING_SLOTS } from "../blocks/pending-card-utils";

const live = {
  photoKind: null,
  isStreaming: true,
  content: "",
  status: "",
  tool: null,
  pendingSlots: NO_PENDING_SLOTS,
  pendingReply: null,
} as const;

describe("oneLine", () => {
  it("draws the step under your question while there is no answer", () => {
    expect(oneLine(live)).toEqual({
      at: "waiting",
      shape: "flat",
      step: "Thinking",
    });
    expect(
      oneLine({
        ...live,
        status: "Checking your pantry…",
        tool: "get_pantry_items",
      }),
    ).toEqual({ at: "waiting", shape: "jar", step: "Checking your pantry" });
  });

  it("goes flat under the answer once it starts", () => {
    expect(oneLine({ ...live, content: "Two eggs" })).toEqual({ at: "under" });
    // A space is not an answer yet.
    expect(oneLine({ ...live, content: " " })?.at).toBe("waiting");
  });

  it("draws again for a step taken after the first words", () => {
    expect(
      oneLine({
        ...live,
        content: "Let me look.",
        status: "Checking your pantry…",
        tool: "get_pantry_items",
      }),
    ).toEqual({ at: "waiting", shape: "jar", step: "Checking your pantry" });
  });

  it("opens into the card as soon as one is known", () => {
    const pendingSlots = ["trail", "tall"] as const;
    expect(oneLine({ ...live, content: "Two eggs", pendingSlots })).toEqual({
      at: "card",
      slots: pendingSlots,
    });
    expect(
      oneLine({
        ...live,
        isStreaming: false,
        pendingReply: "Two eggs.",
        pendingSlots,
      }),
    ).toEqual({ at: "card", slots: pendingSlots });
  });

  it("waits for the first words when the cards come before them", () => {
    expect(oneLine({ ...live, pendingSlots: ["tall"] })?.at).toBe("waiting");
  });

  it("opens for a finished reply that is only a card", () => {
    const only = { ...live, isStreaming: false, pendingReply: "" };
    expect(oneLine({ ...only, pendingSlots: ["row"] })?.at).toBe("card");
    // A recipe search has no place held for it.
    expect(oneLine(only)).toEqual({
      at: "waiting",
      shape: "flat",
      step: "Thinking",
    });
  });

  it("stays under a finished answer until its saved copy is here", () => {
    expect(
      oneLine({ ...live, isStreaming: false, pendingReply: "Two eggs." }),
    ).toEqual({ at: "under" });
  });

  it("says what it does with a photo, whatever the last reply left", () => {
    expect(
      oneLine({
        ...live,
        isStreaming: false,
        photoKind: "photo",
        content: "An older answer",
        pendingSlots: ["tall"],
      }),
    ).toEqual({ at: "waiting", shape: "flat", step: "Looking at your photo" });
  });

  it("is not there when nothing is on its way", () => {
    expect(oneLine({ ...live, isStreaming: false })).toBeNull();
  });
});
