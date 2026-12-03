import {
  readCountsInViewfinder,
  pickViewfinderRead,
} from "../CoachBarcodeScanScreen-utils";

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

describe("pickViewfinderRead", () => {
  const read = (data: string, bounds?: ReturnType<typeof box>) => ({
    data,
    type: "ean13" as const,
    bounds,
  });

  it("picks the in-viewfinder code when an off-centre code is listed first", () => {
    const edge = read("EDGE", box(0.95, 0.95));
    const centred = read("CENTRE", box(0.5, 0.5));
    expect(pickViewfinderRead([edge, centred], VIEW)).toBe(centred);
  });

  it("picks the code nearest the centre among several inside", () => {
    const farther = read("FAR", box(0.7, 0.6));
    const nearer = read("NEAR", box(0.52, 0.5));
    expect(pickViewfinderRead([farther, nearer], VIEW)).toBe(nearer);
  });

  it("returns undefined when every code is outside the viewfinder", () => {
    expect(
      pickViewfinderRead(
        [read("A", box(0.95, 0.95)), read("B", box(0.05, 0.5))],
        VIEW,
      ),
    ).toBeUndefined();
  });

  it("keeps the first code when none can be placed (Android pixels)", () => {
    const first = read("ONE", { x: 600, y: 900, width: 120, height: 80 });
    const second = read("TWO");
    expect(pickViewfinderRead([first, second], VIEW)).toBe(first);
  });

  it("prefers a placed centred code over one that cannot be placed", () => {
    const unplaced = read("NOBOX");
    const placed = read("PLACED", box(0.5, 0.5));
    expect(pickViewfinderRead([unplaced, placed], VIEW)).toBe(placed);
  });

  it("returns undefined for an empty frame", () => {
    expect(pickViewfinderRead([], VIEW)).toBeUndefined();
  });
});
