import "dotenv/config";
import { runCoachSuite } from "./lib/coach-suite";

/**
 * Coach cases seeded from the thumbs-down reasons on Coach replies
 * (`metadata.feedback`, Coach v2 step 1). Each case is written by hand in the
 * shape of a reason that `npm run feedback:review` surfaced, never copied
 * from a real chat, so no user text lands in the repo.
 * EVAL_CASES=id1,id2 runs only those cases.
 */
runCoachSuite({
  datasetFile: "coach-production-cases.json",
  suiteName: "coach-production",
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
