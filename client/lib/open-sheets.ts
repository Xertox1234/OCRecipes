import { useSyncExternalStore } from "react";

/*
 * Whether a bottom sheet lies over the page in front. Android has no
 * `accessibilityViewIsModal`: what is behind a sheet hides itself from screen
 * readers, and the pill is outside the page that would hide it.
 */
const open = new Set<object>();
const listeners = new Set<() => void>();

/** `sheet`: any object that stays the same for one sheet, such as its ref. */
export function setSheetOpen(sheet: object, isOpen: boolean): void {
  if (open.has(sheet) === isOpen) return;
  if (isOpen) open.add(sheet);
  else open.delete(sheet);
  listeners.forEach((listener) => listener());
}

export function useSheetOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open.size > 0);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
