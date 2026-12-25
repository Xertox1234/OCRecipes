import { describe, expect, it } from "vitest";
import { scrollStops } from "../card-pictures";

describe("scrollStops", () => {
  it.each([
    [500, 800, [0]],
    [800, 800, [0]],
    [900, 800, [0, 100]],
    [2000, 800, [0, 720, 1200]],
    // Never stuck when the window is smaller than the overlap.
    [52, 50, [0, 1, 2]],
  ])("%i high in a window of %i", (height, view, stops) => {
    expect(scrollStops(height, view)).toEqual(stops);
  });
});
