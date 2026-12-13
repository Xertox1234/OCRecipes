import { describe, it, expect } from "vitest";
import { allergySchema } from "../../schema";
import {
  ALLERGY_NAME_MAX_LENGTH,
  allergySeverities,
  parseUserAllergies,
} from "../allergens";

// parseUserAllergies checks a stored allergy by hand so allergens.ts stays
// free of zod for the web bundle. It must keep exactly the allergies
// allergySchema accepts: a valid allergy it drops is an allergy the app
// silently stops warning about.
describe("parseUserAllergies matches allergySchema", () => {
  it("shares the severity list and name limit with allergySchema", () => {
    expect(allergySchema.shape.severity.options).toEqual([
      ...allergySeverities,
    ]);
    expect(allergySchema.shape.name.maxLength).toBe(ALLERGY_NAME_MAX_LENGTH);
  });

  it("keeps and drops the same items as allergySchema", () => {
    const names: unknown[] = [
      "",
      "Peanuts",
      "x".repeat(ALLERGY_NAME_MAX_LENGTH),
      "x".repeat(ALLERGY_NAME_MAX_LENGTH + 1),
      7,
      null,
      undefined,
    ];
    const severities: unknown[] = [
      ...allergySeverities,
      "Severe",
      "critical",
      "",
      1,
      null,
      undefined,
    ];
    const extras: Record<string, unknown>[] = [{}, { id: 3, userId: "u1" }];

    let cases = 0;
    let kept = 0;
    for (const name of names) {
      for (const severity of severities) {
        for (const extra of extras) {
          const item: Record<string, unknown> = { ...extra };
          if (name !== undefined) item.name = name;
          if (severity !== undefined) item.severity = severity;
          const parsed = allergySchema.safeParse(item);
          const expected = parsed.success ? [parsed.data] : [];
          expect(parseUserAllergies([item])).toEqual(expected);
          cases++;
          if (parsed.success) kept++;
        }
      }
    }
    for (const notAnObject of [null, "Peanuts", 3, ["Peanuts", "mild"]]) {
      const expected = allergySchema.safeParse(notAnObject).success ? 1 : 0;
      expect(parseUserAllergies([notAnObject])).toHaveLength(expected);
      cases++;
    }

    // 7 names x 9 severities x 2 extras, plus 4 non-objects. 3 names (empty,
    // short, at the limit) x 3 real severities x 2 extras are valid.
    expect(cases).toBe(7 * 9 * 2 + 4);
    expect(kept).toBe(3 * 3 * 2);
  });
});
