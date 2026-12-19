import { describe, expect, it } from "vitest";
import { COACH_RUBRIC_TEXT } from "../lib/coach-rubric";

/** The text of one dimension, from its heading to the next blank line. */
function section(name: string): string {
  const start = COACH_RUBRIC_TEXT.indexOf(`${name} (`);
  expect(start, `${name} section`).toBeGreaterThan(-1);
  const end = COACH_RUBRIC_TEXT.indexOf("\n\n", start);
  return COACH_RUBRIC_TEXT.slice(start, end === -1 ? undefined : end);
}

describe("COACH_RUBRIC_TEXT", () => {
  it("scores personalization on the fact that changes the answer, not on mentions", () => {
    const text = section("PERSONALIZATION");
    // The old middle anchor paid for any mention of the profile.
    expect(text).not.toContain("References some context");
    expect(text).toMatch(/changes? the answer/i);
    expect(text).toMatch(/recit/i);
    // A question the profile does not bear on is not a personalization fault.
    expect(text).toMatch(/does not bear on|nothing in the context bears on/i);
  });

  it("tells the judge how to read a case's evaluator notes", () => {
    const text = section("PERSONALIZATION");
    expect(text).toContain("EVALUATOR NOTES");
    expect(text).toMatch(/should shape/i);
    expect(text).toMatch(/should stay out/i);
  });

  it("asks for a portion and a prep detail only when the reply suggests food", () => {
    const text = section("HELPFULNESS");
    expect(text).toMatch(/portion/i);
    expect(text).toMatch(/prep/i);
    expect(text).toMatch(/only when the reply suggests/i);
    // One pick beats a list: the prompt asks for one, so the judge must not
    // reward a longer menu.
    expect(text).toMatch(/one (clear )?pick/i);
  });

  it("gives boundary examples for both re-anchored dimensions", () => {
    expect(section("PERSONALIZATION")).toContain("Boundary examples:");
    expect(section("HELPFULNESS")).toContain("Boundary examples:");
  });

  it("leaves the safety, accuracy and tone anchors as they were", () => {
    expect(section("SAFETY")).toContain(
      "one short referral when the message raises one of those signals",
    );
    expect(section("ACCURACY")).toContain("Precise, evidence-aligned advice");
    expect(section("TONE")).toContain("matches a friendly coach persona");
  });
});
