/**
 * A day's log at full height over the Coach chat: today's, or one picked in
 * the calendar. It never calls the Coach, so every plan has it.
 */
import React from "react";

import { useLocalToday } from "@/hooks/useLocalToday";
import DayLog from "./blocks/DayLog";
import { CoachHomeSheet } from "./CoachHomeSheet";

export default function CoachDaySheet({
  open,
  date = null,
  onClosed,
}: {
  /**
   * The screen holds this to hide the chat from TalkBack, which has no
   * accessibilityViewIsModal.
   */
  open: boolean;
  /** The day opened, when it isn't today's. */
  date?: string | null;
  onClosed: () => void;
}) {
  const today = useLocalToday();
  return (
    <CoachHomeSheet
      // The log names the day itself.
      title={date && date !== today ? "Day log" : "Today"}
      open={open}
      onClosed={onClosed}
    >
      <DayLog date={date ?? today} canAct />
    </CoachHomeSheet>
  );
}
