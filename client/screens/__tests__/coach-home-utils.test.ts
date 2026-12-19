import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api-error";
import {
  COACH_STREAM_FALLBACK,
  coachStreamFailure,
  keepUnsent,
  mainChatIsGone,
  mainChatFailureCopy,
} from "../coach-home-utils";

describe("coachStreamFailure", () => {
  it("marks the daily limit, with no retry line", () => {
    expect(coachStreamFailure("DAILY_LIMIT_REACHED")).toEqual({
      atDailyLimit: true,
      message: null,
    });
  });

  it.each([
    [
      "AI_SHARING_REQUIRED",
      "AI features are off. Turn them on in Settings to chat.",
    ],
    [
      "RATE_LIMITED",
      "You're sending messages too fast. Wait a moment and try again.",
    ],
    [
      "REQUEST_IN_FLIGHT",
      "The Coach is still answering. Please try again in a moment.",
    ],
  ])("gives %s its own line", (code, message) => {
    expect(coachStreamFailure(code)).toEqual({ atDailyLimit: false, message });
  });

  it.each([[undefined], ["SOMETHING_NEW"]])(
    "falls back to the retry line for %s",
    (code) => {
      expect(coachStreamFailure(code)).toEqual({
        atDailyLimit: false,
        message: COACH_STREAM_FALLBACK,
      });
    },
  );
});

describe("mainChatFailureCopy", () => {
  const apiError = (code: string | undefined, status: number) => {
    const err = new ApiError(`${status}: nope`, code);
    err.status = status;
    return err;
  };

  it("says the chat limit is the cause, not the connection", () => {
    expect(mainChatFailureCopy(apiError("LIMIT_REACHED", 409))).toBe(
      "You have the most chats allowed. Delete some to start the Coach chat.",
    );
  });

  it("gives a rate limit its own line", () => {
    expect(mainChatFailureCopy(apiError("RATE_LIMITED", 429))).toBe(
      "You're sending messages too fast. Wait a moment and try again.",
    );
  });

  it("does not blame the connection for a server answer", () => {
    expect(mainChatFailureCopy(apiError(undefined, 500))).toBe(
      "Couldn't start the chat. Try again.",
    );
  });

  it.each([[new Error("Network request failed")], [null], [undefined]])(
    "blames the connection when there was no answer (%s)",
    (err) => {
      expect(mainChatFailureCopy(err)).toBe(
        "Couldn't start the chat. Check your connection.",
      );
    },
  );
});

describe("keepUnsent", () => {
  it("puts the lost words back in an empty box", () => {
    expect(keepUnsent("", "two eggs on toast")).toBe("two eggs on toast");
    expect(keepUnsent("   ", "two eggs on toast")).toBe("two eggs on toast");
  });

  it("never overwrites what the user has typed since", () => {
    expect(keepUnsent("and a coffee", "two eggs on toast")).toBe(
      "and a coffee",
    );
  });

  it("leaves the box alone when nothing was lost", () => {
    expect(keepUnsent("hello", null)).toBe("hello");
  });
});

describe("mainChatIsGone", () => {
  it("is true only when the server says the chat does not exist", () => {
    expect(mainChatIsGone("NOT_FOUND")).toBe(true);
    expect(mainChatIsGone("DAILY_LIMIT_REACHED")).toBe(false);
    expect(mainChatIsGone(undefined)).toBe(false);
  });
});
