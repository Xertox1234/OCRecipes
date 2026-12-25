import { describe, it, expect } from "vitest";

import {
  KIT_HAPTIC_MAP,
  KIT_SPRINGS,
  REDUCED_FADE_MS,
  detentGate,
  resolveKitMotion,
  type KitHaptic,
  type KitSpringName,
} from "../kit-motion";

const NAMES: KitSpringName[] = ["snappy", "settle", "morph", "string"];

describe("KIT_SPRINGS", () => {
  it("names the four springs every kit part uses", () => {
    expect(Object.keys(KIT_SPRINGS).sort()).toEqual([...NAMES].sort());
  });

  // Reanimated 4 fills an omitted mass with 4, which reads as sluggish.
  it.each(NAMES)("%s states damping, stiffness and mass", (name) => {
    const s = KIT_SPRINGS[name];
    expect(s.damping).toEqual(expect.any(Number));
    expect(s.stiffness).toEqual(expect.any(Number));
    expect(s.mass).toEqual(expect.any(Number));
  });

  it("gives the slider line its own quick shiver", () => {
    expect(KIT_SPRINGS.string).toEqual({
      damping: 7,
      stiffness: 900,
      mass: 1,
    });
  });

  it("only the slider line is allowed to bounce", () => {
    // damping ratio = damping / (2 * sqrt(stiffness * mass))
    const ratio = (n: KitSpringName) => {
      const s = KIT_SPRINGS[n];
      return s.damping! / (2 * Math.sqrt(s.stiffness! * s.mass!));
    };
    expect(ratio("string")).toBeLessThan(0.5);
    for (const n of ["snappy", "settle", "morph"] as const) {
      expect(ratio(n)).toBeGreaterThanOrEqual(0.79);
    }
  });
});

describe("resolveKitMotion", () => {
  it("returns the named spring when motion is allowed", () => {
    expect(resolveKitMotion("settle", false)).toEqual({
      kind: "spring",
      config: KIT_SPRINGS.settle,
    });
  });

  it("snaps instantly under Reduce Motion", () => {
    for (const n of NAMES) {
      expect(resolveKitMotion(n, true)).toEqual({
        kind: "timing",
        config: { duration: 0 },
      });
    }
  });

  it("keeps a short cross-fade length for parts that fade instead", () => {
    expect(REDUCED_FADE_MS).toBeGreaterThan(0);
    expect(REDUCED_FADE_MS).toBeLessThanOrEqual(250);
  });
});

describe("KIT_HAPTIC_MAP", () => {
  it("maps every named haptic to a feedback kind", () => {
    const names: KitHaptic[] = [
      "tap",
      "detent",
      "confirm",
      "success",
      "warning",
      "error",
    ];
    for (const n of names) expect(KIT_HAPTIC_MAP[n]).toBeDefined();
    expect(KIT_HAPTIC_MAP.detent).toEqual({ kind: "selection" });
    expect(KIT_HAPTIC_MAP.success).toEqual({
      kind: "notification",
      type: "success",
    });
  });
});

describe("detentGate", () => {
  it("lets the first detent through and blocks one inside the gap", () => {
    const gate = detentGate(40);
    expect(gate(1000)).toBe(true);
    expect(gate(1020)).toBe(false);
    expect(gate(1041)).toBe(true);
  });

  it("measures the gap from the last detent that fired", () => {
    const gate = detentGate(40);
    gate(0);
    gate(30); // blocked, does not reset the clock
    expect(gate(41)).toBe(true);
  });
});
