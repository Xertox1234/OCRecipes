/**
 * Whether the reminders screen shows its loading state instead of the
 * switches. "No data yet and no error" counts as loading: under TanStack
 * Query v5 a first fetch started offline is paused, so `isLoading` is false
 * and `isError` is false — the switches would then render from an empty
 * guess (every one ON) and a tap would save a toggle computed from it.
 */
export function showRemindersLoading(query: {
  data: unknown;
  isLoading: boolean;
  isError: boolean;
}): boolean {
  return query.isLoading || (query.data === undefined && !query.isError);
}
