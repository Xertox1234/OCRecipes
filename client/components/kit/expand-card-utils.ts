/** What is open in an `ExpandCard`: its row, and at most one part. */
export type OpenState = { rowOpen: boolean; partId: string | null };
export type OpenAction = { type: "row" } | { type: "part"; id: string };

export function nextOpen(state: OpenState, action: OpenAction): OpenState {
  if (action.type === "row") return { rowOpen: !state.rowOpen, partId: null };
  return {
    rowOpen: true,
    partId: state.partId === action.id ? null : action.id,
  };
}

/** Whether everything a card saves has been on screen, so Save may show. */
export function savesAreSeen(
  needed: string[],
  seen: ReadonlySet<string>,
): boolean {
  return needed.every((id) => seen.has(id));
}
