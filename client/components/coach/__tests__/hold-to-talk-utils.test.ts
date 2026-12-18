import {
  CANCEL_DISTANCE,
  LOCK_DISTANCE,
  dragPhase,
  releaseOutcome,
  waveformBars,
} from "../hold-to-talk-utils";

describe("dragPhase", () => {
  it("holds near the mic", () => {
    expect(dragPhase(0, 0)).toBe("hold");
    expect(dragPhase(-(LOCK_DISTANCE - 1), 0)).toBe("hold");
  });

  it("locks once slid up far enough", () => {
    expect(dragPhase(-LOCK_DISTANCE, 0)).toBe("lock");
  });

  it("cancels once slid left far enough, even if also up", () => {
    expect(dragPhase(0, -CANCEL_DISTANCE)).toBe("cancel");
    expect(dragPhase(-LOCK_DISTANCE, -CANCEL_DISTANCE)).toBe("cancel");
  });
});

describe("releaseOutcome", () => {
  it("sends the words heard when let go while holding", () => {
    expect(releaseOutcome("hold", " a smoothie please ")).toBe("send");
  });

  it("sends nothing when nothing was heard", () => {
    expect(releaseOutcome("hold", "  ")).toBe("nothing");
  });

  it("keeps listening when locked, and throws the words away on cancel", () => {
    expect(releaseOutcome("lock", "a smoothie")).toBe("keep");
    expect(releaseOutcome("cancel", "a smoothie")).toBe("cancel");
  });
});

describe("waveformBars", () => {
  it("draws flat bars in silence and taller ones when louder", () => {
    const quiet = waveformBars(0, 5);
    const loud = waveformBars(1, 5);
    expect(quiet).toHaveLength(5);
    expect(quiet.every((h) => h === quiet[0])).toBe(true);
    expect(Math.max(...loud)).toBeGreaterThan(Math.max(...quiet));
    expect(loud.every((h) => h > 0 && h <= 1)).toBe(true);
  });

  it("peaks in the middle", () => {
    const bars = waveformBars(1, 5);
    expect(bars[2]).toBe(Math.max(...bars));
  });
});
