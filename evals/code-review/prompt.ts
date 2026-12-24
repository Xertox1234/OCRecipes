// Builds what each child `claude -p` session receives: the reviewer's prompt
// (the live REVIEW-DISPATCH template from docs/AI_WORKFLOW.md, filled exactly as
// the review-dispatch mod fills it), the argv, and the environment.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReviewerName } from "./types";

/**
 * What the review-dispatch mod puts in `<domain>`. A copy, because the mod does
 * not export it; code-review-prompt.test.ts fails if the two drift.
 */
export const REVIEWER_DOMAINS: Record<ReviewerName, string> = {
  "code-reviewer":
    "cross-cutting baseline (strict TypeScript, Zod, tests, code quality, project conventions)",
  "server-reviewer":
    "server (routes, API contracts, services, storage, Drizzle/PostgreSQL)",
  "mobile-reviewer":
    "mobile client (React Native UI, theming, accessibility, camera, performance)",
  "security-auditor":
    "security (IDOR, JWT, SSRF, prompt injection, rate limiting)",
  "ai-reviewer": "AI/LLM integration and nutrition data",
};

export type DispatchTemplate = { template: string; filled: readonly string[] };

/**
 * Loads the template through the mod itself, so the eval and real dispatches
 * never diverge. Imported through a non-literal path: a static import would pull
 * the mod into `tsc`, where its `claude-code` type import does not resolve.
 */
export async function loadDispatchTemplate(
  root: string,
): Promise<DispatchTemplate> {
  const modPath = path.join(
    root,
    ".claude/mods/review-dispatch/hooks/register.ts",
  );
  const mod = (await import(modPath)) as {
    extractTemplate: (doc: string) => string;
    FILLED: readonly string[];
  };
  const doc = readFileSync(path.join(root, "docs/AI_WORKFLOW.md"), "utf8");
  return { template: mod.extractTemplate(doc), filled: mod.FILLED };
}

export function buildReviewPrompt(
  t: DispatchTemplate,
  p: {
    worktree: string;
    base: string;
    shortHead: string;
    reviewer: ReviewerName;
    files: string[];
  },
): string {
  const values: Record<string, string> = {
    "<WORKTREE>": p.worktree,
    // The case worktree is detached; `rev-parse --abbrev-ref HEAD` prints HEAD.
    "<expected branch>": "HEAD",
    "<short HEAD>": p.shortHead,
    "<domain>": REVIEWER_DOMAINS[p.reviewer],
    "<changed-file list>": p.files.join("\n"),
    "<base>": p.base,
    "<those files>": p.files.join(" "),
  };
  return t.filled.reduce((out, ph) => {
    const v = values[ph];
    if (v === undefined) throw new Error(`no value for placeholder ${ph}`);
    return out.split(ph).join(v);
  }, t.template);
}

/** A reviewer session: its own agent definition, project settings only. */
export function reviewerArgs(reviewer: ReviewerName, prompt: string): string[] {
  return [
    "-p",
    "--agent",
    reviewer,
    "--setting-sources",
    "project",
    "--permission-mode",
    "auto",
    "--permission-prompts",
    "none",
    "--no-session-persistence",
    "--output-format",
    "json",
    prompt,
  ];
}

/** The judge: no tools, structured output, sonnet. */
export function judgeArgs(prompt: string, schema: object): string[] {
  return [
    "-p",
    "--model",
    "sonnet",
    "--tools",
    "",
    "--setting-sources",
    "project",
    "--json-schema",
    JSON.stringify(schema),
    "--no-session-persistence",
    "--output-format",
    "json",
    prompt,
  ];
}

/** Bills the subscription (API keys removed) and keeps auto-memory out. */
export function childEnv(parent: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...parent };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  return env;
}
