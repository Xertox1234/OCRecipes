import React from "react";
import { CoachHomeSheet } from "./CoachHomeSheet";
import FullWeek from "./FullWeek";

/** The full week, opened from the week card (Coach v2 Phase 4, step 5). */
export default function CoachWeekSheet(props: {
  open: boolean;
  onClosed: () => void;
}) {
  return (
    <CoachHomeSheet title="This week" {...props}>
      <FullWeek />
    </CoachHomeSheet>
  );
}
