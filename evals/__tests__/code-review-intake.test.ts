import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { intakeCandidates } from "../code-review/intake";

// A trimmed copy of a real `claude code-review eval find --limit 40` output.
const FIND = JSON.parse(
  readFileSync(path.join(__dirname, "fixtures/code-review-find.json"), "utf8"),
) as { candidates: { fix: { pr: number }; suspects: { in_set: boolean }[] }[] };

const prs = (xs: { fixPr: number | null }[]) => xs.map((c) => c.fixPr);

describe("intakeCandidates", () => {
  it("splits app fixes from tooling fixes, newest first", () => {
    const { app, tooling } = intakeCandidates(FIND, new Set(), null);
    expect(prs(app)).toEqual([2266, 2177, 1530, 1027]);
    expect(prs(tooling)).toEqual([2412, 2310, 2302]);
  });

  it("drops suspects that are not product code", () => {
    const { app } = intakeCandidates(FIND, new Set(), null);
    const ios = app.find((c) => c.fixPr === 2266);
    expect(ios?.suspects).toHaveLength(2);
    expect(ios?.suspects.map((s) => s.evidence)).not.toContain(
      "not_product_code",
    );
  });

  it("drops fixes that landed on or before the last intake", () => {
    const { app, tooling } = intakeCandidates(
      FIND,
      new Set(),
      "2026-12-05T00:00:00.000Z",
    );
    expect(prs(app)).toEqual([2266]);
    expect(prs(tooling)).toEqual([2412, 2310, 2302]);
    expect(
      prs(intakeCandidates(FIND, new Set(), "2026-12-07T00:00:00.000Z").app),
    ).toEqual([]);
  });

  it("keeps a fix that landed later on the day of the last intake", () => {
    const find = structuredClone(FIND) as unknown as {
      candidates: { fix: { pr: number; landed_at: string } }[];
    };
    const fix = find.candidates.find((c) => c.fix.pr === 2266);
    if (!fix) throw new Error("fixture has no #2266");
    fix.fix.landed_at = "2026-12-20T23:00:00.000Z";
    const since = (s: string) =>
      prs(intakeCandidates(find, new Set(), s).app).includes(2266);
    expect(since("2026-12-20T10:00:00.000Z")).toBe(true);
    expect(since("2026-12-20T23:30:00.000Z")).toBe(false);
  });

  it("drops suspects already in the set, and a fix left with none", () => {
    const copy = structuredClone(FIND);
    const coach = copy.candidates.find((c) => c.fix.pr === 2177);
    for (const s of coach?.suspects ?? []) s.in_set = true;
    expect(prs(intakeCandidates(copy, new Set(), null).app)).not.toContain(
      2177,
    );
  });

  it("drops a suspect whose PR is a saved case name", () => {
    const first = intakeCandidates(FIND, new Set(), null).app.find(
      (c) => c.fixPr === 1027,
    );
    const name = `pr-${first?.suspects[0].pr}`;
    const again = intakeCandidates(FIND, new Set([name]), null).app.find(
      (c) => c.fixPr === 1027,
    );
    expect(again?.suspects.length ?? 0).toBe((first?.suspects.length ?? 0) - 1);
  });

  it("rejects output that is not find JSON", () => {
    expect(() => intakeCandidates({ nope: 1 }, new Set(), null)).toThrow();
  });
});
