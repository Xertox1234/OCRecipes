// @vitest-environment jsdom
import React from "react";
import * as Haptics from "expo-haptics";
import { screen, fireEvent, act } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { AccessibilityInfo } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import type { MockInstance } from "vitest";
import {
  lookupCoachBarcode,
  settleCoachBarcode,
} from "@/lib/coach-barcode-scan";
import CoachBarcodeScanScreen from "../CoachBarcodeScanScreen";
import {
  ARM_MS,
  LOST_MS,
  REVEAL_MS,
  READ_MS,
} from "../coach-barcode-pacing-utils";
import {
  BARCODE_HOLD_MS,
  TOO_BIG_LOST_MS,
  UNPLACED_BARCODE_HOLD_MS,
} from "../scan-screen-utils";
import { logger } from "@/lib/logger";

const {
  mockGoBack,
  mockNotification,
  mockImpact,
  mockTakePicture,
  mockPreReadLabel,
  mockDelete,
  aiSharing,
  cameraProps,
  permissionState,
  reticle,
  tips,
} = vi.hoisted(() => ({
  /** What the frame was last told to show. */
  reticle: {
    current: null as {
      phase: { type: string; bounds?: unknown; progress?: number };
      shape?: string;
    } | null,
  },
  mockGoBack: vi.fn(),
  mockNotification: vi.fn(),
  mockImpact: vi.fn(),
  mockTakePicture: vi.fn(),
  mockPreReadLabel: vi.fn(),
  mockDelete: vi.fn(() => Promise.resolve()),
  aiSharing: { current: { allowed: true } as { allowed: boolean } | undefined },
  cameraProps: {
    current: null as {
      barcodeTypes: string[];
      isActive?: boolean;
      enableTorch?: boolean;
      onBarcodesScanned?: (
        results: {
          data: string;
          type: string;
          viewBounds?: { x: number; y: number; width: number; height: number };
        }[],
      ) => void;
    } | null,
  },
  permissionState: {
    current: { status: "granted", canAskAgain: false },
    request: vi.fn(),
  },
  // In-memory stand-in for the feature-tips store: a returning user.
  tips: { seen: true, counts: {} as Record<string, number> },
}));

vi.mock("@/lib/feature-tips-storage", () => ({
  isFeatureTipsReady: () => true,
  onFeatureTipsReady: () => () => {},
  hasSeenTip: () => tips.seen,
  markTipSeen: async () => {
    tips.seen = true;
  },
  shouldShowExampleCard: (key: string) => (tips.counts[key] ?? 3) < 3,
  incrementExampleViewCount: async (key: string) => {
    tips.counts[key] = (tips.counts[key] ?? 0) + 1;
  },
}));

// The hint fades between messages (own tests): shown at once here, so a test
// reads the hint of the moment without moving the clock.
vi.mock("@/camera/components/CoachHint", async () => {
  const { createElement } = await import("react");
  return {
    CoachHint: (p: { message: string; announce?: boolean }) =>
      createElement(
        "span",
        { "data-testid": "hint", "data-announce": String(p.announce) },
        p.message,
      ),
  };
});

// The frame draws in worklets (own tests); here, what this screen tells it.
vi.mock("@/camera/components/ScanReticle", () => ({
  ScanReticle: (p: NonNullable<typeof reticle.current>) => {
    reticle.current = p;
    return null;
  },
}));

// The sheets and the carousel are their own units (own tests). Stubs render
// only while shown, so "opens" is observable here.
vi.mock("@/camera/shell/HelpSheet", async () => {
  const { createElement } = await import("react");
  return {
    HelpSheet: (p: {
      visible: boolean;
      stepTitle: string;
      stepHint: string;
      onShowExample: () => void;
    }) =>
      p.visible
        ? createElement(
            "button",
            { onClick: p.onShowExample },
            `Help: ${p.stepTitle}. ${p.stepHint}`,
          )
        : null,
  };
});
vi.mock("@/camera/shell/ManualBarcodeSheet", async () => {
  const { createElement } = await import("react");
  return {
    ManualBarcodeSheet: (p: {
      visible: boolean;
      allowCaseCodes?: boolean;
      onSubmit: (b: string) => void;
    }) =>
      p.visible
        ? createElement(
            "button",
            { onClick: () => p.onSubmit("0049000028911") },
            `Submit typed barcode, case codes ${String(p.allowCaseCodes)}`,
          )
        : null,
  };
});
vi.mock("@/camera/shell/TipsCarousel", async () => {
  const { createElement } = await import("react");
  return {
    TipsCarousel: (p: { onDone: () => void }) =>
      createElement("button", { onClick: p.onDone }, "Scan now"),
  };
});

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useIsFocused: () => true,
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: mockImpact,
    notification: mockNotification,
    selection: vi.fn(),
    disabled: false,
  }),
}));

vi.mock("@/camera", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return {
    CameraView: forwardRef(function CameraView(
      props: NonNullable<typeof cameraProps.current>,
      ref,
    ) {
      cameraProps.current = props;
      useImperativeHandle(ref, () => ({ takePicture: mockTakePicture }));
      return null;
    }),
    useCameraPermissions: () => ({
      permission: permissionState.current,
      requestPermission: permissionState.request,
    }),
  };
});

vi.mock("@/camera/utils/recognizeTextFromPhoto", () => ({
  recognizeTextFromPhoto: vi.fn(),
}));

vi.mock("@/lib/coach-label-pre-read", () => ({
  preReadLabel: mockPreReadLabel,
}));

vi.mock("expo-file-system/legacy", () => ({ deleteAsync: mockDelete }));

vi.mock("@/lib/coach-barcode-scan", async (orig) => {
  const actual = await orig<typeof import("@/lib/coach-barcode-scan")>();
  return {
    ...actual,
    settleCoachBarcode: vi.fn(),
    lookupCoachBarcode: vi.fn(),
  };
});

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/hooks/useAiSharing", () => ({
  useAiSharing: () => ({ status: aiSharing.current, loading: false }),
}));

type Bounds = { x: number; y: number; width: number; height: number };
// The test window is 375x812, so the frame at rest is x 57.5-317.5, y 326-486.
const IN_FRAME: Bounds = { x: 107, y: 366, width: 160, height: 80 };
const CORNER: Bounds = { x: 10, y: 20, width: 120, height: 60 };
// As big as a barcode that fills the frame, turned on its side.
const SIDEWAYS: Bounds = { x: 137, y: 291, width: 100, height: 230 };
const TOO_BIG: Bounds = { x: 0, y: 300, width: 375, height: 200 };

// One frame holding several codes, in the order the decoder lists them.
const frame = (...codes: [string, Bounds?][]) =>
  act(() =>
    cameraProps.current?.onBarcodesScanned?.(
      codes.map(([data, viewBounds]) => ({ data, type: "ean13", viewBounds })),
    ),
  );
const read = (data: string) => frame([data, IN_FRAME]);

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

/** Open the scanner and let the viewfinder settle. */
function openArmed() {
  const utils = renderComponent(<CoachBarcodeScanScreen />);
  advance(ARM_MS);
  return utils;
}

const LABEL = {
  calories: 120,
  protein: 3,
  carbs: 16,
  fat: 5,
  servingSize: "1 cup (240 ml)",
};

/** Scan `code` and play the barcode step through to the label step. */
function toLabelStep(code: string) {
  openArmed();
  hold(code);
  advance(READ_MS);
  advance(REVEAL_MS);
}

/** Tap the shutter and let the photo and the read settle. */
const shoot = () =>
  act(async () => {
    fireEvent.click(
      screen.getByLabelText("Take a photo of the nutrition label"),
    );
  });

/** The same camera frame every 100 ms for `ms`, first and last included. */
function holdFrames(ms: number, ...codes: [string, Bounds?][]) {
  frame(...codes);
  for (let t = 100; t <= ms; t += 100) {
    advance(100);
    frame(...codes);
  }
}

/** Hold one code in the frame long enough to lock. */
function hold(code: string) {
  holdFrames(BARCODE_HOLD_MS, [code, IN_FRAME]);
}

let announce: MockInstance<typeof AccessibilityInfo.announceForAccessibility>;

describe("CoachBarcodeScanScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    aiSharing.current = { allowed: true };
    tips.seen = true;
    tips.counts = {};
    // Found, and the test label (50 kcal/100 ml) fits it: no front step.
    vi.mocked(lookupCoachBarcode).mockResolvedValue({
      status: "found",
      per100gCalories: 46,
    });
    announce = vi
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => {});
    cameraProps.current = null;
    permissionState.current = { status: "granted", canAskAgain: false };
  });

  afterEach(() => {
    // Send announceTogether's waiting batch: left behind, it would swallow
    // every later test's announcements, and their silence would prove nothing.
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
    announce.mockRestore();
  });

  it("looks for product barcodes only and says what to do", () => {
    renderComponent(<CoachBarcodeScanScreen />);
    expect(cameraProps.current?.barcodeTypes).toEqual([
      "ean13",
      "ean8",
      "upc_a",
      "upc_e",
    ]);
    expect(cameraProps.current?.isActive).toBe(true);
    expect(
      screen.getByText("Line the barcode up inside the frame"),
    ).toBeDefined();
  });

  it("does not read anything while the viewfinder settles", () => {
    renderComponent(<CoachBarcodeScanScreen />);
    frame(["4006381333931", IN_FRAME]);
    advance(ARM_MS - 1);
    frame(["4006381333931", IN_FRAME]);
    expect(screen.queryByText("Hold steady…")).toBeNull();
    expect(settleCoachBarcode).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it("asks the user to hold steady until the code locks", () => {
    openArmed();
    read("4006381333931");
    expect(screen.getByText("Hold steady…")).toBeDefined();
    expect(settleCoachBarcode).not.toHaveBeenCalled();
  });

  it("holds the frame at the lock, shows the digits, then asks for the label", () => {
    openArmed();
    hold("4006381333931");
    expect(mockImpact).toHaveBeenCalledOnce();
    expect(announce).toHaveBeenLastCalledWith("Barcode found");
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
    expect(mockNotification).not.toHaveBeenCalled();

    advance(READ_MS);
    expect(screen.getByText("Got it")).toBeDefined();
    expect(screen.getByText("4006381333931")).toBeDefined();
    // VoiceOver reads the digits one by one, not as one number.
    expect(screen.getByLabelText("4 0 0 6 3 8 1 3 3 3 9 3 1")).toBeDefined();
    expect(mockNotification).toHaveBeenCalledOnce();

    advance(REVEAL_MS);
    expect(screen.getByText("Fit the whole panel in the frame")).toBeDefined();
    expect(screen.getByLabelText("Barcode, done")).toBeDefined();
    expect(
      screen.getByLabelText("Take a photo of the nutrition label"),
    ).toBeDefined();
    // Nothing is handed over until the label step is done.
    expect(settleCoachBarcode).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it("reads the label photo on the phone and hands over both", async () => {
    mockTakePicture.mockResolvedValue({ uri: "file:///label.jpg" });
    mockPreReadLabel.mockResolvedValue(LABEL);
    toLabelStep("4006381333931");

    await shoot();
    expect(mockPreReadLabel).toHaveBeenCalledWith(
      "file:///label.jpg",
      expect.any(Function),
    );
    // The photo never leaves the phone, and is not kept.
    expect(mockDelete).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });
    expect(screen.getByText("Reading the label…")).toBeDefined();
    expect(announce).toHaveBeenCalledWith("Reading the label");
    // The controls stay (so VoiceOver focus does) but do nothing mid-read.
    fireEvent.click(screen.getByLabelText("Skip the label"));
    expect(settleCoachBarcode).not.toHaveBeenCalled();

    advance(READ_MS);
    expect(screen.getByText("Got the label")).toBeDefined();
    expect(
      screen.getByText(
        "Per serving: 120 cal · 3 g protein · 16 g carbs · 5 g fat",
      ),
    ).toBeDefined();
    // VoiceOver hears the numbers, in words.
    expect(announce).toHaveBeenCalledWith(
      "Label read. Per serving: 120 calories, 3 grams protein, 16 grams carbs, 5 grams fat.",
    );
    expect(settleCoachBarcode).not.toHaveBeenCalled();

    advance(REVEAL_MS);
    expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
      code: "4006381333931",
      label: LABEL,
    });
    expect(mockGoBack).toHaveBeenCalledOnce();
    expect(cameraProps.current?.isActive).toBe(false);
  });

  it("looks the product up at the lock", () => {
    openArmed();
    hold("4006381333931");
    expect(lookupCoachBarcode).toHaveBeenCalledExactlyOnceWith("4006381333931");
  });

  describe("the front of the pack", () => {
    async function toLabelRead() {
      mockTakePicture.mockResolvedValue({ uri: "file:///label.jpg" });
      mockPreReadLabel.mockResolvedValue(LABEL);
      toLabelStep("4006381333931");
      await shoot();
      advance(READ_MS);
      advance(REVEAL_MS);
    }

    it("is offered when the barcode found nothing, and its photo is handed over", async () => {
      vi.mocked(lookupCoachBarcode).mockResolvedValue({ status: "unknown" });
      await toLabelRead();
      expect(
        screen.getByText("Fit the front of the package in the frame"),
      ).toBeDefined();
      expect(screen.getByLabelText("Nutrition, done")).toBeDefined();
      expect(settleCoachBarcode).not.toHaveBeenCalled();

      mockTakePicture.mockResolvedValue({ uri: "file:///front.jpg" });
      await act(async () => {
        fireEvent.click(
          screen.getByLabelText("Take a photo of the front of the pack"),
        );
      });
      expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
        code: "4006381333931",
        label: LABEL,
        frontUri: "file:///front.jpg",
      });
      // Handed to the chat to upload: not deleted here.
      expect(mockDelete).not.toHaveBeenCalledWith(
        "file:///front.jpg",
        expect.anything(),
      );
      expect(mockGoBack).toHaveBeenCalledOnce();
    });

    it("is offered when the label doesn't fit the product found", async () => {
      vi.mocked(lookupCoachBarcode).mockResolvedValue({
        status: "found",
        per100gCalories: 400,
      });
      await toLabelRead();
      expect(
        screen.getByText("Fit the front of the package in the frame"),
      ).toBeDefined();
    });

    it("can be skipped, sending the code and label alone", async () => {
      vi.mocked(lookupCoachBarcode).mockResolvedValue({ status: "unknown" });
      await toLabelRead();
      fireEvent.click(screen.getByLabelText("Skip the front of the pack"));
      expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
        code: "4006381333931",
        label: LABEL,
      });
    });

    it("isn't offered when the product was found and the label fits", async () => {
      await toLabelRead();
      expect(
        screen.queryByText("Fit the front of the package in the frame"),
      ).toBeNull();
      expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
        code: "4006381333931",
        label: LABEL,
      });
    });

    it("isn't offered while the lookup is still out", async () => {
      vi.mocked(lookupCoachBarcode).mockReturnValue(new Promise(() => {}));
      await toLabelRead();
      expect(
        screen.queryByText("Fit the front of the package in the frame"),
      ).toBeNull();
      expect(settleCoachBarcode).toHaveBeenCalledOnce();
    });

    it("isn't offered, or looked up for, before AI sharing is known", async () => {
      vi.mocked(lookupCoachBarcode).mockResolvedValue({ status: "unknown" });
      aiSharing.current = undefined;
      await toLabelRead();
      expect(
        screen.queryByText("Fit the front of the package in the frame"),
      ).toBeNull();
      expect(lookupCoachBarcode).not.toHaveBeenCalled();
    });

    it("says so, and offers it again, when the photo can't be taken", async () => {
      vi.mocked(lookupCoachBarcode).mockResolvedValue({ status: "unknown" });
      await toLabelRead();
      mockTakePicture.mockRejectedValue(new Error("camera busy"));
      mockNotification.mockClear();
      await act(async () => {
        fireEvent.click(
          screen.getByLabelText("Take a photo of the front of the pack"),
        );
      });
      expect(screen.getByText("I couldn't take that photo")).toBeDefined();
      expect(mockNotification).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Warning,
      );
      expect(settleCoachBarcode).not.toHaveBeenCalled();
    });

    it("deletes the front photo when the scanner closes while it is taken", async () => {
      vi.mocked(lookupCoachBarcode).mockResolvedValue({ status: "unknown" });
      const { unmount } = renderComponent(<CoachBarcodeScanScreen />);
      advance(ARM_MS);
      hold("4006381333931");
      advance(READ_MS);
      advance(REVEAL_MS);
      mockTakePicture.mockResolvedValue({ uri: "file:///label.jpg" });
      mockPreReadLabel.mockResolvedValue(LABEL);
      await shoot();
      advance(READ_MS);
      advance(REVEAL_MS);
      let resolveShot!: (v: { uri: string }) => void;
      mockTakePicture.mockReturnValue(new Promise((r) => (resolveShot = r)));
      fireEvent.click(
        screen.getByLabelText("Take a photo of the front of the pack"),
      );
      unmount();
      await act(async () => {
        resolveShot({ uri: "file:///front.jpg" });
      });
      expect(mockDelete).toHaveBeenCalledWith("file:///front.jpg", {
        idempotent: true,
      });
    });

    it("isn't offered with AI sharing off: an AI model reads it", async () => {
      vi.mocked(lookupCoachBarcode).mockResolvedValue({ status: "unknown" });
      aiSharing.current = { allowed: false };
      await toLabelRead();
      expect(
        screen.queryByText("Fit the front of the package in the frame"),
      ).toBeNull();
      expect(settleCoachBarcode).toHaveBeenCalledOnce();
    });
  });

  it("offers a retake or a skip when the label can't be read", async () => {
    mockTakePicture.mockResolvedValue({ uri: "file:///label.jpg" });
    mockPreReadLabel.mockResolvedValue(null);
    toLabelStep("4006381333931");
    await shoot();
    advance(READ_MS);
    expect(screen.getByText("I couldn't read that label")).toBeDefined();

    mockPreReadLabel.mockResolvedValue(LABEL);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Retake the label photo"));
    });
    advance(READ_MS);
    advance(REVEAL_MS);
    expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
      code: "4006381333931",
      label: LABEL,
    });
  });

  it("treats a failed photo as an unreadable label", async () => {
    mockTakePicture.mockRejectedValue(new Error("camera busy"));
    toLabelStep("4006381333931");
    await shoot();
    advance(READ_MS);
    expect(screen.getByText("I couldn't read that label")).toBeDefined();
    expect(mockPreReadLabel).not.toHaveBeenCalled();
  });

  it("sends the code alone when the label is skipped", () => {
    toLabelStep("4006381333931");
    fireEvent.click(screen.getByLabelText("Skip the label"));
    expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
      code: "4006381333931",
    });
    expect(mockGoBack).toHaveBeenCalledOnce();
    expect(mockTakePicture).not.toHaveBeenCalled();
  });

  it("takes one photo however fast the shutter is tapped", async () => {
    mockTakePicture.mockResolvedValue({ uri: "file:///label.jpg" });
    mockPreReadLabel.mockResolvedValue(LABEL);
    toLabelStep("4006381333931");
    const shutter = screen.getByLabelText(
      "Take a photo of the nutrition label",
    );
    await act(async () => {
      fireEvent.click(shutter);
      fireEvent.click(shutter);
    });
    expect(mockTakePicture).toHaveBeenCalledOnce();
  });

  it("keeps the pauses with Reduce Motion", async () => {
    vi.mocked(useReducedMotion).mockReturnValue(true);
    openArmed();
    hold("4006381333931");
    advance(READ_MS - 1);
    expect(mockNotification).not.toHaveBeenCalled();
    advance(1);
    expect(mockNotification).toHaveBeenCalledOnce();
    advance(REVEAL_MS);
    mockTakePicture.mockResolvedValue({ uri: "file:///label.jpg" });
    mockPreReadLabel.mockResolvedValue(LABEL);
    await shoot();
    advance(READ_MS);
    advance(REVEAL_MS);
    expect(mockGoBack).toHaveBeenCalledOnce();
  });

  it("counts one read only, however many frames show the barcode", () => {
    toLabelStep("4006381333931");
    hold("012345678905");
    fireEvent.click(screen.getByLabelText("Skip the label"));
    expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
      code: "4006381333931",
    });
  });

  it("starts the hold over when the barcode leaves the frame", () => {
    openArmed();
    holdFrames(BARCODE_HOLD_MS - 100, ["4006381333931", IN_FRAME]);
    advance(LOST_MS);
    expect(
      screen.getByText("Line the barcode up inside the frame"),
    ).toBeDefined();
    read("4006381333931");
    expect(screen.getByText("Hold steady…")).toBeDefined();
  });

  it("never locks a code outside the frame, and says to move it in", () => {
    openArmed();
    holdFrames(3000, ["4006381333931", CORNER]);
    expect(screen.queryByText("Reading the barcode…")).toBeNull();
    expect(screen.getByText("Move the barcode into the frame")).toBeDefined();
    // The hint goes once the code is out of view.
    advance(LOST_MS);
    expect(
      screen.getByText("Line the barcode up inside the frame"),
    ).toBeDefined();
  });

  it("scans a sideways barcode without asking the user to move back", () => {
    openArmed();
    holdFrames(BARCODE_HOLD_MS + 100, ["4006381333931", SIDEWAYS]);
    expect(screen.queryByText("Move back a little")).toBeNull();
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
  });

  it("asks the user to move back when the code is bigger than the frame", () => {
    openArmed();
    holdFrames(3000, ["4006381333931", TOO_BIG]);
    expect(screen.getByText("Move back a little")).toBeDefined();
    // Closer still, the camera cannot read the code: the advice stays a while.
    advance(TOO_BIG_LOST_MS - 1);
    expect(screen.getByText("Move back a little")).toBeDefined();
    advance(1);
    expect(screen.queryByText("Move back a little")).toBeNull();
  });

  it("closes the frame on the held code, and keeps it there once found", () => {
    openArmed();
    expect(reticle.current).toMatchObject({
      phase: { type: "HUNTING" },
      shape: "barcode",
    });
    holdFrames(400, ["4006381333931", IN_FRAME]);
    expect(reticle.current?.phase).toMatchObject({
      type: "BARCODE_TRACKING",
      bounds: IN_FRAME,
      progress: 400 / BARCODE_HOLD_MS,
    });
    advance(100);
    holdFrames(BARCODE_HOLD_MS - 500, ["4006381333931", IN_FRAME]);
    const locked = reticle.current?.phase;
    expect(locked).toMatchObject({ type: "BARCODE_LOCKED", bounds: IN_FRAME });
    advance(READ_MS);
    expect(screen.getByText("Got it")).toBeDefined();
    // The same object: a new one would play the lock's pop again.
    expect(reticle.current?.phase).toBe(locked);
    advance(REVEAL_MS);
    expect(reticle.current).toMatchObject({
      phase: { type: "LABEL_PROMPTED" },
      shape: "label",
    });
  });

  it("starts the hold over when the held code moves out of the frame", () => {
    openArmed();
    holdFrames(BARCODE_HOLD_MS - 100, ["4006381333931", IN_FRAME]);
    frame(["4006381333931", CORNER]);
    frame(["4006381333931", IN_FRAME]);
    advance(100);
    frame(["4006381333931", IN_FRAME]);
    expect(screen.getByText("Hold steady…")).toBeDefined();
  });

  it("holds the framed code whatever else is in view, in any order", () => {
    openArmed();
    frame(["5000112637922", CORNER], ["4006381333931", IN_FRAME]);
    for (let t = 100; t <= BARCODE_HOLD_MS; t += 100) {
      advance(100);
      // A frame that only decoded the other code does not end the hold.
      frame(["5000112637922", CORNER]);
      frame(["5000112637922", CORNER], ["4006381333931", IN_FRAME]);
    }
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
    advance(READ_MS);
    advance(REVEAL_MS);
    fireEvent.click(screen.getByLabelText("Skip the label"));
    expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
      code: "4006381333931",
    });
  });

  it("counts the product code beside a centred code that is not a product barcode", () => {
    openArmed();
    holdFrames(
      BARCODE_HOLD_MS,
      ["https://example.com/p/1", IN_FRAME],
      ["4006381333931", { x: 70, y: 400, width: 100, height: 50 }],
    );
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
  });

  it("still scans, slower, when the phone can't place the code, and reports it", () => {
    openArmed();
    holdFrames(UNPLACED_BARCODE_HOLD_MS - 100, ["4006381333931"]);
    expect(screen.getByText("Hold steady…")).toBeDefined();
    advance(100);
    frame(["4006381333931"]);
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      "[CoachBarcodeScan] locked a barcode with no place on screen",
    );
  });

  it("does not report a code it could place", () => {
    openArmed();
    hold("4006381333931");
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each([
    ["in the frame", { x: 187, y: 406, width: 0, height: 0 }],
    ["in the corner", { x: 0, y: 0, width: 0, height: 0 }],
  ])("treats a box with no size %s as no place", (_, empty) => {
    openArmed();
    holdFrames(UNPLACED_BARCODE_HOLD_MS - 100, ["4006381333931", empty]);
    expect(screen.getByText("Hold steady…")).toBeDefined();
    advance(100);
    frame(["4006381333931", empty]);
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it("scans from anywhere in view with a screen reader on", async () => {
    const reader = vi
      .spyOn(AccessibilityInfo, "isScreenReaderEnabled")
      .mockResolvedValue(true);
    renderComponent(<CoachBarcodeScanScreen />);
    await act(async () => {});
    advance(ARM_MS);
    holdFrames(BARCODE_HOLD_MS, ["4006381333931", CORNER]);
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
    reader.mockRestore();
  });

  it("keeps looking past a code that is not a product barcode", () => {
    openArmed();
    hold("https://example.com/p/1");
    expect(screen.queryByText("Reading the barcode…")).toBeNull();
    hold("4006381333931");
    expect(screen.getByText("Reading the barcode…")).toBeDefined();
  });

  it("closes without a code from the close button", () => {
    renderComponent(<CoachBarcodeScanScreen />);
    fireEvent.click(screen.getByLabelText("Close camera"));
    expect(mockGoBack).toHaveBeenCalledOnce();
    expect(settleCoachBarcode).not.toHaveBeenCalledWith(expect.any(String));
  });

  it("tells the chat it closed, however it went away", () => {
    const { unmount } = renderComponent(<CoachBarcodeScanScreen />);
    unmount();
    expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("asks for the camera the first time", () => {
    permissionState.current = { status: "undetermined", canAskAgain: true };
    renderComponent(<CoachBarcodeScanScreen />);
    expect(permissionState.request).toHaveBeenCalledOnce();
    expect(cameraProps.current).toBeNull();
  });

  it("offers Settings and a way back when the camera was refused", () => {
    permissionState.current = { status: "denied", canAskAgain: false };
    renderComponent(<CoachBarcodeScanScreen />);
    expect(permissionState.request).not.toHaveBeenCalled();
    expect(cameraProps.current).toBeNull();
    expect(
      screen.getByLabelText("Open Settings to enable camera"),
    ).toBeDefined();
    fireEvent.click(screen.getByLabelText("Cancel and go back"));
    expect(mockGoBack).toHaveBeenCalledOnce();
  });

  describe("the main scanner's controls", () => {
    it("turns the flashlight on and off", () => {
      openArmed();
      expect(cameraProps.current?.enableTorch).toBe(false);
      fireEvent.click(screen.getByLabelText("Flashlight"));
      expect(cameraProps.current?.enableTorch).toBe(true);
    });

    it("takes a typed number, without reporting it as unplaced", () => {
      openArmed();
      fireEvent.click(screen.getByLabelText("Type the barcode number"));
      // Case codes (14 digits) cannot be looked up for the Coach.
      fireEvent.click(
        screen.getByText("Submit typed barcode, case codes false"),
      );
      expect(screen.queryByText(/Submit typed barcode/)).toBeNull();
      expect(screen.getByText("Reading the barcode…")).toBeDefined();
      expect(logger.error).not.toHaveBeenCalled();
      expect(lookupCoachBarcode).toHaveBeenCalledExactlyOnceWith(
        "0049000028911",
      );
      advance(READ_MS);
      advance(REVEAL_MS);
      fireEvent.click(screen.getByLabelText("Skip the label"));
      expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
        code: "0049000028911",
      });
    });

    it("offers the keypad on the barcode step only", () => {
      toLabelStep("4006381333931");
      expect(screen.queryByLabelText("Type the barcode number")).toBeNull();
    });

    it("scans another barcode from the ticked Barcode tab", () => {
      toLabelStep("4006381333931");
      fireEvent.click(screen.getByLabelText("Barcode, done"));
      hold("012345678905");
      advance(READ_MS);
      advance(REVEAL_MS);
      fireEvent.click(screen.getByLabelText("Skip the label"));
      expect(settleCoachBarcode).toHaveBeenCalledExactlyOnceWith({
        code: "012345678905",
      });
    });

    it("takes no photo when a tab and the shutter are tapped together", async () => {
      toLabelStep("4006381333931");
      const tab = screen.getByLabelText("Barcode, done");
      const shutter = screen.getByLabelText(
        "Take a photo of the nutrition label",
      );
      await act(async () => {
        tab.click();
        shutter.click();
      });
      expect(mockTakePicture).not.toHaveBeenCalled();
    });

    it("explains the step from the help button, and shows its example", () => {
      toLabelStep("4006381333931");
      fireEvent.click(screen.getByLabelText("Scan help"));
      fireEvent.click(
        screen.getByText(
          "Help: Photo the nutrition label. Fit the whole panel in the frame",
        ),
      );
      expect(screen.queryByText(/^Help:/)).toBeNull();
      expect(screen.getByText("Got it")).toBeDefined();
    });

    it("offers help only on a step that waits for the user", () => {
      openArmed();
      expect(screen.getByLabelText("Scan help")).toBeDefined();
      hold("4006381333931");
      // This step moves on by itself: the scanner would change under the help.
      expect(screen.queryByLabelText("Scan help")).toBeNull();
      advance(READ_MS);
      expect(screen.queryByLabelText("Scan help")).toBeNull();
      advance(REVEAL_MS);
      expect(screen.getByLabelText("Scan help")).toBeDefined();
    });

    it("speaks each step once: the hint while aiming, then the prompts", () => {
      openArmed();
      const hintSpeaks = () =>
        screen.getByTestId("hint").getAttribute("data-announce");
      expect(hintSpeaks()).toBe("true");
      hold("4006381333931");
      advance(READ_MS);
      advance(REVEAL_MS);
      advance(600);
      expect(hintSpeaks()).toBe("false");
      expect(announce).not.toHaveBeenCalledWith(
        expect.stringContaining("step in progress"),
      );
    });

    it("suggests more when nothing has scanned for a while", () => {
      openArmed();
      advance(5200);
      expect(screen.getByText("Try moving back or closer")).toBeDefined();
    });
  });

  describe("never scans behind something covering the camera", () => {
    const expectNoScan = () => {
      hold("4006381333931");
      expect(lookupCoachBarcode).not.toHaveBeenCalled();
    };
    const expectScan = () => {
      hold("4006381333931");
      expect(lookupCoachBarcode).toHaveBeenCalledOnce();
    };

    it("the first-time tips", () => {
      tips.seen = false;
      openArmed();
      expectNoScan();
      fireEvent.click(screen.getByText("Scan now"));
      expectScan();
    });

    it("an example card", () => {
      tips.counts = { barcode: 0 };
      openArmed();
      expect(screen.getByText("Scan the barcode")).toBeDefined();
      expectNoScan();
      fireEvent.click(screen.getByLabelText("Got it"));
      expectScan();
    });

    it("the keypad", () => {
      openArmed();
      fireEvent.click(screen.getByLabelText("Type the barcode number"));
      expectNoScan();
    });

    it("the help sheet", () => {
      openArmed();
      fireEvent.click(screen.getByLabelText("Scan help"));
      expectNoScan();
    });
  });

  it("does not speak the prompt behind the help sheet", () => {
    toLabelStep("4006381333931");
    fireEvent.click(screen.getByLabelText("Scan help"));
    advance(600);
    expect(announce).not.toHaveBeenCalledWith(
      "Now take a photo of the nutrition label, or skip it.",
    );
  });

  it("asks for the label only once its example card is closed", () => {
    tips.counts = { "barcode-nutrition": 0 };
    toLabelStep("4006381333931");
    advance(600);
    const prompt = "Now take a photo of the nutrition label, or skip it.";
    expect(announce).not.toHaveBeenCalledWith(prompt);
    fireEvent.click(screen.getByLabelText("Got it"));
    advance(600);
    expect(announce).toHaveBeenCalledWith(prompt);
  });
});
