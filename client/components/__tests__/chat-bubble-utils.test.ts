import { describe, it, expect, vi } from "vitest";

import {
  getRateAccessibilityActions,
  getReplyAccessibilityActions,
  getSpeakAccessibilityActions,
  handleRateAccessibilityAction,
  handleSpeakAccessibilityAction,
} from "../chat-bubble-utils";

// Accessibility audit 2026-11-21 M3: the assistant row is one `accessible`
// element, which on iOS swallows its children — the nested "Read aloud"
// button was unreachable under VoiceOver. Speaking is now a custom action on
// the row itself.
describe("chat bubble speak action", () => {
  it("offers a Read aloud action, or Stop while speaking", () => {
    expect(getSpeakAccessibilityActions(true, false)).toEqual([
      { name: "speak", label: "Read aloud" },
    ]);
    expect(getSpeakAccessibilityActions(true, true)).toEqual([
      { name: "speak", label: "Stop reading aloud" },
    ]);
  });

  it("offers no action when the bubble cannot speak", () => {
    expect(getSpeakAccessibilityActions(false, false)).toBeUndefined();
  });

  it("runs onSpeak for the speak action only", () => {
    const onSpeak = vi.fn();
    handleSpeakAccessibilityAction("activate", onSpeak);
    expect(onSpeak).not.toHaveBeenCalled();
    handleSpeakAccessibilityAction("speak", onSpeak);
    expect(onSpeak).toHaveBeenCalledOnce();
  });
});

// Coach v2 step 1: the thumbs, as actions on the same row, since a screen
// reader on the reply itself should not need to find the buttons below it.
describe("chat bubble rate actions", () => {
  it("offers both thumbs, and says which one would take a rating back", () => {
    expect(getRateAccessibilityActions(null)).toEqual([
      { name: "rateUp", label: "Rate helpful" },
      { name: "rateDown", label: "Rate not helpful" },
    ]);
    expect(getRateAccessibilityActions("up")).toEqual([
      { name: "rateUp", label: "Remove helpful rating" },
      { name: "rateDown", label: "Rate not helpful" },
    ]);
    expect(getRateAccessibilityActions("down")).toEqual([
      { name: "rateUp", label: "Rate helpful" },
      { name: "rateDown", label: "Remove not helpful rating" },
    ]);
  });

  it("offers none when the reply cannot be rated", () => {
    expect(getRateAccessibilityActions(undefined)).toEqual([]);
  });

  it("runs onRate with the thumb for its own actions only", () => {
    const onRate = vi.fn();
    handleRateAccessibilityAction("speak", onRate);
    expect(onRate).not.toHaveBeenCalled();
    handleRateAccessibilityAction("rateUp", onRate);
    handleRateAccessibilityAction("rateDown", onRate);
    expect(onRate.mock.calls).toEqual([["up"], ["down"]]);
  });
});

describe("reply row actions, speak and rate together", () => {
  it("lists speak first, then the thumbs", () => {
    expect(
      getReplyAccessibilityActions(true, false, "up")?.map((a) => a.name),
    ).toEqual(["speak", "rateUp", "rateDown"]);
  });
  it("lists Copy last, and alone when that is all there is", () => {
    expect(
      getReplyAccessibilityActions(true, false, "up", true)?.map((a) => a.name),
    ).toEqual(["speak", "rateUp", "rateDown", "copy"]);
    expect(getReplyAccessibilityActions(false, false, undefined, true)).toEqual(
      [{ name: "copy", label: "Copy" }],
    );
  });
  it("thumbs alone when it cannot speak, nothing when it can do neither", () => {
    expect(
      getReplyAccessibilityActions(false, false, null)?.map((a) => a.name),
    ).toEqual(["rateUp", "rateDown"]);
    expect(
      getReplyAccessibilityActions(false, false, undefined),
    ).toBeUndefined();
  });
});
