import { describe, it, expect } from "vitest";
import { pickReviewers } from "../code-review/reviewers";

describe("pickReviewers", () => {
  it("always starts with code-reviewer", () => {
    expect(pickReviewers(["docs/x.md"], "")).toEqual(["code-reviewer"]);
  });

  it("maps server storage to server-reviewer", () => {
    expect(pickReviewers(["server/storage/pantry.ts"], "")).toContain(
      "server-reviewer",
    );
  });

  it("adds security-auditor when the diff mentions a JWT", () => {
    expect(
      pickReviewers(["client/lib/token-storage.ts"], "+ jwt.verify(token)"),
    ).toContain("security-auditor");
  });

  it("never returns more than 3 reviewers", () => {
    const files = [
      "server/routes/a.ts",
      "client/screens/B.tsx",
      "server/services/coach-prompt.ts",
    ];
    expect(pickReviewers(files, "openai jwt").length).toBeLessThanOrEqual(3);
  });

  it("keeps the two domain reviewers with the most changed lines", () => {
    const files = ["server/routes/a.ts", "client/screens/B.tsx"];
    const picked = pickReviewers(files, "openai jwt", {
      "server/routes/a.ts": 5,
      "client/screens/B.tsx": 300,
    });
    expect(picked[0]).toBe("code-reviewer");
    expect(picked).toContain("mobile-reviewer");
    expect(picked).toHaveLength(3);
  });
});
