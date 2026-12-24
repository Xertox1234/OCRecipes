/** The filters on the Coach chat's search, and what each card line counts as. */
export const CHAT_SEARCH_KINDS = [
  "meals",
  "recipes",
  "plans",
  "photos",
] as const;
export type ChatSearchKind = (typeof CHAT_SEARCH_KINDS)[number];
