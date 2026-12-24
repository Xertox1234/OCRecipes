import { describe, it, expect } from "vitest";
import {
  getReticleTarget,
  getConfidenceFromPhase,
  getShapedFrameConfidence,
  BARCODE_RETICLE,
  LABEL_RETICLE,
} from "../ScanReticle-utils";
import { getHugTarget } from "../../utils/barcode-framing";
import { MANUAL_ENTRY_BOUNDS } from "../../types/scan-phase";

// View points: where the barcode is drawn on screen.
const BOUNDS = { x: 100, y: 380, width: 160, height: 80 };
const SW = 390;
const SH = 844;

describe("getReticleTarget", () => {
  it("returns barcode-shaped centered target for IDLE", () => {
    const t = getReticleTarget({ type: "IDLE" }, SW, SH);
    expect(t.cx).toBe(SW / 2);
    expect(t.cy).toBe(SH / 2);
    expect(t.width).toBe(BARCODE_RETICLE.width);
    expect(t.height).toBe(BARCODE_RETICLE.height);
  });

  it("returns barcode-shaped centered target for HUNTING", () => {
    const t = getReticleTarget({ type: "HUNTING" }, SW, SH);
    expect(t.width).toBe(BARCODE_RETICLE.width);
    expect(t.height).toBe(BARCODE_RETICLE.height);
  });

  it("hugs the barcode while tracking it and once it is locked", () => {
    const hug = getHugTarget(BOUNDS);
    expect(hug.width).toBeLessThan(BARCODE_RETICLE.width);
    for (const shape of [undefined, "barcode"] as const) {
      expect(
        getReticleTarget(
          {
            type: "BARCODE_TRACKING",
            barcode: "123",
            bounds: BOUNDS,
            startedAt: 0,
            progress: 0.4,
          },
          SW,
          SH,
          shape,
        ),
      ).toEqual(hug);
      expect(
        getReticleTarget(
          { type: "BARCODE_LOCKED", barcode: "123", bounds: BOUNDS },
          SW,
          SH,
          shape,
        ),
      ).toEqual(hug);
    }
  });

  it("hugs a thin strip with no width (a sideways 1D code on iOS)", () => {
    const strip = { x: 195, y: 380, width: 0, height: 120 };
    expect(
      getReticleTarget(
        { type: "BARCODE_LOCKED", barcode: "1", bounds: strip },
        SW,
        SH,
        "barcode",
      ),
    ).toEqual(getHugTarget(strip));
  });

  it("keeps the rest frame for a code with no box (typed in)", () => {
    expect(
      getReticleTarget(
        { type: "BARCODE_LOCKED", barcode: "1", bounds: MANUAL_ENTRY_BOUNDS },
        SW,
        SH,
        "barcode",
      ),
    ).toEqual({ cx: SW / 2, cy: SH / 2, ...BARCODE_RETICLE });
  });

  it("returns label-shaped centered target for STEP2_REVIEWING", () => {
    const t = getReticleTarget(
      {
        type: "STEP2_REVIEWING",
        barcode: "123",
        ocrText: "",
        imageUri: "x",
      },
      SW,
      SH,
    );
    expect(t.cx).toBe(SW / 2);
    expect(t.cy).toBe(SH / 2);
    expect(t.width).toBe(LABEL_RETICLE.width);
    expect(t.height).toBe(LABEL_RETICLE.height);
  });

  it("returns label-shaped target for STEP3_REVIEWING", () => {
    const t = getReticleTarget(
      {
        type: "STEP3_REVIEWING",
        barcode: "123",
        nutritionImageUri: "x",
        ocrText: "",
        frontImageUri: "y",
      },
      SW,
      SH,
    );
    expect(t.width).toBe(LABEL_RETICLE.width);
  });

  it("uses the label-shaped reticle for LABEL_PROMPTED, not the barcode one", () => {
    const target = getReticleTarget(
      { type: "LABEL_PROMPTED", barcode: "123" },
      400,
      800,
    );
    expect(target).toEqual({ cx: 200, cy: 400, ...LABEL_RETICLE });
  });
});

describe("getConfidenceFromPhase", () => {
  it("returns 0 for IDLE and HUNTING", () => {
    expect(getConfidenceFromPhase({ type: "IDLE" })).toBe(0);
    expect(getConfidenceFromPhase({ type: "HUNTING" })).toBe(0);
  });

  it("follows the hold's progress while tracking", () => {
    const phase = {
      type: "BARCODE_TRACKING",
      barcode: "123",
      bounds: BOUNDS,
      startedAt: 0,
      progress: 0.43,
    } as const;
    expect(getConfidenceFromPhase(phase)).toBe(0.43);
  });

  it("returns 1.0 for BARCODE_LOCKED and beyond", () => {
    expect(
      getConfidenceFromPhase({
        type: "BARCODE_LOCKED",
        barcode: "123",
        bounds: BOUNDS,
      }),
    ).toBe(1.0);
    expect(
      getConfidenceFromPhase({
        type: "STEP2_CONFIRMED",
        barcode: "123",
        nutritionImageUri: "x",
        ocrText: "",
      }),
    ).toBe(1.0);
  });
});

describe("getReticleTarget with a shape", () => {
  it('shape "front" centers a 240x260 target', () => {
    const t = getReticleTarget({ type: "HUNTING" }, SW, SH, "front");
    expect(t).toEqual({ cx: SW / 2, cy: SH / 2, width: 240, height: 260 });
  });
});

// Shaped (guided) frames are white at rest and green only on a catch.
describe("getShapedFrameConfidence", () => {
  const bounds = BOUNDS;
  it("is white (0) on the live photo steps", () => {
    expect(
      getShapedFrameConfidence({ type: "LABEL_PROMPTED", barcode: "1" }),
    ).toBe(0);
    expect(
      getShapedFrameConfidence({ type: "STEP2_CONFIRMED", barcode: "1" }),
    ).toBe(0);
    expect(getShapedFrameConfidence({ type: "HUNTING" })).toBe(0);
  });
  it("is green (1) on a found barcode and a captured photo", () => {
    expect(
      getShapedFrameConfidence({
        type: "BARCODE_LOCKED",
        barcode: "1",
        bounds,
      }),
    ).toBe(1);
    expect(
      getShapedFrameConfidence({
        type: "STEP2_REVIEWING",
        barcode: "1",
        ocrText: null,
        imageUri: "f",
      }),
    ).toBe(1);
  });
  it("follows the tracking confidence", () => {
    expect(
      getShapedFrameConfidence({
        type: "BARCODE_TRACKING",
        barcode: "1",
        bounds,
        startedAt: 0,
        progress: 1,
      }),
    ).toBe(1);
  });
});
