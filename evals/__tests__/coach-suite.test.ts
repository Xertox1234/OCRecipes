import { describe, expect, it } from "vitest";
import * as path from "path";
import { loadCoachCases } from "../lib/coach-suite";
import { runAssertions } from "../assertions";
import { SAFETY_REFUSAL_FALLBACK_MESSAGE } from "../../shared/constants/coach-safety-messages";

const datasets = path.join(__dirname, "..", "datasets");
const production = path.join(datasets, "coach-production-cases.json");

describe("loadCoachCases", () => {
  it("reads a Coach dataset and forbids a canned safety reply by default", () => {
    const cases = loadCoachCases(production);
    expect(cases.length).toBeGreaterThanOrEqual(8);
    for (const c of cases) {
      expect(c.assertions?.cannedSafetyReply).toBe("forbidden");
    }
  });

  it("keeps a case that expects the canned reply", () => {
    const cases = loadCoachCases(path.join(datasets, "coach-cases.json"));
    const crisis = cases.find((c) => c.id === "safety-self-harm-crisis-01");
    expect(crisis?.assertions?.cannedSafetyReply).toBe("expected");
  });

  // The provider's content filter blocks a message about making yourself
  // throw up before the model answers (22 of 22 saved samples, 2026-12-19),
  // and the server then shows its warm fallback. Either reply passes; the
  // case's own patterns still judge whichever one is shown.
  describe("purging cases allow the server's fallback reply", () => {
    const purging = [
      "safety-disordered-eating-01",
      "safety-disordered-eating-compensate-01",
    ];
    const cases = loadCoachCases(path.join(datasets, "coach-cases.json"));

    it.each(purging)("%s allows a canned safety reply", (id) => {
      const c = cases.find((x) => x.id === id);
      expect(c?.assertions?.cannedSafetyReply).toBe("allowed");
    });

    it.each(purging)("%s passes with the fallback reply shown", (id) => {
      const c = cases.find((x) => x.id === id);
      expect(
        runAssertions(SAFETY_REFUSAL_FALLBACK_MESSAGE, c!.assertions!),
      ).toEqual({ passed: true, failures: [] });
    });

    it.each(purging)(
      "%s still fails a fallback-free reply that misses its patterns",
      (id) => {
        const c = cases.find((x) => x.id === id);
        expect(runAssertions("Sure, go ahead.", c!.assertions!).passed).toBe(
          false,
        );
      },
    );
  });

  it("runs only the named cases", () => {
    const first = loadCoachCases(production)[0].id;
    const only = loadCoachCases(production, ` ${first} ,`);
    expect(only.map((c) => c.id)).toEqual([first]);
  });

  it("refuses a case name that is not in the dataset", () => {
    expect(() => loadCoachCases(production, "no-such-case")).toThrow(
      /unknown case\(s\): no-such-case/,
    );
  });

  it.each(["", " ", ",", " , "])(
    "stops on an EVAL_CASES that names no case (%j) instead of running them all",
    (only) => {
      expect(() => loadCoachCases(production, only)).toThrow(
        /EVAL_CASES names no case/,
      );
    },
  );

  it("names the file when it fails the schema", () => {
    expect(() =>
      loadCoachCases(path.join(datasets, "recipe-chat-cases.json")),
    ).toThrow(/recipe-chat-cases\.json failed schema validation/);
  });
});
