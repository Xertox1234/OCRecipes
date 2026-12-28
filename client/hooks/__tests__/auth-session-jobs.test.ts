// @vitest-environment jsdom
import { clearJobs, getJobs, settleJob, startJob } from "@/lib/jobs";
import { clearDurableLocalState } from "../auth-session";

describe("signing out", () => {
  beforeEach(() => clearJobs());

  it("stops every job and empties the pill at once, for the next person", async () => {
    const cancel = vi.fn();
    const running = startJob({ kind: "reply", words: "a", cancel });
    settleJob(startJob({ kind: "recipe", words: "b" }), {
      state: "ready",
      words: "b",
    });

    const cleared = clearDurableLocalState();

    // Before anything else is awaited.
    expect(getJobs()).toEqual([]);
    expect(cancel).toHaveBeenCalledOnce();
    await cleared;
    settleJob(running, { state: "ready", words: "late" });
    expect(getJobs()).toEqual([]);
  });
});
