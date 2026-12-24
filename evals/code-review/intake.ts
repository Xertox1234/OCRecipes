// Turns `claude code-review eval find` JSON into a list of escaped bugs worth
// proving as new cases: app fixes first, harness/tooling fixes apart.
import { z } from "zod";

export type Candidate = {
  fixPr: number | null;
  fixSubject: string;
  landedAt: string;
  suspects: { pr: number | null; subject: string; evidence: string }[];
};

const change = z.object({
  pr: z.number().int().nullable(),
  subject: z.string(),
  landed_at: z.string(),
});

const findSchema = z.object({
  candidates: z.array(
    z.object({
      fix: change,
      suspects: z.array(
        z.object({
          change,
          evidence: z.string(),
          in_set: z.boolean(),
        }),
      ),
    }),
  ),
});

const TOOLING =
  /^(fix\((hooks|harness|e2e|evals)\)|(ci|chore|test)(\(|:|!|\s))/;

export function intakeCandidates(
  findJson: unknown,
  inSet: Set<string>,
  since: string | null,
): { app: Candidate[]; tooling: Candidate[] } {
  const parsed = findSchema.parse(findJson);
  const app: Candidate[] = [];
  const tooling: Candidate[] = [];

  for (const c of parsed.candidates) {
    // `since` is when the last intake looked: only what landed by then was seen.
    if (since !== null && Date.parse(c.fix.landed_at) <= Date.parse(since)) {
      continue;
    }
    const suspects = c.suspects
      .filter(
        (s) =>
          !s.in_set &&
          s.evidence !== "not_product_code" &&
          !(s.change.pr !== null && inSet.has(`pr-${s.change.pr}`)),
      )
      .map((s) => ({
        pr: s.change.pr,
        subject: s.change.subject,
        evidence: s.evidence,
      }));
    if (suspects.length === 0) continue;
    const cand: Candidate = {
      fixPr: c.fix.pr,
      fixSubject: c.fix.subject,
      landedAt: c.fix.landed_at,
      suspects,
    };
    (TOOLING.test(c.fix.subject) ? tooling : app).push(cand);
  }

  const newestFirst = (a: Candidate, b: Candidate) =>
    b.landedAt.localeCompare(a.landedAt);
  return { app: app.sort(newestFirst), tooling: tooling.sort(newestFirst) };
}
