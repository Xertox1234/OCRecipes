import {
  ARM_MS,
  INITIAL_PACING,
  LOST_MS,
  REVEAL_MS,
  READ_MS,
  labelSpoken,
  labelSummary,
  getCoachFlowView,
  getReticleStep,
  getStepPrompt,
  pacingReducer,
  toReticlePhase,
  type PacingState,
} from "../coach-barcode-pacing-utils";
import {
  BARCODE_HOLD_MS,
  BARCODE_LOST_MS,
  UNPLACED_BARCODE_HOLD_MS,
} from "../scan-screen-utils";

const CODE = "4006381333931";
const OTHER = "012345678905";

function run(
  events: Parameters<typeof pacingReducer>[1][],
  from: PacingState = INITIAL_PACING,
): PacingState {
  return events.reduce(pacingReducer, from);
}

const BOX = { x: 107, y: 366, width: 160, height: 80 };
const readAt = (at: number, code = CODE, bounds: typeof BOX | null = BOX) => ({
  type: "read" as const,
  code,
  at,
  ...(bounds && { bounds }),
});
/** The code held in the frame from 0 until it locks. */
const HOLD = [readAt(0), readAt(BARCODE_HOLD_MS)];

describe("pacingReducer", () => {
  it("starts arming and ignores reads until armed", () => {
    expect(INITIAL_PACING).toEqual({ phase: "arming" });
    expect(run(HOLD)).toEqual({ phase: "arming" });
    expect(run([{ type: "aim", aim: "outside" }])).toEqual({
      phase: "arming",
    });
  });

  it("hunts once armed, then tracks the first read where it is", () => {
    expect(run([{ type: "armed" }])).toEqual({ phase: "hunting" });
    expect(run([{ type: "armed" }, readAt(5)])).toEqual({
      phase: "tracking",
      code: CODE,
      startedAt: 5,
      progress: 0,
      bounds: BOX,
    });
  });

  it("locks on time held, not on how many frames were read", () => {
    const many = Array.from({ length: 50 }, (_, i) => readAt(i));
    const almost = run([
      { type: "armed" },
      ...many,
      readAt(BARCODE_HOLD_MS - 1),
    ]);
    expect(almost.phase).toBe("tracking");
    expect(pacingReducer(almost, readAt(BARCODE_HOLD_MS))).toEqual({
      phase: "scanning",
      code: CODE,
      bounds: BOX,
    });
  });

  it("follows the code while it is held", () => {
    const moved = { ...BOX, x: 115 };
    expect(
      run([{ type: "armed" }, readAt(0), readAt(400, CODE, moved)]),
    ).toEqual({
      phase: "tracking",
      code: CODE,
      startedAt: 0,
      progress: 0.5,
      bounds: moved,
    });
  });

  it("holds a code with no known place for longer", () => {
    const held = run([
      { type: "armed" },
      readAt(0, CODE, null),
      readAt(BARCODE_HOLD_MS, CODE, null),
    ]);
    expect(held.phase).toBe("tracking");
    expect(
      pacingReducer(held, readAt(UNPLACED_BARCODE_HOLD_MS, CODE, null)),
    ).toEqual({ phase: "scanning", code: CODE });
  });

  it("starts the hold again when the code first gets a place", () => {
    const placed = run([
      { type: "armed" },
      readAt(0, CODE, null),
      readAt(BARCODE_HOLD_MS + 1),
    ]);
    expect(placed).toMatchObject({
      phase: "tracking",
      startedAt: BARCODE_HOLD_MS + 1,
      bounds: BOX,
    });
  });

  it("keeps the last place through a read without one", () => {
    expect(
      run([{ type: "armed" }, readAt(0), readAt(400, CODE, null)]),
    ).toMatchObject({ phase: "tracking", startedAt: 0, bounds: BOX });
  });

  it("starts over when a different code shows up mid-hold", () => {
    expect(
      run([{ type: "armed" }, readAt(0), readAt(400, OTHER)]),
    ).toMatchObject({ phase: "tracking", code: OTHER, startedAt: 400 });
  });

  it("goes back to hunting when the barcode leaves the frame", () => {
    expect(run([{ type: "armed" }, readAt(0), { type: "lost" }])).toEqual({
      phase: "hunting",
    });
  });

  it("ends the hold and says how to aim while a code is out of the frame", () => {
    const aiming = run([
      { type: "armed" },
      readAt(0),
      { type: "aim", aim: "outside" },
    ]);
    expect(aiming).toEqual({ phase: "hunting", aim: "outside" });
    // The same aim again changes nothing, so nothing re-renders.
    expect(pacingReducer(aiming, { type: "aim", aim: "outside" })).toBe(aiming);
    expect(pacingReducer(aiming, { type: "lost" })).toEqual({
      phase: "hunting",
    });
  });

  it("ignores reads, aims and losses once it has locked", () => {
    const locked = run([{ type: "armed" }, ...HOLD]);
    expect(
      run(
        [
          readAt(5000, OTHER),
          { type: "aim", aim: "too-big" },
          { type: "lost" },
        ],
        locked,
      ),
    ).toEqual(locked);
  });

  it("reveals the digits after a pause, then asks for the label", () => {
    const locked = run([{ type: "armed" }, ...HOLD]);
    const found = pacingReducer(locked, { type: "shown" });
    // The frame stays on the code while its digits show.
    expect(found).toEqual({ phase: "found", code: CODE, bounds: BOX });
    expect(pacingReducer(found, { type: "revealed" })).toEqual({
      phase: "label",
      code: CODE,
    });
  });

  it("ignores timer events that arrive in the wrong phase", () => {
    expect(run([{ type: "shown" }, { type: "revealed" }])).toEqual({
      phase: "arming",
    });
    const hunting = run([{ type: "armed" }]);
    expect(run([{ type: "armed" }, { type: "shown" }], hunting)).toEqual(
      hunting,
    );
  });
});

describe("pacingReducer: the label step", () => {
  const LABEL = {
    calories: 120,
    protein: 3,
    carbs: 16,
    fat: 5,
    servingSize: "1 cup (240 ml)",
  };
  const atLabel: PacingState = { phase: "label", code: CODE };

  it("reads the photo through a pause, then shows what it read", () => {
    const reading = pacingReducer(atLabel, { type: "shutter" });
    expect(reading).toEqual({ phase: "reading", code: CODE, shown: false });
    // A fast read still waits for the pause, and the pause for the read.
    const read = pacingReducer(reading, { type: "labelRead", label: LABEL });
    expect(read).toMatchObject({ phase: "reading" });
    const shown = pacingReducer(read, { type: "shown" });
    expect(shown).toEqual({ phase: "labelFound", code: CODE, label: LABEL });
    expect(
      run([{ type: "shown" }, { type: "labelRead", label: LABEL }], reading),
    ).toEqual(shown);
    expect(pacingReducer(shown, { type: "revealed" })).toEqual({
      phase: "done",
      code: CODE,
      label: LABEL,
    });
  });

  it("offers a retake when the label could not be read", () => {
    const failed = run(
      [
        { type: "shutter" },
        { type: "labelRead", label: null },
        { type: "shown" },
      ],
      atLabel,
    );
    expect(failed).toEqual({ phase: "unreadable", code: CODE });
    expect(pacingReducer(failed, { type: "shutter" })).toEqual({
      phase: "reading",
      code: CODE,
      shown: false,
    });
  });

  it("sends the code alone when the label is skipped", () => {
    expect(pacingReducer(atLabel, { type: "skip" })).toEqual({
      phase: "done",
      code: CODE,
    });
    expect(
      pacingReducer({ phase: "unreadable", code: CODE }, { type: "skip" }),
    ).toEqual({ phase: "done", code: CODE });
  });

  it("ignores the shutter and skip outside the label step", () => {
    const reading = pacingReducer(atLabel, { type: "shutter" });
    expect(run([{ type: "shutter" }, { type: "skip" }], reading)).toEqual(
      reading,
    );
    const hunting: PacingState = { phase: "hunting" };
    expect(run([{ type: "shutter" }, { type: "skip" }], hunting)).toEqual(
      hunting,
    );
  });

  it("ignores a label result that arrives outside a read", () => {
    expect(pacingReducer(atLabel, { type: "labelRead", label: LABEL })).toEqual(
      atLabel,
    );
  });
});

describe("pacingReducer: the front-of-pack step", () => {
  const LABEL = {
    calories: 120,
    protein: 3,
    carbs: 16,
    fat: 5,
    servingSize: "1 cup (240 ml)",
  };
  const shown: PacingState = { phase: "labelFound", code: CODE, label: LABEL };
  const atFront: PacingState = { phase: "front", code: CODE, label: LABEL };

  it("asks for the front after the label only when told it is needed", () => {
    expect(pacingReducer(shown, { type: "revealed", front: true })).toEqual(
      atFront,
    );
    expect(pacingReducer(shown, { type: "revealed" })).toEqual({
      phase: "done",
      code: CODE,
      label: LABEL,
    });
  });

  it("hands over the front photo with the code and label", () => {
    const shooting = pacingReducer(atFront, { type: "shutter" });
    expect(shooting).toEqual({ phase: "frontShot", code: CODE, label: LABEL });
    expect(
      pacingReducer(shooting, { type: "frontTaken", uri: "file:///f.jpg" }),
    ).toEqual({
      phase: "done",
      code: CODE,
      label: LABEL,
      frontUri: "file:///f.jpg",
    });
  });

  it("goes back to the front step when the photo could not be taken", () => {
    const shooting = pacingReducer(atFront, { type: "shutter" });
    expect(pacingReducer(shooting, { type: "frontTaken", uri: null })).toEqual({
      ...atFront,
      retry: true,
    });
  });

  it("sends the code and label alone when the front is skipped", () => {
    expect(pacingReducer(atFront, { type: "skip" })).toEqual({
      phase: "done",
      code: CODE,
      label: LABEL,
    });
  });

  it("ignores a photo that arrives outside the front step", () => {
    expect(
      pacingReducer(atFront, { type: "frontTaken", uri: "file:///f.jpg" }),
    ).toEqual(atFront);
  });
});

describe("labelSummary / labelSpoken", () => {
  const noisy = {
    calories: 123.456,
    protein: 3.333,
    carbs: 16,
    fat: 0.05,
    servingSize: "1 bar",
  };
  it("rounds to one decimal and says it is per serving", () => {
    expect(labelSummary(noisy)).toBe(
      "Per serving: 123.5 cal · 3.3 g protein · 16 g carbs · 0.1 g fat",
    );
    expect(labelSpoken(noisy)).toBe(
      "Per serving: 123.5 calories, 3.3 grams protein, 16 grams carbs, 0.1 grams fat.",
    );
  });
});

const LABEL_READ = {
  calories: 120,
  protein: 3,
  carbs: 16,
  fat: 5,
  servingSize: "1 cup (240 ml)",
};
const AT = {
  tracking: { phase: "tracking", code: CODE, startedAt: 0, progress: 0.5 },
  scanning: { phase: "scanning", code: CODE, bounds: BOX },
  found: { phase: "found", code: CODE, bounds: BOX },
  label: { phase: "label", code: CODE },
  reading: { phase: "reading", code: CODE, shown: false },
  unreadable: { phase: "unreadable", code: CODE },
  labelFound: { phase: "labelFound", code: CODE, label: LABEL_READ },
  front: { phase: "front", code: CODE, label: LABEL_READ },
  frontShot: { phase: "frontShot", code: CODE, label: LABEL_READ },
} satisfies Record<string, PacingState>;

describe("pacingReducer: a typed number", () => {
  it("is found without a hold, and is marked as typed", () => {
    const typed = { type: "typed", code: CODE } as const;
    const locked = { phase: "scanning", code: CODE, typed: true };
    expect(run([typed])).toEqual(locked);
    expect(run([{ type: "armed" }, typed])).toEqual(locked);
    expect(run([{ type: "armed" }, readAt(0, OTHER), typed])).toEqual(locked);
  });

  it("is ignored once a barcode has locked", () => {
    expect(pacingReducer(AT.label, { type: "typed", code: OTHER })).toBe(
      AT.label,
    );
  });
});

describe("pacingReducer: going back a step", () => {
  it.each([AT.label, AT.unreadable, AT.front])(
    "scans the barcode again from $phase, dropping what was read",
    (from) => {
      expect(pacingReducer(from, { type: "redo", step: "barcode" })).toEqual({
        phase: "hunting",
      });
    },
  );

  it("photographs the label again from the front step only", () => {
    const redo = { type: "redo", step: "nutrition" } as const;
    expect(pacingReducer(AT.front, redo)).toEqual(AT.label);
    expect(pacingReducer(AT.label, redo)).toBe(AT.label);
  });

  it("does nothing while a photo is taken or read", () => {
    for (const busy of [AT.reading, AT.frontShot, AT.found]) {
      expect(pacingReducer(busy, { type: "redo", step: "barcode" })).toBe(busy);
    }
  });
});

describe("getCoachFlowView", () => {
  const tabs = (state: PacingState) =>
    getCoachFlowView(state).tabs.map((t) => [t.state, t.tappable]);

  it("shows the main scanner's three steps, the front only if needed", () => {
    const view = getCoachFlowView({ phase: "hunting" });
    expect(view.tabs.map((t) => t.label)).toEqual([
      "Barcode",
      "Nutrition",
      "Front",
    ]);
    expect(view.tabs[2].sublabel).toBe("if needed");
    expect(view).toMatchObject({
      frame: "barcode",
      hint: "Line the barcode up inside the frame",
      note: null,
      showShutter: false,
      showSkip: false,
      exampleKey: "barcode",
    });
  });

  it("moves the active step along, and lets a finished one be redone", () => {
    expect(tabs(AT.found)).toEqual([
      ["active", false],
      ["upcoming", false],
      ["upcoming", false],
    ]);
    expect(tabs(AT.label)).toEqual([
      ["done", true],
      ["active", false],
      ["upcoming", false],
    ]);
    expect(tabs(AT.front)).toEqual([
      ["done", true],
      ["done", true],
      ["active", false],
    ]);
    // Nothing can be redone while a photo is taken or read.
    expect(tabs(AT.reading)[0]).toEqual(["done", false]);
    expect(tabs(AT.frontShot)[1]).toEqual(["done", false]);
  });

  it("never ticks a step that was skipped", () => {
    expect(tabs({ phase: "done", code: CODE }).map(([s]) => s)).toEqual([
      "done",
      "upcoming",
      "upcoming",
    ]);
  });

  it("keeps the shutter and skip through a photo and its read", () => {
    for (const state of [
      AT.label,
      AT.reading,
      AT.unreadable,
      AT.front,
      AT.frontShot,
    ]) {
      expect(getCoachFlowView(state)).toMatchObject({
        showShutter: true,
        showSkip: true,
      });
    }
    expect(getCoachFlowView(AT.labelFound).showShutter).toBe(false);
  });

  it("offers an example card only on a step waiting for the user", () => {
    expect(getCoachFlowView(AT.label).exampleKey).toBe("barcode-nutrition");
    expect(getCoachFlowView(AT.front).exampleKey).toBe("barcode-front");
    expect(getCoachFlowView(AT.found).exampleKey).toBeNull();
    expect(getCoachFlowView(AT.reading).exampleKey).toBeNull();
  });

  it("says what was read, and that the label photo stays on the phone", () => {
    expect(getCoachFlowView(AT.found)).toMatchObject({
      hint: "Got it",
      note: CODE,
    });
    expect(getCoachFlowView(AT.label)).toMatchObject({
      frame: "label",
      hint: "Fit the whole panel in the frame",
      note: "Read on your phone. The photo isn't sent.",
    });
    expect(getCoachFlowView(AT.reading).note).toBe(
      "Read on your phone. The photo isn't sent.",
    );
    expect(getCoachFlowView(AT.unreadable).hint).toBe(
      "I couldn't read that label",
    );
    expect(getCoachFlowView(AT.labelFound)).toMatchObject({
      hint: "Got the label",
      note: "Per serving: 120 cal · 3 g protein · 16 g carbs · 5 g fat",
    });
  });

  it("says what the front photo is for", () => {
    const { note, frame } = getCoachFlowView(AT.front);
    expect(frame).toBe("front");
    expect(note).toMatch(/name/i);
    expect(note).toMatch(/allerg/i);
    // Also offered when the product was found but the label didn't fit it.
    expect(note).not.toMatch(/don't have a name/i);
    expect(getCoachFlowView({ ...AT.front, retry: true }).hint).toBe(
      "I couldn't take that photo",
    );
  });
});

describe("the frame", () => {
  it("closes on the held code and stays on it once found", () => {
    expect(toReticlePhase(getReticleStep(AT.tracking), BOX, 0.5)).toMatchObject(
      { type: "BARCODE_TRACKING", bounds: BOX, progress: 0.5 },
    );
    expect(getReticleStep(AT.scanning)).toBe("BARCODE_LOCKED");
    // The same step, so the lock's pop does not play twice.
    expect(getReticleStep(AT.found)).toBe(getReticleStep(AT.scanning));
  });

  it("rests when a code has no place on screen", () => {
    expect(toReticlePhase("BARCODE_LOCKED", undefined, 0)).toMatchObject({
      bounds: { x: 0, y: 0, width: 0, height: 0 },
    });
  });

  it("is white while a photo is wanted and green once it is in", () => {
    expect(getReticleStep(AT.label)).toBe("LABEL_PROMPTED");
    expect(getReticleStep(AT.labelFound)).toBe("STEP2_REVIEWING");
    expect(getReticleStep(AT.front)).toBe("STEP2_CONFIRMED");
    expect(
      getReticleStep({
        phase: "done",
        code: CODE,
        label: LABEL_READ,
        frontUri: "file:///f.jpg",
      }),
    ).toBe("STEP3_REVIEWING");
  });
});

describe("getStepPrompt", () => {
  it("speaks only on the steps that wait for a photo", () => {
    expect(getStepPrompt(AT.label)).toMatch(/nutrition label, or skip/);
    expect(getStepPrompt(AT.unreadable)).toMatch(/Retake/);
    expect(getStepPrompt(AT.front)).toMatch(/allergy statement/);
    expect(getStepPrompt({ ...AT.front, retry: true })).toMatch(/Try again/);
    expect(getStepPrompt(AT.reading)).toBeNull();
    expect(getStepPrompt({ phase: "hunting" })).toBeNull();
  });
});

describe("timings", () => {
  it("paces the scan so it is seen, without dragging", () => {
    expect(ARM_MS).toBeGreaterThanOrEqual(500);
    expect(READ_MS).toBeGreaterThanOrEqual(800);
    expect(REVEAL_MS).toBeGreaterThanOrEqual(500);
    expect(ARM_MS + READ_MS + REVEAL_MS).toBeLessThanOrEqual(3000);
    // As patient with a missed frame as the main scanner.
    expect(LOST_MS).toBe(BARCODE_LOST_MS);
  });
});
