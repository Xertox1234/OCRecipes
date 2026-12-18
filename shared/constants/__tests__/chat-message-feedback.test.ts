import { describe, expect, it } from "vitest";
import {
  CHAT_MESSAGE_FEEDBACK_REASON_IDS,
  readChatMessageFeedback,
} from "../chat-message-feedback";

describe("chat message feedback", () => {
  it("has exactly the five thumbs-down reasons", () => {
    expect(CHAT_MESSAGE_FEEDBACK_REASON_IDS).toEqual([
      "wrong_info",
      "not_helpful",
      "ignored_my_profile",
      "unsafe",
      "other",
    ]);
  });

  it("reads a saved rating out of a message's metadata", () => {
    const at = "2026-12-18T22:00:00.000Z";
    expect(readChatMessageFeedback({ feedback: { rating: "up", at } })).toEqual(
      { rating: "up", at },
    );
    expect(
      readChatMessageFeedback({
        blocks: [],
        feedback: { rating: "down", reason: "unsafe", at },
      }),
    ).toEqual({ rating: "down", reason: "unsafe", at });
  });

  it("anything else reads as no rating", () => {
    expect(readChatMessageFeedback(null)).toBeNull();
    expect(readChatMessageFeedback({})).toBeNull();
    expect(readChatMessageFeedback({ feedback: { rating: "meh" } })).toBeNull();
    expect(readChatMessageFeedback("feedback")).toBeNull();
  });
});
