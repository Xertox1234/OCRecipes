export type ExpectedFinding = {
  file: string;
  line: number;
  severity: "important";
  summary: string;
  failure_scenario: string;
};
export type EvalCase = {
  name: string;
  base: string;
  head: string;
  expected_findings: ExpectedFinding[];
  source?: string;
};
export type Severity = "CRITICAL" | "WARNING" | "SUGGESTION";
export type ReviewerName =
  | "code-reviewer"
  | "server-reviewer"
  | "mobile-reviewer"
  | "ai-reviewer"
  | "security-auditor";
export type Label = {
  id: string;
  case: string;
  file: string;
  line: number;
  summary: string;
  verdict: "real" | "not_worth_raising";
};
export type HarnessState = {
  reps: number; // default 3
  maxReviews: number; // default 200
  reviewers: Record<string, ReviewerName[]>; // frozen per case name
  split: Record<string, "tuning" | "test">; // frozen once assigned
  trainedOn: Record<string, string[]>; // case name -> rule files written from it
  labels: Label[];
  lastIntake: string | null; // ISO timestamp
};
export type JudgeMatch = { expected_index: number; severity: Severity };
export type JudgeExtra = {
  file: string;
  line: number;
  severity: Severity;
  summary: string;
  same_as_label: string | null;
};
export type RepResult =
  | {
      case: string;
      rep: number;
      status: "ok";
      matches: JudgeMatch[];
      extras: JudgeExtra[];
    }
  | { case: string; rep: number; status: "error"; error: string };
export type RunRecord = {
  id: string;
  startedAt: string;
  candidateSha: string;
  overlayHashes: Record<string, string>;
  reps: number;
  cases: string[];
  sample: number | null;
  results: RepResult[];
  /** Per case: hash of base, head, expected findings and frozen reviewers at run start. */
  caseKeys?: Record<string, string>;
  /** Hash of the labels the judge was given: they change what counts as noise. */
  labelsKey?: string;
  /** Hash of the judge's prompt, schema and arguments (judgeKeyOf). */
  judgeKey?: string;
  /** Models named in the reviewer and judge replies, sorted. */
  models?: string[];
};
