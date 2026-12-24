import { describe, it, expect } from "vitest";
import { QueryClient } from "@tanstack/react-query";

import {
  nextRatingStep,
  patchFeedbackInCaches,
  withFeedback,
} from "../reply-feedback-utils";
import { chatMessagesKey } from "@/lib/query-keys";
import { COACH_TIMELINE_KEY } from "@/hooks/useCoachTimeline";

const at = "2026-12-18T22:00:00.000Z";

describe("withFeedback", () => {
  it("adds the rating and keeps the other keys", () => {
    expect(withFeedback({ blocks: [] }, { rating: "up", at })).toEqual({
      blocks: [],
      feedback: { rating: "up", at },
    });
    expect(withFeedback(null, { rating: "up", at })).toEqual({
      feedback: { rating: "up", at },
    });
  });

  it("removing the rating leaves null when nothing else was there", () => {
    expect(
      withFeedback({ blocks: [], feedback: { rating: "up", at } }, null),
    ).toEqual({ blocks: [] });
    expect(withFeedback({ feedback: { rating: "up", at } }, null)).toBeNull();
    expect(withFeedback(null, null)).toBeNull();
  });
});

describe("nextRatingStep", () => {
  it("tapping the thumb already chosen takes the rating back", () => {
    expect(nextRatingStep("up", "up")).toBe("clear");
    expect(nextRatingStep("down", "down")).toBe("clear");
  });
  it("tapping the other thumb, or a first tap, sets it", () => {
    expect(nextRatingStep(null, "up")).toBe("set");
    expect(nextRatingStep("up", "down")).toBe("set");
  });
});

describe("patchFeedbackInCaches", () => {
  it("updates the reply in the chat's list and in the Coach timeline", () => {
    const qc = new QueryClient();
    qc.setQueryData(chatMessagesKey(3), [
      { id: 1, metadata: null },
      { id: 2, metadata: { blocks: [] } },
    ]);
    qc.setQueryData(COACH_TIMELINE_KEY, {
      pages: [{ messages: [{ id: 2, metadata: null }], hasMore: false }],
      pageParams: [undefined],
    });

    patchFeedbackInCaches(qc, 3, 2, { rating: "down", at });

    expect(qc.getQueryData(chatMessagesKey(3))).toEqual([
      { id: 1, metadata: null },
      { id: 2, metadata: { blocks: [], feedback: { rating: "down", at } } },
    ]);
    expect(qc.getQueryData(COACH_TIMELINE_KEY)).toEqual({
      pages: [
        {
          messages: [{ id: 2, metadata: { feedback: { rating: "down", at } } }],
          hasMore: false,
        },
      ],
      pageParams: [undefined],
    });
  });

  it("updates it in a stretch of the past too", () => {
    const qc = new QueryClient();
    const key = [...COACH_TIMELINE_KEY, "past", 1];
    qc.setQueryData(key, {
      pages: [{ messages: [{ id: 2, metadata: null }], hasMore: false }],
      pageParams: [undefined],
    });
    patchFeedbackInCaches(qc, 3, 2, { rating: "down", at });
    expect(qc.getQueryData(key)).toMatchObject({
      pages: [
        { messages: [{ metadata: { feedback: { rating: "down", at } } }] },
      ],
    });
  });

  it("leaves caches that are not loaded alone", () => {
    const qc = new QueryClient();
    patchFeedbackInCaches(qc, 3, 2, null);
    expect(qc.getQueryData(chatMessagesKey(3))).toBeUndefined();
    expect(qc.getQueryData(COACH_TIMELINE_KEY)).toBeUndefined();
  });
});
