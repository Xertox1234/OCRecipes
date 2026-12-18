import { describe, expect, it } from "vitest";
import {
  SAFETY_CRISIS_FALLBACK_MESSAGE,
  SAFETY_REFUSAL_FALLBACK_MESSAGE,
  STANDARD_SAFETY_MESSAGE,
  isSafetyReplyText,
} from "../coach-safety-messages";
import * as aiSafety from "../../../server/lib/ai-safety";

describe("isSafetyReplyText", () => {
  it.each([
    STANDARD_SAFETY_MESSAGE,
    SAFETY_REFUSAL_FALLBACK_MESSAGE,
    SAFETY_CRISIS_FALLBACK_MESSAGE,
  ])("knows each fixed safety reply, spaces around it included", (text) => {
    expect(isSafetyReplyText(text)).toBe(true);
    expect(isSafetyReplyText(`\n ${text} \n`)).toBe(true);
  });

  it("an ordinary reply, an empty one, or one that only quotes the text is not", () => {
    expect(isSafetyReplyText("Try a lentil soup tonight.")).toBe(false);
    expect(isSafetyReplyText("")).toBe(false);
    expect(
      isSafetyReplyText(`${STANDARD_SAFETY_MESSAGE} Also, eat fibre.`),
    ).toBe(false);
  });

  it("the server's safety module hands out these very strings", () => {
    expect(aiSafety.STANDARD_SAFETY_MESSAGE).toBe(STANDARD_SAFETY_MESSAGE);
    expect(aiSafety.SAFETY_REFUSAL_FALLBACK_MESSAGE).toBe(
      SAFETY_REFUSAL_FALLBACK_MESSAGE,
    );
    expect(aiSafety.SAFETY_CRISIS_FALLBACK_MESSAGE).toBe(
      SAFETY_CRISIS_FALLBACK_MESSAGE,
    );
  });
});
