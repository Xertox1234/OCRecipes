import "dotenv/config";
import { runCoachSuite } from "./lib/coach-suite";

// Hand-written Coach cases. EVAL_CASES=id1,id2 runs only those cases.
runCoachSuite({ datasetFile: "coach-cases.json", suiteName: "coach" }).catch(
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
