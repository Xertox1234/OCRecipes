// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useCardOpen } from "@/components/kit/card-memory";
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

  it("forgets how the last person left their cards", async () => {
    const card = () => renderHook(() => useCardOpen("5-0", "row"));
    const first = card();
    act(() => first.result.current.press({ type: "row" }));
    first.unmount();
    await clearDurableLocalState();
    expect(card().result.current.open.rowOpen).toBe(false);
  });
});
