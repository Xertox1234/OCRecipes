// Picks a case's reviewers the way docs/AI_WORKFLOW.md → Reviewer roster does:
// code-reviewer always, plus at most two domain reviewers.
import {
  routingLabelsForPath,
  type RoutingLabel,
} from "../../scripts/lib/path-domains";
import type { ReviewerName } from "./types";

type DomainReviewer = Exclude<ReviewerName, "code-reviewer">;

/** Roster order: also the tie-break when two reviewers have equal lines. */
const ROSTER_ORDER: DomainReviewer[] = [
  "server-reviewer",
  "mobile-reviewer",
  "ai-reviewer",
  "security-auditor",
];

const LABEL_TO_REVIEWER: Partial<Record<RoutingLabel, DomainReviewer>> = {
  api: "server-reviewer",
  architecture: "server-reviewer",
  database: "server-reviewer",
  accessibility: "mobile-reviewer",
  "design-system": "mobile-reviewer",
  "react-native": "mobile-reviewer",
  "client-state": "mobile-reviewer",
  camera: "mobile-reviewer",
  "ai-prompting": "ai-reviewer",
  security: "security-auditor",
};

const CONTENT_TRIGGERS: [RegExp, DomainReviewer][] = [
  [/\bjwt\b|jsonwebtoken|ssrf|rateLimit|rate-limit/i, "security-auditor"],
  [/openai|anthropic|systemPrompt|completions/i, "ai-reviewer"],
];

const MAX_DOMAIN_REVIEWERS = 2;

export function pickReviewers(
  changedFiles: string[],
  diffText: string,
  lines: Record<string, number> = {},
): ReviewerName[] {
  const weight = new Map<DomainReviewer, number>();
  for (const file of changedFiles) {
    const reviewers = new Set(
      routingLabelsForPath(file)
        .map((l) => LABEL_TO_REVIEWER[l])
        .filter((r): r is DomainReviewer => r !== undefined),
    );
    for (const r of reviewers) {
      weight.set(r, (weight.get(r) ?? 0) + (lines[file] ?? 0));
    }
  }
  for (const [re, r] of CONTENT_TRIGGERS) {
    if (re.test(diffText) && !weight.has(r)) weight.set(r, 0);
  }
  const chosen = [...weight.keys()]
    .sort(
      (a, b) =>
        (weight.get(b) ?? 0) - (weight.get(a) ?? 0) ||
        ROSTER_ORDER.indexOf(a) - ROSTER_ORDER.indexOf(b),
    )
    .slice(0, MAX_DOMAIN_REVIEWERS);
  return ["code-reviewer", ...chosen];
}
