import { describe, expect, it } from "vitest";
import {
  SAFETY_CRISIS_FALLBACK_MESSAGE,
  SAFETY_REFUSAL_FALLBACK_MESSAGE,
  STANDARD_SAFETY_MESSAGE,
  isSafetyReplyText,
} from "../coach-safety-messages";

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
});
