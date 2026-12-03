import { useState } from "react";

import { emptyPlanSummary } from "../planned-summary";

/** A React island: the same shared code, run in the browser. */
export default function SharedCheck() {
  const [summary] = useState(() => emptyPlanSummary(new Date()));
  return <p data-shared-island={summary}>In the browser: {summary}</p>;
}
