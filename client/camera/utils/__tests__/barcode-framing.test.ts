import { describe, it, expect } from "vitest";
import {
  frameBoxToViewRect,
  getBarcodeFraming,
  getHugTarget,
  getRestFrameRect,
  pickBarcodeSighting,
} from "../barcode-framing";
import type { BarcodeResult } from "../../types";

const VIEW = { width: 400, height: 800 };
// Rest frame 260x160 centred: x 70..330, y 320..480.
const FRAME = getRestFrameRect(VIEW);
const rect = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});

describe("getRestFrameRect", () => {
  it("centres the barcode frame in the view", () => {
    expect(FRAME).toEqual(rect(70, 320, 260, 160));
  });
});

describe("frameBoxToViewRect (ML Kit pixels to view points)", () => {
  // A 1280x720 landscape sensor buffer, upright 720x1280. Cover on 400x800
  // scales by 0.625: 450x800, 25pt cropped off each side.
  const BUFFER = { width: 1280, height: 720 };

  it("maps an upright box through the centred cover crop", () => {
    expect(
      frameBoxToViewRect(
        { left: 200, top: 560, right: 520, bottom: 720 },
        BUFFER,
        "up",
        VIEW,
      ),
    ).toEqual(rect(100, 350, 200, 100));
  });

  it("puts the buffer's edge outside the view when it is cropped away", () => {
    const r = frameBoxToViewRect(
      { left: 0, top: 0, right: 40, bottom: 40 },
      BUFFER,
      "up",
      VIEW,
    );
    expect(r).toEqual(rect(-25, 0, 25, 25));
  });

  it("scales by the 4:3 preview on a wide screen, not by the 16:9 buffer", () => {
    // Unfolded phone: the preview is 960x1280 upright, so it covers 720x800
    // by width (0.75); the buffer is its middle 720 columns.
    expect(
      frameBoxToViewRect(
        { left: 260, top: 590, right: 460, bottom: 690 },
        BUFFER,
        "up",
        { width: 720, height: 800 },
      ),
    ).toEqual(rect(285, 362.5, 150, 75));
  });

  // The app is portrait-locked, but the scanner follows the phone's tilt, so
  // its boxes come in the gravity-upright frame. The same spot on the screen
  // must come out the same however the phone is held.
  it("undoes the tilt: one screen spot, four ways to hold the phone", () => {
    const want = rect(100, 350, 200, 100);
    // Upright box (u: 200..520 of 720, v: 560..720 of 1280), re-expressed.
    const right = { left: 560, right: 720, top: 200, bottom: 520 }; // u=y, v=1-x
    const left = { left: 560, right: 720, top: 200, bottom: 520 }; // u=1-y, v=x
    const down = { left: 200, right: 520, top: 560, bottom: 720 };
    expect(frameBoxToViewRect(right, BUFFER, "right", VIEW)).toEqual(want);
    expect(frameBoxToViewRect(left, BUFFER, "left", VIEW)).toEqual(want);
    expect(frameBoxToViewRect(down, BUFFER, "down", VIEW)).toEqual(want);
  });

  it("tells the four tilts apart for an off-centre box", () => {
    // Screen spot near the top-left: x 25..125, y 0..50.
    const want = rect(25, 0, 100, 50);
    const up = { left: 80, right: 240, top: 0, bottom: 80 };
    const right = { left: 0, right: 80, top: 480, bottom: 640 };
    const left = { left: 1200, right: 1280, top: 80, bottom: 240 };
    const down = { left: 480, right: 640, top: 1200, bottom: 1280 };
    expect(frameBoxToViewRect(up, BUFFER, "up", VIEW)).toEqual(want);
    expect(frameBoxToViewRect(right, BUFFER, "right", VIEW)).toEqual(want);
    expect(frameBoxToViewRect(left, BUFFER, "left", VIEW)).toEqual(want);
    expect(frameBoxToViewRect(down, BUFFER, "down", VIEW)).toEqual(want);
  });

  it("cannot place a box without a size, a buffer or a view", () => {
    const box = { left: 1, top: 1, right: 9, bottom: 9 };
    const none = { left: 0, top: 0, right: 0, bottom: 0 };
    expect(frameBoxToViewRect(none, BUFFER, "up", VIEW)).toBeUndefined();
    expect(frameBoxToViewRect(box, undefined, "up", VIEW)).toBeUndefined();
    expect(
      frameBoxToViewRect(box, BUFFER, "up", { width: 0, height: 0 }),
    ).toBeUndefined();
  });
});

describe("getBarcodeFraming", () => {
  it("is inside when the whole code is in the frame", () => {
    expect(getBarcodeFraming(rect(120, 360, 160, 80), FRAME)).toBe("inside");
  });

  it("is outside when part of the code is past the frame", () => {
    expect(getBarcodeFraming(rect(250, 360, 160, 80), FRAME)).toBe("outside");
  });

  it("is outside at the edge of the screen", () => {
    expect(getBarcodeFraming(rect(120, 40, 160, 80), FRAME)).toBe("outside");
  });

  it("is too big when the code cannot fit in the frame", () => {
    expect(getBarcodeFraming(rect(20, 360, 360, 80), FRAME)).toBe("too-big");
  });

  it("holds on to a tracked code a little past where it lets a new one in", () => {
    const wobble = rect(45, 360, 160, 80); // 25pt past the left edge
    expect(getBarcodeFraming(wobble, FRAME)).toBe("outside");
    expect(getBarcodeFraming(wobble, FRAME, true)).toBe("inside");
  });

  // Owner 2026-12-23: sideways barcodes did not scan. The frame is wide, so a
  // code that fits it lying down was "too big" standing up.
  describe("a sideways code", () => {
    it("is inside when it would fit the frame turned on its side", () => {
      // The same 230x100 code, lying down and standing up.
      expect(getBarcodeFraming(rect(85, 350, 230, 100), FRAME)).toBe("inside");
      expect(getBarcodeFraming(rect(150, 285, 100, 230), FRAME)).toBe("inside");
    });

    it("is inside when iOS reports it as a line", () => {
      expect(getBarcodeFraming(rect(200, 285, 0, 230), FRAME)).toBe("inside");
    });

    it("must still sit on the frame: off to a side or an end is outside", () => {
      expect(getBarcodeFraming(rect(20, 285, 100, 230), FRAME)).toBe("outside");
      expect(getBarcodeFraming(rect(150, 40, 100, 230), FRAME)).toBe("outside");
      // Inside the turned frame, but only its tip is in the one on screen.
      expect(getBarcodeFraming(rect(170, 262, 50, 70), FRAME)).toBe("outside");
    });

    it("is too big when it fits the frame neither way", () => {
      expect(getBarcodeFraming(rect(150, 240, 100, 320), FRAME)).toBe(
        "too-big",
      );
    });

    it("holds on to a tracked code a little past the turned frame", () => {
      const wobble = rect(150, 245, 100, 230); // 25pt past the top end
      expect(getBarcodeFraming(wobble, FRAME)).toBe("outside");
      expect(getBarcodeFraming(wobble, FRAME, true)).toBe("inside");
    });

    it("holds on to a short one whose middle wobbles past the frame's edge", () => {
      const wobble = rect(180, 269, 40, 100); // its middle 1pt above the frame
      expect(getBarcodeFraming(wobble, FRAME)).toBe("outside");
      expect(getBarcodeFraming(wobble, FRAME, true)).toBe("inside");
    });
  });

  it("does not turn the frame for a code lying down", () => {
    // Above the frame on screen, though the turned frame would hold it.
    expect(getBarcodeFraming(rect(140, 295, 120, 60), FRAME)).toBe("outside");
    // 200 tall but wider still: too tall for the frame, and not sideways.
    expect(getBarcodeFraming(rect(90, 300, 220, 200), FRAME)).toBe("too-big");
  });
});

describe("getHugTarget", () => {
  it("wraps the code with a little air", () => {
    const t = getHugTarget(rect(120, 360, 160, 80));
    expect(t.cx).toBe(200);
    expect(t.cy).toBe(400);
    expect(t.width).toBeGreaterThan(160);
    expect(t.width).toBeLessThan(200);
    expect(t.height).toBeGreaterThan(80);
    expect(t.height).toBeLessThan(120);
  });

  it("stays a readable frame around a thin strip (iOS 1D codes)", () => {
    const t = getHugTarget(rect(120, 400, 160, 1));
    expect(t.height).toBeGreaterThanOrEqual(64);
  });
});

describe("pickBarcodeSighting", () => {
  const read = (
    data: string,
    viewBounds?: ReturnType<typeof rect>,
  ): BarcodeResult => ({ data, type: "ean13", viewBounds });
  const inside = read("IN", rect(120, 360, 160, 80));
  const edge = read("EDGE", rect(0, 0, 80, 40));

  it("takes the framed code over one listed first at the edge", () => {
    expect(pickBarcodeSighting([edge, inside], FRAME, null)).toEqual({
      read: inside,
      framing: "inside",
    });
  });

  it("takes the framed code nearest the middle", () => {
    const far = read("FAR", rect(75, 325, 100, 50));
    expect(pickBarcodeSighting([far, inside], FRAME, null)?.read).toBe(inside);
  });

  it("stays with the tracked code while it is still framed", () => {
    const far = read("FAR", rect(75, 325, 100, 50));
    expect(pickBarcodeSighting([inside, far], FRAME, "FAR")?.read).toBe(far);
  });

  it("gives only the held code the wider margin", () => {
    const wobble = read("A", rect(45, 360, 160, 80)); // 25pt past the edge
    expect(pickBarcodeSighting([wobble], FRAME, "A")?.framing).toBe("inside");
    expect(pickBarcodeSighting([wobble], FRAME, null)?.framing).toBe("outside");
    expect(pickBarcodeSighting([wobble], FRAME, "B")?.framing).toBe("outside");
  });

  it("reports a code outside the frame as outside", () => {
    expect(pickBarcodeSighting([edge], FRAME, null)).toEqual({
      read: edge,
      framing: "outside",
    });
  });

  it.each([
    ["in the corner", rect(0, 0, 0, 0)],
    ["in the frame", rect(187, 406, 0, 0)],
  ])("reports a box with no size %s as unplaced", (_, box) => {
    const empty = read("EMPTY", box);
    const sighting = pickBarcodeSighting([empty], FRAME, null);
    expect(sighting?.framing).toBe("unplaced");
    // Dropped, so it can't replace the place the held code was last seen.
    expect(sighting?.read.viewBounds).toBeUndefined();
    expect(pickBarcodeSighting([empty, inside], FRAME, null)?.read).toBe(
      inside,
    );
  });

  it("places a code reported as a line", () => {
    const line = read("LINE", rect(0, 100, 80, 0));
    expect(pickBarcodeSighting([line], FRAME, null)?.framing).toBe("outside");
  });

  it("reports a code with no place on screen as unplaced, never inside", () => {
    const lost = read("LOST");
    expect(pickBarcodeSighting([lost], FRAME, null)).toEqual({
      read: lost,
      framing: "unplaced",
    });
    expect(pickBarcodeSighting([lost, edge], FRAME, null)?.framing).toBe(
      "outside",
    );
  });

  it("ignores empty reads", () => {
    expect(pickBarcodeSighting([read("")], FRAME, null)).toBeNull();
    expect(pickBarcodeSighting([], FRAME, null)).toBeNull();
  });
});
