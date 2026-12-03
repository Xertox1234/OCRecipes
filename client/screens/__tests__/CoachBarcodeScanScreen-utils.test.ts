import { readCountsInViewfinder } from "../CoachBarcodeScanScreen-utils";

// 520x640: the 260x160 viewfinder is 0.25 and 0.125 of the view either side
// of the centre, exact in floating point.
const VIEW = { width: 520, height: 640 };
const box = (cx: number, cy: number, w = 0.1, h = 0.05) => ({
  x: cx - w / 2,
  y: cy - h / 2,
  width: w,
  height: h,
});

describe("readCountsInViewfinder", () => {
  it("counts a code centred in the frame", () => {
    expect(readCountsInViewfinder(box(0.5, 0.5), VIEW)).toBe(true);
  });

  it("counts a code just inside the viewfinder", () => {
    expect(readCountsInViewfinder(box(0.7, 0.6), VIEW)).toBe(true);
  });

  it("counts a code exactly on the viewfinder edge", () => {
    expect(readCountsInViewfinder(box(0.75, 0.5), VIEW)).toBe(true);
    expect(readCountsInViewfinder(box(0.5, 0.625), VIEW)).toBe(true);
  });

  it("counts a code that fits in either axis order", () => {
    // Out on the portrait vertical axis, but inside the swapped mapping.
    expect(readCountsInViewfinder(box(0.5, 0.74), VIEW)).toBe(true);
  });

  it("drops a code at the edge of the frame", () => {
    expect(readCountsInViewfinder(box(0.95, 0.95), VIEW)).toBe(false);
    expect(readCountsInViewfinder(box(0.05, 0.5), VIEW)).toBe(false);
  });

  it("fails open with no usable bounds", () => {
    expect(readCountsInViewfinder(undefined, VIEW)).toBe(true);
    expect(
      readCountsInViewfinder({ x: 0, y: 0, width: 0, height: 0 }, VIEW),
    ).toBe(true);
  });

  it("fails open on bounds that are not normalised (Android pixels)", () => {
    expect(
      readCountsInViewfinder({ x: 600, y: 900, width: 120, height: 80 }, VIEW),
    ).toBe(true);
  });

  it("fails open before the view has a size", () => {
    expect(
      readCountsInViewfinder(box(0.95, 0.95), { width: 0, height: 0 }),
    ).toBe(true);
  });
});
