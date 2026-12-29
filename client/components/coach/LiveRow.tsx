/**
 * The exchange on its way, as a row of the chat's own list. Its contents come
 * by context: the other rows are not drawn again while it changes.
 *
 * The list draws its rows a step after the screen has changed them. So the row
 * keeps what it last drew once the exchange is over: the list then puts the
 * saved reply in the same place, in one step. With the exchange under the list
 * instead, it was gone for up to half a second, or on screen twice (seen on
 * the iOS simulator, 2026-12-29).
 */
import React, { createContext, use, useState } from "react";

/** The row the exchange is in now, and what it draws. */
export const LiveExchangeContext = createContext<{
  rowKey: string;
  exchange: React.ReactElement | null;
}>({ rowKey: "", exchange: null });

export function LiveRow({ rowKey }: { rowKey: string }) {
  const now = use(LiveExchangeContext);
  const mine = now.rowKey === rowKey ? now.exchange : null;
  const [last, setLast] = useState(mine);
  if (mine !== null && mine !== last) setLast(mine);
  return mine ?? last;
}
