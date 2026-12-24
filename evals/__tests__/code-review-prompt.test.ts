import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, it, expect } from "vitest";
import {
  REVIEWER_DOMAINS,
  buildReviewPrompt,
  childEnv,
  judgeArgs,
  loadDispatchTemplate,
  reviewerArgs,
  type DispatchTemplate,
} from "../code-review/prompt";

const ROOT = path.resolve(__dirname, "../..");
let t: DispatchTemplate;

beforeAll(async () => {
  // The live template from docs/AI_WORKFLOW.md, through the real mod.
  t = await loadDispatchTemplate(ROOT);
});

describe("buildReviewPrompt", () => {
  it("leaves no filled placeholder in the prompt", () => {
    const out = buildReviewPrompt(t, {
      worktree: "/w",
      base: "a".repeat(40),
      shortHead: "abc1234",
      reviewer: "server-reviewer",
      files: ["x.ts"],
    });
    expect(t.filled.length).toBeGreaterThan(0);
    for (const p of t.filled) expect(out).not.toContain(p);
    expect(out).toContain(
      'git -C "/w" diff ' + "a".repeat(40) + "...HEAD -- x.ts",
    );
    expect(out).toContain(REVIEWER_DOMAINS["server-reviewer"]);
  });

  it("uses the same domain descriptions as the review-dispatch mod", () => {
    const mod = readFileSync(
      path.join(ROOT, ".claude/mods/review-dispatch/hooks/register.ts"),
      "utf8",
    );
    for (const d of Object.values(REVIEWER_DOMAINS)) {
      expect(mod).toContain(JSON.stringify(d));
    }
  });
});

describe("child process invocations", () => {
  it("runs the reviewer as its own agent with project settings only", () => {
    const a = reviewerArgs("code-reviewer", "P");
    expect(a).toEqual(
      expect.arrayContaining([
        "-p",
        "--agent",
        "code-reviewer",
        "--setting-sources",
        "project",
        "--no-session-persistence",
      ]),
    );
    expect(a).not.toContain("--model");
  });

  it("gives the judge no tools and sonnet", () => {
    const a = judgeArgs("P", { type: "object" });
    expect(a).toEqual(
      expect.arrayContaining(["--model", "sonnet", "--json-schema"]),
    );
    expect(a[a.indexOf("--tools") + 1]).toBe("");
    expect(a[a.indexOf("--json-schema") + 1]).toBe('{"type":"object"}');
  });

  it("strips API keys from the child env and turns auto-memory off", () => {
    const env = childEnv({
      ANTHROPIC_API_KEY: "k",
      ANTHROPIC_AUTH_TOKEN: "t",
      NODE_ENV: "test",
      PATH: "/bin",
    });
    expect(env).toEqual({
      NODE_ENV: "test",
      PATH: "/bin",
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    });
  });
});
