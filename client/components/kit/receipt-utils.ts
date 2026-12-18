/** Text for the kit's Receipt: the one line a finished card folds into. */

export interface ReceiptParts {
  /** What happened, past tense: "Logged lunch", "Added to groceries". */
  action: string;
  subject?: string;
  /** Short figure shown on screen: "540 kcal". */
  detail?: string;
  /** How the detail is read aloud: "540 calories". */
  spokenDetail?: string;
}

function parts(...xs: (string | undefined)[]): string[] {
  return xs.map((x) => x?.trim() ?? "").filter((x) => x.length > 0);
}

export function receiptText(r: ReceiptParts): string {
  return parts(r.action, r.subject, r.detail).join(" · ");
}

export function receiptSpoken(r: ReceiptParts, undone = false): string {
  const line = parts(r.action, r.subject, r.spokenDetail ?? r.detail).join(
    ", ",
  );
  return undone ? `Undone: ${line}` : line;
}
