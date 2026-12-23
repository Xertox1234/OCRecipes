// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { renderComponent } from "../../../test/utils/render-component";

import ScanScreen from "../ScanScreen";
import { useReducedMotion } from "../../../test/mocks/react-native-reanimated";
import { useBarcodeScannerOutput } from "react-native-vision-camera-barcode-scanner";
import * as Haptics from "expo-haptics";
import { AccessibilityInfo, Alert } from "react-native";
import { uploadPhotoForAnalysis } from "@/lib/photo-upload";
import { parseFrontLabelFromOCR } from "@/lib/front-label-ocr-parser";
import { ApiError } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";

vi.mock("@/hooks/useFeatureTip", () => ({
  useMarkFeatureUsed: (feature: string) => mockMarkFeatureUsed(feature),
}));
const mockMarkFeatureUsed = vi.hoisted(() => vi.fn());

const {
  mockGoBack,
  mockCanGoBack,
  mockNavigate,
  mockReset,
  mockReplace,
  mockNavigationObject,
  mockRouteParams,
  mockPermissionStatus,
  mockShortcutToSessionComplete,
  mockSessionCompleteOcrText,
  mockFeatures,
  mockRefreshScanCount,
  mockApiRequest,
  mockCapturePhotoToFile,
  mockRecognizeText,
  mockIsFocused,
  mockDeleteAsync,
  mockToastError,
  capturedPressProps,
} = vi.hoisted(() => {
  const mockGoBack = vi.fn();
  const mockCanGoBack = vi.fn();
  const mockNavigate = vi.fn();
  const mockReset = vi.fn();
  const mockReplace = vi.fn();
  return {
    mockReplace,
    mockGoBack,
    mockCanGoBack,
    mockNavigate,
    mockReset,
    // A stable object identity across renders — the real useNavigation() from
    // React Navigation returns a memoized object, and the session-complete
    // navigate effect depends on `navigation` itself (not just `.navigate`).
    // A fresh object literal per useNavigation() call (the original shape of
    // this mock) would make that dependency "change" every render and re-fire
    // the effect, canceling its own setTimeout via cleanup before it elapses.
    mockNavigationObject: {
      navigate: mockNavigate,
      goBack: mockGoBack,
      canGoBack: mockCanGoBack,
      reset: mockReset,
      replace: mockReplace,
      isFocused: (): boolean => true,
    },
    mockRouteParams: {
      value: undefined as
        | {
            mode?: "label" | "front-label" | "smart";
            lockedBarcode?: string;
            verifyBarcode?: string;
            returnAfterLog?: boolean;
            intent?: string;
          }
        | undefined,
    },
    mockPermissionStatus: {
      value: "granted" as "granted" | "denied" | "undetermined",
    },
    // Set to true only by the post-log-success tests: shortcuts the very first
    // CAMERA_READY dispatch straight to SESSION_COMPLETE so handleConfirmLog's
    // confirm-card precondition can be reached without driving the full
    // barcode-lock → ProductChip "Confirm product" flow (which has its own
    // dedicated coverage in scan-phase-reducer.test.ts / ProductChip.test.tsx).
    mockShortcutToSessionComplete: { value: false },
    // Only read when mockShortcutToSessionComplete is true. `undefined` (the
    // default) reproduces a barcode-only session — the shortcut SESSION_COMPLETE
    // object omits the `ocrText` key entirely, same as the real reducer's
    // BARCODE_LOCKED→CONFIRM_PRODUCT branch (scan-phase-reducer.ts:47).
    mockSessionCompleteOcrText: { value: undefined as string | undefined },
    // Mutable so a test can grant a gated feature (e.g. receiptScanner) to
    // reach a smart-classification route that would otherwise resolve to
    // "blocked" — default `{}` matches every existing test's assumption of
    // no premium features.
    mockFeatures: { value: {} as Record<string, boolean> },
    // Stable across renders (unlike a fresh vi.fn() per usePremiumContext()
    // call) — mirrors the real PremiumContext, which memoizes refreshScanCount
    // via useCallback. The session-complete navigate effect depends on this
    // function reference; an unstable mock would re-fire the effect on every
    // render and cancel its own setTimeout via cleanup before it ever elapses.
    mockRefreshScanCount: vi.fn(),
    mockApiRequest: vi.fn(),
    // ONE stable fn, not a fresh `vi.fn()` per usePhotoOutput() call:
    // CameraView's useImperativeHandle has no dep array, so it recaptures
    // photoOutput on every render. A per-render capture fn makes takePicture()
    // resolve against whichever instance the last commit produced, and any
    // shutter test then fails on `Alert.alert("Capture failed")` instead of on
    // the behaviour under test.
    mockCapturePhotoToFile: vi.fn(),
    mockRecognizeText: vi.fn(),
    // Mutable so individual tests can simulate the screen losing focus
    // (blur) without a real navigation transition — default true matches
    // every existing test's assumption of a focused screen.
    mockIsFocused: { value: true },
    mockDeleteAsync: vi.fn().mockResolvedValue(undefined),
    mockToastError: vi.fn(),
    // Keyed by accessibilityLabel — see the react-native mock override below.
    capturedPressProps: {} as Record<string, Record<string, unknown>>,
  };
});

// react-native-confetti-cannon ships Flow/JSX source that Vite's transform
// cannot parse under jsdom (same class of problem as the native-only camera
// modules below) — stub it out. ScanScreen only renders it conditionally on
// `showConfetti`, so this mount test never needs its real behavior.
// Records CameraShell's feedHeld prop on every render (the real shell still renders).
const mockFeedHeld = vi.hoisted(() => ({ values: [] as boolean[] }));
vi.mock("@/camera/shell/CameraShell", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/camera/shell/CameraShell")>();
  return {
    ...actual,
    CameraShell: (props: Parameters<typeof actual.CameraShell>[0]) => {
      mockFeedHeld.values.push(props.feedHeld === true);
      return actual.CameraShell(props);
    },
  };
});
vi.mock("react-native-confetti-cannon", () => ({
  default: () => null,
}));
vi.mock("react-native-vision-camera", () => ({
  Camera: vi.fn(() => React.createElement("div", { "data-testid": "camera" })),
  useCameraDevice: vi.fn(() => ({ id: "back", position: "back" })),
  usePhotoOutput: vi.fn(() => ({
    capturePhotoToFile: mockCapturePhotoToFile,
  })),
}));
// The package is ALSO aliased to test/mocks/ in vitest.config.mts (it calls
// requireNativeModule() at module scope). That alias and this vi.mock compose —
// vi.mock replaces whatever the resolver returns — so the shutter tests below
// can drive real OCR text through recognizeTextFromPhoto. Same pattern as
// client/camera/utils/__tests__/recognizeTextFromPhoto.test.ts.
vi.mock("@infinitered/react-native-mlkit-text-recognition", () => ({
  recognizeText: mockRecognizeText,
}));
vi.mock("react-native-vision-camera-barcode-scanner", () => ({
  // A 1280x720 buffer: the test's pixel box lands mid-screen.
  useBarcodeScannerOutput: vi.fn(() => ({
    currentResolution: { width: 1280, height: 720 },
    outputOrientation: "up",
  })),
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  useTapGesture: () => ({}),
  usePinchGesture: () => ({}),
  useSimultaneousGestures: () => ({}),
}));
vi.mock("@/camera/hooks/useCameraPermissions", () => ({
  useCameraPermissions: () => ({
    permission: { status: mockPermissionStatus.value },
    requestPermission: vi.fn(),
  }),
}));
// A bare factory (not `importOriginal`) — ScanScreen only consumes
// useNavigation/useIsFocused/useRoute as values plus the type-only RouteProp
// (erased at runtime), so no other real export is needed. History: before
// #1214 inlined @react-navigation/* in vitest.config.mts (server.deps.inline),
// `importOriginal` failed here with `SyntaxError: Unexpected token 'typeof'`
// from deep inside native's transitive graph; the real package now loads under
// jsdom, but the bare factory stays because nothing more is needed.
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => mockNavigationObject,
  useIsFocused: () => mockIsFocused.value,
  useRoute: () => ({ params: mockRouteParams.value }),
}));
// ScanScreen deletes abandoned capture files on reset/unmount — the real
// module hits a native module at import time under jsdom.
vi.mock("expo-file-system/legacy", () => ({
  deleteAsync: mockDeleteAsync,
}));
const mockPremiumCamera = vi.hoisted(() => ({
  value: { isPremium: true, remainingScans: null as number | null },
}));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumCamera: () => mockPremiumCamera.value,
}));
vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({
    refreshScanCount: mockRefreshScanCount,
    features: mockFeatures.value,
  }),
}));
// @/lib/photo-upload transitively imports expo-file-system, a native module
// that throws on import under jsdom (no test mock exists for it anywhere in
// the repo yet — no prior test renders a component that reaches this import).
// ScanScreen only references uploadPhotoForAnalysis by identity at module
// scope (it's called inside onShutterPress, not during render), so a stub is
// sufficient for this mount-only test.
vi.mock("@/lib/photo-upload", () => ({
  uploadPhotoForAnalysis: vi.fn(),
}));
// UpgradeModal pulls in @/lib/iap, which does a runtime `require("./mock-iap")`
// that Vite's ESM module graph can't resolve under jsdom. UpgradeModal has its
// own dedicated tests (UpgradeModal.test.ts, UpgradeModal.a11y.test.tsx) — it's
// a separate unit boundary, same as ProductChip — so a stub is appropriate here.
// The stub renders a close control while visible so a test can drive onClose.
vi.mock("@/components/UpgradeModal", async () => {
  const { createElement } = await import("react");
  return {
    UpgradeModal: ({
      visible,
      onClose,
    }: {
      visible: boolean;
      onClose: () => void;
    }) =>
      visible
        ? createElement("button", {
            "aria-label": "Close upgrade prompt",
            onClick: onClose,
          })
        : null,
  };
});
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: mockToastError }),
}));
// Only handleConfirmLog (post-log-success close) reaches apiRequest; the
// other two safe-back-navigation call sites never touch the network.
vi.mock("@/lib/query-client", () => ({
  apiRequest: mockApiRequest,
  resolveImageUrl: (url: string | null | undefined) => url ?? null,
}));
// Wraps the real helper so the key-level assertions below still see the
// actual invalidations, while the log path's use of the shared helper is
// observable (arch audit L1: a hand-copied key list skips future keys).
const mockInvalidateFoodLog = vi.hoisted(() => vi.fn());
vi.mock("@/lib/food-log-invalidation", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/food-log-invalidation")>();
  mockInvalidateFoodLog.mockImplementation(actual.invalidateFoodLogQueries);
  return { invalidateFoodLogQueries: mockInvalidateFoodLog };
});
// Delegates to the real reducer for every action except the shortcut used by
// the post-log-success tests below — scan-phase-reducer.test.ts already
// covers the reducer's real transition logic directly, so this file doesn't
// need to re-derive the barcode-lock → confirm state machine to reach
// SESSION_COMPLETE.
vi.mock("@/camera/reducers/scan-phase-reducer", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/camera/reducers/scan-phase-reducer")
    >();
  return {
    scanPhaseReducer: (
      state: Parameters<typeof actual.scanPhaseReducer>[0],
      action: Parameters<typeof actual.scanPhaseReducer>[1],
    ) => {
      if (
        mockShortcutToSessionComplete.value &&
        action.type === "CAMERA_READY"
      ) {
        return mockSessionCompleteOcrText.value === undefined
          ? { type: "SESSION_COMPLETE" as const, barcode: "0000000000000" }
          : {
              type: "SESSION_COMPLETE" as const,
              barcode: "0000000000000",
              nutritionImageUri: "file:///nutrition-label.jpg",
              ocrText: mockSessionCompleteOcrText.value,
            };
      }
      return actual.scanPhaseReducer(state, action);
    },
  };
});
// Captures the raw props (style/hitSlop) each labeled Pressable/TouchableOpacity
// receives, keyed by accessibilityLabel, for the P2-2026-09-23 touch-target
// tests below — the shared react-native mock's Pressable drops `style` before
// rendering to the DOM (test/mocks/react-native.ts), so asserting on the
// rendered node can't see it. Forwards to the real (mocked) component
// afterwards, so every other test in this file renders unaffected.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const capture = (Component: React.ComponentType<Record<string, unknown>>) => {
    const Capturing = React.forwardRef<unknown, Record<string, unknown>>(
      (props, ref) => {
        const label = props.accessibilityLabel as string | undefined;
        if (label) capturedPressProps[label] = props;
        // Plain Views are captured by testID: their style is often an ARRAY,
        // which the shared mock passes to the DOM unflattened (and dropped).
        const testID = props.testID as string | undefined;
        if (testID) capturedPressProps[`view:${testID}`] = props;
        return React.createElement(Component, { ...props, ref });
      },
    );
    Capturing.displayName = `Capturing(${Component.displayName ?? "Component"})`;
    return Capturing;
  };
  return {
    ...actual,
    Pressable: capture(actual.Pressable),
    TouchableOpacity: capture(actual.TouchableOpacity),
    View: capture(actual.View),
  };
});

// The retired auto-classify ("smart") photo path. Plain Scan is now the guided
// barcode flow, whose step 1 has no shutter; the generic flow with an intent
// ScanScreen doesn't recognise still auto-classifies the photo (isScanIntent
// ignores it), so these tests reach that path the one way it is still reached.
const UNKNOWN_INTENT = "unknown-intent";

beforeEach(() => {
  vi.clearAllMocks();
  mockCanGoBack.mockReturnValue(true);
  mockRouteParams.value = undefined;
  mockPermissionStatus.value = "granted";
  mockShortcutToSessionComplete.value = false;
  mockSessionCompleteOcrText.value = undefined;
  mockFeatures.value = {};
  mockIsFocused.value = true;
  mockNavigationObject.isFocused = () => true;
  // Re-seeded every test (clearAllMocks wipes history, not implementations, so
  // a per-test override would otherwise leak into the next test in this file).
  mockCapturePhotoToFile.mockResolvedValue({ filePath: "/label.jpg" });
  mockRecognizeText.mockResolvedValue({ text: "", blocks: [] });
  mockDeleteAsync.mockResolvedValue(undefined);
  mockApiRequest.mockImplementation(async (_method: string, url: string) => {
    if (url.startsWith("/api/nutrition/barcode/")) {
      return {
        json: async () => ({ productName: "Test Product", calories: 120 }),
      } as Response;
    }
    return { json: async () => ({}) } as Response;
  });
});

/**
 * Runs `read` as camera frame `i`, 200 ms after the one before: a barcode
 * locks by how long it is held, so seven frames (1.2 s) are enough.
 */
function atFrame(i: number, read: () => void) {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000 + i * 200);
  read();
  now.mockRestore();
}

describe("ScanScreen — mounts with the new auto-advance/gesture wiring", () => {
  // Step 1 of the guided barcode flow scans by itself: no shutter at all.
  it("renders the barcode step with no shutter and no crash", () => {
    renderComponent(<ScanScreen />);
    expect(screen.queryByLabelText("Take photo")).toBeNull();
    expect(screen.getByLabelText("Type the barcode number")).toBeTruthy();
  });

  it("renders a live shutter in the generic flow", () => {
    mockRouteParams.value = { intent: "log" };
    renderComponent(<ScanScreen />);
    expect(screen.getByLabelText("Take photo")).toBeTruthy();
  });
});

describe("ScanScreen — safe back navigation", () => {
  describe("permission-denied — Cancel and go back", () => {
    beforeEach(() => {
      mockPermissionStatus.value = "denied";
    });

    it("goes back normally when a back stack exists", () => {
      mockCanGoBack.mockReturnValue(true);

      renderComponent(<ScanScreen />);
      fireEvent.click(screen.getByLabelText("Cancel and go back"));

      expect(mockGoBack).toHaveBeenCalledOnce();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockReset).not.toHaveBeenCalled();
    });

    it("falls back to Main when there is no back stack", () => {
      mockCanGoBack.mockReturnValue(false);

      renderComponent(<ScanScreen />);
      fireEvent.click(screen.getByLabelText("Cancel and go back"));

      expect(mockGoBack).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockReset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: "Main" }],
      });
    });
  });

  // Camera audit 2026-11-21 L1: before the system prompt is answered the gate
  // offered only "Allow Camera" — a headerless full-screen modal with no way
  // out for a user who doesn't want to grant access yet.
  describe("permission-undetermined — Cancel and go back", () => {
    beforeEach(() => {
      mockPermissionStatus.value = "undetermined";
    });

    it("offers Cancel, which leaves Scan", () => {
      mockCanGoBack.mockReturnValue(true);

      renderComponent(<ScanScreen />);
      expect(screen.getByLabelText("Allow camera access")).toBeTruthy();
      fireEvent.click(screen.getByLabelText("Cancel and go back"));

      expect(mockGoBack).toHaveBeenCalledOnce();
    });
  });

  describe("Close camera (top overlay)", () => {
    it("goes back normally when a back stack exists", () => {
      mockCanGoBack.mockReturnValue(true);

      renderComponent(<ScanScreen />);
      fireEvent.click(screen.getByLabelText("Close camera"));

      expect(mockGoBack).toHaveBeenCalledOnce();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockReset).not.toHaveBeenCalled();
    });

    it("falls back to Main when there is no back stack", () => {
      mockCanGoBack.mockReturnValue(false);

      renderComponent(<ScanScreen />);
      fireEvent.click(screen.getByLabelText("Close camera"));

      expect(mockGoBack).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockReset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: "Main" }],
      });
    });
  });

  describe("post-log-success close (handleConfirmLog)", () => {
    beforeEach(() => {
      mockRouteParams.value = { returnAfterLog: true };
      mockShortcutToSessionComplete.value = true;
    });

    it("goes back normally when a back stack exists", async () => {
      mockCanGoBack.mockReturnValue(true);

      renderComponent(<ScanScreen />);
      fireEvent.click(await screen.findByLabelText("Log It"));

      await waitFor(() => {
        expect(mockGoBack).toHaveBeenCalledOnce();
      });
      // The navigation call only fires after the log POST resolves inside
      // handleConfirmLog's try block — assert it actually happened, so a
      // regression that reordered or dropped the log call wouldn't slip
      // through on the navigation assertion alone.
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/scanned-items",
        expect.anything(),
      );
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockReset).not.toHaveBeenCalled();
    });

    it("falls back to Main when there is no back stack", async () => {
      mockCanGoBack.mockReturnValue(false);

      renderComponent(<ScanScreen />);
      fireEvent.click(await screen.findByLabelText("Log It"));

      await waitFor(() => {
        expect(mockReset).toHaveBeenCalledWith({
          index: 0,
          routes: [{ name: "Main" }],
        });
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/scanned-items",
        expect.anything(),
      );
      expect(mockGoBack).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    // L5 (2026-09-23 front-end audit): handleConfirmLog's catch used to show
    // the same generic toast for every /api/scanned-items failure. Branch on
    // ApiError.code the same way NutritionDetail's log-to-database path does
    // (useNutritionLookup.ts onError), instead of leaving RATE_LIMITED
    // indistinguishable from any other failure.
    it("shows a rate-limit-specific message when the log request is throttled", async () => {
      mockCanGoBack.mockReturnValue(true);
      mockApiRequest.mockImplementation(
        async (_method: string, url: string) => {
          if (url === "/api/scanned-items") {
            throw new ApiError("Too many requests", ErrorCode.RATE_LIMITED);
          }
          if (url.startsWith("/api/nutrition/barcode/")) {
            return {
              json: async () => ({
                productName: "Test Product",
                calories: 120,
              }),
            } as Response;
          }
          return { json: async () => ({}) } as Response;
        },
      );

      renderComponent(<ScanScreen />);
      fireEvent.click(await screen.findByLabelText("Log It"));

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith(
          "Too many requests. Please wait a moment and try again.",
        );
      });
      expect(mockGoBack).not.toHaveBeenCalled();
      expect(mockReset).not.toHaveBeenCalled();
    });

    it("shows the generic message for a non-rate-limit log failure", async () => {
      mockCanGoBack.mockReturnValue(true);
      mockApiRequest.mockImplementation(
        async (_method: string, url: string) => {
          if (url === "/api/scanned-items") {
            throw new Error("boom");
          }
          if (url.startsWith("/api/nutrition/barcode/")) {
            return {
              json: async () => ({
                productName: "Test Product",
                calories: 120,
              }),
            } as Response;
          }
          return { json: async () => ({}) } as Response;
        },
      );

      renderComponent(<ScanScreen />);
      fireEvent.click(await screen.findByLabelText("Log It"));

      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith(
          "Failed to log item. Please try again.",
        );
      });
    });

    // P1-2026-09-23: this log-success path used to invalidate only
    // dailySummary + scannedItems, leaving Home's "X / Y cal" header (which
    // reads useDailyBudget) stale until the 5-min staleTime lapsed.
    it("invalidates /api/daily-budget on a successful log, not just daily-summary and scanned-items", async () => {
      const invalidateSpy = vi.spyOn(
        QueryClient.prototype,
        "invalidateQueries",
      );
      mockCanGoBack.mockReturnValue(true);

      renderComponent(<ScanScreen />);
      fireEvent.click(await screen.findByLabelText("Log It"));

      await waitFor(() => {
        expect(mockGoBack).toHaveBeenCalledOnce();
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/daily-budget"],
      });

      invalidateSpy.mockRestore();
    });

    it("refreshes the food log through the shared invalidateFoodLogQueries helper", async () => {
      mockCanGoBack.mockReturnValue(true);

      renderComponent(<ScanScreen />);
      fireEvent.click(await screen.findByLabelText("Log It"));

      await waitFor(() => {
        expect(mockGoBack).toHaveBeenCalledOnce();
      });
      expect(mockInvalidateFoodLog).toHaveBeenCalledOnce();
    });
  });
});

describe("ScanScreen — confirm-card safety badge (returnAfterLog)", () => {
  // Mirrors client/camera/components/__tests__/ProductChip.safetyFlag.test.tsx
  // (commit 8892c990) for the confirm-card version of the same badge.
  const dangerFlag = {
    id: "allergen:tree_nuts",
    kind: "allergen",
    severity: "danger",
    tier: "safety",
    title: "Contains Tree Nuts",
    detail: "You listed a severe tree nut allergy",
  };
  const composedLabel = `${dangerFlag.title}. ${dangerFlag.detail}`;

  beforeEach(() => {
    // Reuses the "post-log-success close" shortcut above: drives straight to
    // SESSION_COMPLETE without any barcode-frame simulation.
    mockRouteParams.value = { returnAfterLog: true };
    mockShortcutToSessionComplete.value = true;
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Trail Mix",
            calories: 210,
            flags: [dangerFlag],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });
  });

  // Guards the flex-trap: `styles.confirmFlagBadge` AND `styles.confirmButtons`
  // are BOTH `flexDirection: "row"` siblings under `styles.confirmCard` (a
  // plain column). A badge accidentally nested inside the buttons row would
  // render squished beside Dismiss/Log It instead of as a full-width banner
  // above them — `getByLabelText` alone can't catch that. Walk UP from the
  // Log It button (not down from the container) so the badge's own row isn't
  // mistaken for the buttons row by a naive descending querySelector.
  it("renders the badge as a sibling ABOVE the confirm buttons row, not nested inside it", async () => {
    renderComponent(<ScanScreen />);

    const badge = await screen.findByLabelText(composedLabel);
    const logButton = screen.getByLabelText("Log It");
    const confirmButtonsRow = logButton.closest(
      '[style*="flex-direction: row"]',
    );

    expect(confirmButtonsRow).not.toBeNull();
    expect(confirmButtonsRow?.contains(badge)).toBe(false);
  });

  it("exposes exactly one accessible node with the composed title+detail label", async () => {
    renderComponent(<ScanScreen />);

    // This jsdom harness doesn't model RN's `accessible={true}` subtree
    // collapse (VoiceOver/TalkBack behavior), so it can't verify that
    // mechanism itself — same ceiling as the ProductChip precedent this
    // mirrors. What IS verifiable here: getByLabelText throws if the
    // composed label resolves to more than one element (a single match
    // proves no duplicate), and the icon/text children carry no separate
    // aria-label of their own — confirmed by the absence of any nested
    // [aria-label] below the wrapper.
    const badge = await screen.findByLabelText(composedLabel);
    expect(badge.querySelector("[aria-label]")).toBeNull();
  });

  it("keeps Log It enabled when a severe safety flag is present", async () => {
    renderComponent(<ScanScreen />);

    await screen.findByLabelText(composedLabel);
    const logButton = screen.getByLabelText("Log It") as HTMLButtonElement;
    expect(logButton.disabled).toBe(false);
  });

  it("fires a Warning notification haptic for a danger-severity flag", async () => {
    renderComponent(<ScanScreen />);

    await screen.findByLabelText(composedLabel);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning,
    );
  });

  // Regression guard for the tier gate: topDisplayFlag can hold a NUTRITION
  // flag (pickTopDisplayFlag parity), and that must present as an informational
  // heads-up — polite live region, no allergen Warning haptic — never with
  // safety-grade salience. severity is deliberately "danger" (impossible from
  // today's producer, enforced consumer-side) so BOTH assertions discriminate
  // the tier === "safety" guard from the old severity-only check: pre-fix this
  // flag fired the Warning haptic and rendered assertive.
  it("does NOT fire the Warning haptic and uses a polite live region for a danger-severity nutrition flag", async () => {
    const nutritionFlag = {
      id: "nutrient:sugar",
      kind: "nutrient",
      severity: "danger",
      tier: "nutrition",
      title: "High in sugar",
    };
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Soda",
            calories: 150,
            flags: [nutritionFlag],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });

    renderComponent(<ScanScreen />);

    const badge = await screen.findByLabelText(nutritionFlag.title);
    expect(badge.getAttribute("aria-live")).toBe("polite");
    expect(Haptics.notificationAsync).not.toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning,
    );
  });
});

describe("ScanScreen — torch toggle accessibility", () => {
  it("exposes a switch with a static label and a checked state that flips on press", () => {
    renderComponent(<ScanScreen />);

    const torchButton = screen.getByLabelText("Flashlight");
    expect(torchButton.getAttribute("role")).toBe("switch");
    expect(torchButton.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(torchButton);

    // Same element, same static label — only the checked state flips.
    expect(screen.getByLabelText("Flashlight")).toBe(torchButton);
    expect(torchButton.getAttribute("aria-checked")).toBe("true");
  });
});

describe("ScanScreen — barcode lock wiring (stale-closure regression, PR #654)", () => {
  it("locks a barcode driven entirely through the callback captured on the FIRST render", async () => {
    // The native camera output can keep invoking the callback it captured at
    // attach time across React commits. The old code read `scanPhase` from the
    // render closure, so a first-render callback saw IDLE forever and never
    // accumulated lock frames. The fix reads scanPhaseRef.current (mirrored at
    // render time). This test drives ONLY the first-render callback: with the
    // closure bug it never dispatches anything (no product fetch); with the
    // ref read it must progress HUNTING → TRACKING → LOCKED and fetch the
    // product (fetchProductInfo fires exactly on BARCODE_LOCKED).
    renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    expect(firstHandler).toBeDefined();

    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];

    // Sequential calls with an effect flush between each — mirrors real frame
    // cadence, where React commits between native callback invocations. Reads
    // come 200 ms apart on a fake clock; the hold is over within 1.2 s.
    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }

    await waitFor(() => {
      expect(mockApiRequest).toHaveBeenCalledWith(
        "GET",
        "/api/nutrition/barcode/0778918011332",
      );
    });
  });
});

describe("ScanScreen — session-complete navigate forwards ocrText (Task 4)", () => {
  // Non-returnAfterLog path only — the setTimeout → navigate("NutritionDetail")
  // branch at ScanScreen.tsx:~256-262. returnAfterLog has its own coverage
  // above (post-log-success close) and never reaches this branch.
  beforeEach(() => {
    mockShortcutToSessionComplete.value = true;
  });

  it("forwards ocrText when SESSION_COMPLETE carries it (STEP2 label captured)", async () => {
    mockSessionCompleteOcrText.value = "Calories 210, Total Fat 8g";

    renderComponent(<ScanScreen />);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("NutritionDetail", {
        barcode: "0000000000000",
        nutritionImageUri: "file:///nutrition-label.jpg",
        ocrText: "Calories 210, Total Fat 8g",
      });
    });
  });

  // The key must be ABSENT, not present-and-undefined. `toHaveBeenCalledWith`
  // treats the two as equal, so it cannot tell them apart — and the shape the
  // three-valued contract forbids (`ocrText: undefined` on the wire) is exactly
  // the one it would wave through. Assert key absence on the real call args.
  it("omits ocrText on a barcode-only session (no label photo)", async () => {
    renderComponent(<ScanScreen />);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("NutritionDetail", {
        barcode: "0000000000000",
      });
    });

    const params = mockNavigate.mock.calls.find(
      (call) => call[0] === "NutritionDetail",
    )?.[1] as Record<string, unknown>;
    expect(params).toBeDefined();
    expect("ocrText" in params).toBe(false);
  });

  // The effect's cleanup used to clear the 700 ms navigate timer on ANY dep
  // change, then the sessionNavigatedRef early return never restarted it, so a
  // reduced-motion toggle inside the window stranded the user on SESSION_COMPLETE.
  it("still navigates exactly once when reduced motion toggles inside the 700 ms window", async () => {
    const { rerender } = renderComponent(<ScanScreen />);
    useReducedMotion.mockReturnValue(true);
    rerender(<ScanScreen />);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("NutritionDetail", {
        barcode: "0000000000000",
      });
    });
    await new Promise((r) => setTimeout(r, 900));
    expect(
      mockNavigate.mock.calls.filter((c) => c[0] === "NutritionDetail"),
    ).toHaveLength(1);
  });

  // returnAfterLog half of the same bug: the rerun's cleanup aborted the
  // in-flight barcode fetch, then the ref guard never restarted it. The mock
  // ignores `signal` on its own, so assert the signal itself.
  it("keeps the returnAfterLog fetch alive across a reduced-motion toggle, and aborts it on unmount", async () => {
    mockRouteParams.value = { returnAfterLog: true };
    const { rerender, unmount } = renderComponent(<ScanScreen />);
    const barcodeCall = () =>
      mockApiRequest.mock.calls.find((c) =>
        String(c[1]).startsWith("/api/nutrition/barcode/"),
      );
    await waitFor(() => expect(barcodeCall()).toBeDefined());
    const signal = (barcodeCall()?.[3] as { signal: AbortSignal }).signal;

    useReducedMotion.mockReturnValue(true);
    rerender(<ScanScreen />);
    expect(signal.aborted).toBe(false);
    expect(
      mockApiRequest.mock.calls.filter((c) =>
        String(c[1]).startsWith("/api/nutrition/barcode/"),
      ),
    ).toHaveLength(1);

    unmount();
    expect(signal.aborted).toBe(true);
  });
});

describe("ScanScreen — barcode-lock chip shows the top flag (Task 14)", () => {
  // Same-severity allergen vs. universal/nutrient flag — exercises
  // pickTopFlag's tie-break-toward-allergen through the REAL fetchProductInfo
  // wiring (not just a directly-constructed phase, as in
  // ProductChip.topFlag.test.tsx), so a regression that dropped the `topFlag:
  // pickTopFlag(...)` line from the PRODUCT_LOADED dispatch would fail here.
  const nutrientWarn = {
    id: "nutrient:sugar",
    kind: "nutrient",
    severity: "warn",
    tier: "nutrition",
    title: "High in sugar",
  };
  const allergenWarn = {
    id: "allergen:milk",
    kind: "allergen",
    severity: "warn",
    tier: "safety",
    title: "Contains Milk",
  };

  beforeEach(() => {
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Energy Blast",
            calories: 110,
            flags: [nutrientWarn, allergenWarn],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });
  });

  it("surfaces the allergen flag on the scan-lock chip after a real barcode lock", async () => {
    renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    expect(firstHandler).toBeDefined();

    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];

    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }

    expect(await screen.findByText("Contains Milk")).toBeTruthy();
    expect(screen.queryByText(/High in sugar/)).toBeNull();
  });
});

describe("ScanScreen — scan-lock chip filters info-level flags (final-review fix)", () => {
  // Reviewer-flagged blocker: `pickTopFlag` has no severity filter, so a
  // clean healthy product whose only flag is `nutriscore:a` (severity
  // "info") rendered "⚠ Nutri-Score A" with an assertive announce — a
  // warning glyph + interrupt on neutral/good info. fetchProductInfo now
  // filters out info-level flags before picking the chip's topFlag; warn/
  // danger flags (allergens, high sugar/sat-fat/sodium, etc.) are unaffected.
  const infoNutriscoreFlag = {
    id: "nutriscore:a",
    kind: "nutriscore",
    severity: "info",
    tier: "nutrition",
    title: "Nutri-Score A",
    grade: "a",
  };
  const warnSugarFlag = {
    id: "nutrient:sugar",
    kind: "nutrient",
    severity: "warn",
    tier: "nutrition",
    title: "High in sugar",
  };

  const driveBarcodeLock = async () => {
    renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    expect(firstHandler).toBeDefined();

    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];

    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }
  };

  it("shows no topFlag badge when the only flag is info severity", async () => {
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Clean Snack",
            calories: 100,
            flags: [infoNutriscoreFlag],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });

    await driveBarcodeLock();

    expect(await screen.findByText("Clean Snack")).toBeTruthy();
    expect(screen.queryByText(/Nutri-Score/)).toBeNull();
  });

  it("still surfaces a warn-level flag alongside an info-level one", async () => {
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Sugary Snack",
            calories: 250,
            flags: [infoNutriscoreFlag, warnSugarFlag],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });

    await driveBarcodeLock();

    expect(await screen.findByText("High in sugar")).toBeTruthy();
    expect(screen.queryByText(/Nutri-Score/)).toBeNull();
  });

  // Regression (fix round 2): a MILD allergy maps to `severity: "info"` while
  // keeping `tier: "safety"` (server/services/scan-flags.ts SEVERITY_TO_FLAG).
  // The severity-based filter above (`f.severity !== "info"`) dropped this —
  // silencing the ONLY signal a mild-allergen match gets (no haptic fires for
  // mild; that's `pickTopSafetyFlag`'s "danger"-only gate). The chip must
  // still surface it; only info-level NON-safety flags (Nutri-Score,
  // "Contains caffeine", etc.) should be dropped.
  const mildAllergenFlag = {
    id: "allergen:milk",
    kind: "allergen",
    tier: "safety",
    severity: "info",
    title: "Contains Milk",
    allergenId: "milk",
  };

  it("still surfaces a MILD allergen flag (safety tier, info severity)", async () => {
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Yogurt Bar",
            calories: 150,
            flags: [mildAllergenFlag],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });

    await driveBarcodeLock();

    expect(await screen.findByText("Contains Milk")).toBeTruthy();
  });
});

describe("ScanScreen — scan-lock chip ranks safety tier before severity (fix round 3)", () => {
  // Regression (fix round 3): a mild allergen (severity "info", tier
  // "safety") survives the info-level filter above, but the old computation
  // fed both surviving flags into `pickTopFlag`, which ranks by pure
  // SEVERITY (allergen tie-break only at EQUAL severity). A warn-level
  // nutrition flag ("High in sugar", severity "warn") therefore outranked
  // and DISPLACED the milder allergen match — the allergen dropped off the
  // chip entirely. A personal allergen must never be hidden behind a
  // universal nutrition heads-up: the chip must show the top SAFETY flag
  // whenever any safety flag is present, regardless of its severity
  // relative to a nutrition flag.
  const mildAllergenFlag = {
    id: "allergen:milk",
    kind: "allergen",
    tier: "safety",
    severity: "info",
    title: "Contains Milk",
    allergenId: "milk",
  };
  const warnSugarFlag = {
    id: "nutrient:sugar",
    kind: "nutrient",
    tier: "nutrition",
    severity: "warn",
    title: "High in sugar",
    nutrient: "sugar",
  };

  it("surfaces the mild allergen over a warn-level nutrition flag", async () => {
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Milk Sugar Bar",
            calories: 200,
            flags: [warnSugarFlag, mildAllergenFlag],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });

    renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    expect(firstHandler).toBeDefined();

    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];

    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }

    expect(await screen.findByText("Contains Milk")).toBeTruthy();
    expect(screen.queryByText(/High in sugar/)).toBeNull();
  });
});

describe("ScanScreen — the shutter captures from LABEL_PROMPTED (whole-branch review Critical)", () => {
  // LABEL_PROMPTED was a terminal dead-end: `onShutterPress` early-returned for
  // it, `onBarcodeScanned` ignores every phase but HUNTING/BARCODE_TRACKING,
  // BARCODE_LOST is BARCODE_TRACKING-only, and the chip (the sole dispatcher of
  // PROCEED_TO_LABEL *and* CONFIRM_PRODUCT) unmounts in this phase. Pressing
  // "Next: nutrition →" therefore stranded the user with only "Close
  // camera", after removing the barcode-only escape hatch a tap earlier.
  //
  // Neither the reducer test (which dispatches STEP_PHOTO_CAPTURED from
  // LABEL_PROMPTED directly, so the transition looks covered while being
  // unreachable in production) nor `tsc` (the guard was a string-comparison
  // chain, not an exhaustive switch) could see this. It has to be driven
  // through the real shutter binding.
  const driveBarcodeLock = async () => {
    renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    expect(firstHandler).toBeDefined();

    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];

    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }
  };

  const proceedToLabelThenShoot = async () => {
    await driveBarcodeLock();

    fireEvent.click(await screen.findByLabelText("Next: nutrition →"));
    // Precondition, not decoration: the chip really is gone in LABEL_PROMPTED,
    // so the shutter is the ONLY remaining route forward.
    expect(screen.queryByLabelText("Next: nutrition →")).toBeNull();
    expect(screen.queryByLabelText("Use database data anyway")).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
  };

  it("advances to step 2 instead of silently no-op'ing the tap", async () => {
    await proceedToLabelThenShoot();

    // STEP2_CONFIRMED, reached via the 1s auto-advance out of STEP2_REVIEWING,
    // is the first post-capture phase no timer dissolves — so this assertion
    // can't race itself the way a STEP2_REVIEWING one would.
    expect(
      await screen.findByLabelText("Skip", {}, { timeout: 3000 }),
    ).toBeTruthy();
  });

  // The other half of the same defect class, at the real call site: in a
  // blocked phase the press must ANNOUNCE why it did nothing, not silently
  // return — the pure agreement test in scan-screen-utils.test.ts proves the
  // map is consistent but never exercises onShutterPress itself (review
  // finding 2026-08-17).
  // The other half of the same defect class, at the real call site: in a
  // blocked phase the press must ANNOUNCE why it did nothing, not silently
  // return — the pure agreement test in scan-screen-utils.test.ts proves the
  // map is consistent but never exercises onShutterPress itself (review
  // finding 2026-08-17). The barcode flow now hides the shutter on every
  // phase it would be dead in, so this drives the generic flow's shutter
  // while its first photo is still being read (CLASSIFYING).
  it("announces the blocked reason on a shutter press while a photo is processing, with the disabled state mirrored", async () => {
    const announceSpy = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    announceSpy.mockClear();
    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    vi.mocked(uploadPhotoForAnalysis).mockImplementationOnce(
      () => new Promise(() => {}),
    );

    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    const shutter = screen.getByLabelText("Take photo");
    // The state mirror: same source as the visual glow.
    expect(shutter.getAttribute("aria-disabled")).toBe("true");

    await act(async () => {
      fireEvent.click(shutter);
    });
    expect(announceSpy).toHaveBeenCalledWith(
      "Still working on the photo you just took.",
    );
    expect(mockCapturePhotoToFile).toHaveBeenCalledTimes(1);
  });

  // Step 1 of the barcode flow scans by itself: the shutter is absent, not
  // greyed out, while hunting and while a barcode is tracked.
  it("shows no shutter on the barcode step, hunting or tracking", async () => {
    renderComponent(<ScanScreen />);
    expect(screen.queryByLabelText("Take photo")).toBeNull();
    const handler = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0]
      .onBarcodeScanned;
    await act(async () => {
      handler!([
        {
          rawValue: "0778918011332",
          format: "ean-13",
          boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
        },
      ] as Parameters<NonNullable<typeof handler>>[0]);
    });
    expect(screen.queryByLabelText("Take photo")).toBeNull();
  });

  // Camera audit 2026-11-21 M2: the first frame's `start` branch returned
  // before arming the 800 ms "barcode lost" timer, so a code seen for one
  // frame stranded BARCODE_TRACKING — hints stopped. Observed through the
  // hint line: "Hold steady…" while tracking, the step hint once back.
  it("returns to HUNTING when a barcode is seen for a single frame", async () => {
    renderComponent(<ScanScreen />);
    const handler = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0]
      .onBarcodeScanned;
    await act(async () => {
      handler!([
        {
          rawValue: "0778918011332",
          format: "ean-13",
          boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
        },
      ] as Parameters<NonNullable<typeof handler>>[0]);
    });
    expect(await screen.findByText("Hold steady…")).toBeTruthy();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });

    expect(
      await screen.findByText("Line the barcode up inside the frame"),
    ).toBeTruthy();
  });

  it("mirrors the armed state as enabled on arrival (generic flow, HUNTING)", () => {
    mockRouteParams.value = { intent: "log" };
    renderComponent(<ScanScreen />);
    expect(
      screen.getByLabelText("Take photo").getAttribute("aria-disabled"),
    ).toBe("false");
  });

  // Negative control through the SAME armed-press flow the suite already
  // exercises (LABEL_PROMPTED): an armed press must never fire a blocked
  // announcement. Not driven through HUNTING — that route's smart-capture
  // continuation needs classification API mocks this control doesn't want.
  it("does not announce a blocked reason when the shutter is armed", async () => {
    const announceSpy = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    announceSpy.mockClear();

    await proceedToLabelThenShoot();
    expect(announceSpy).not.toHaveBeenCalledWith(
      "Scanning the barcode automatically. No photo needed.",
    );
  });

  // Pins the trap in the obvious fix: admitting LABEL_PROMPTED to the capture
  // guard alone routes it down the no-OCR branch, `normalizeOcrText(undefined)`
  // returns `null`, and EVERY label photographed via the new primary path is
  // then recorded as "photographed but unreadable" — gating 100% of label scans
  // while looking fixed.
  it("carries the recognised OCR text through to NutritionDetail, not null", async () => {
    mockRecognizeText.mockResolvedValue({
      text: "Calories 210\nTotal Fat 8g",
      blocks: [],
    });

    await proceedToLabelThenShoot();

    fireEvent.click(
      await screen.findByLabelText("Skip", {}, { timeout: 3000 }),
    );

    await waitFor(
      () => {
        expect(mockNavigate).toHaveBeenCalledWith("NutritionDetail", {
          barcode: "0778918011332",
          nutritionImageUri: "file:///label.jpg",
          ocrText: "Calories 210\nTotal Fat 8g",
        });
      },
      { timeout: 3000 },
    );
  });
});

describe("ScanScreen — front-label mode forwards verifyBarcode to FrontLabelConfirm", () => {
  // The "Add product details" CTA (NutritionDetail), LabelAnalysis's CTA and
  // FrontLabelConfirm's own Retake all open Scan with
  // { mode: "front-label", verifyBarcode }. #46's capture-handler rewrite
  // dropped the branch that read verifyBarcode, so the capture fell into smart
  // photo classification and the barcode was lost. FrontLabelConfirm runs the
  // front-label upload itself when sessionId is null, so ScanScreen only has
  // to hand over the photo, the barcode and a local OCR seed.
  const BARCODE = "0778918011332";

  const shootInFrontLabelMode = async () => {
    mockRouteParams.value = { mode: "front-label", verifyBarcode: BARCODE };
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
  };

  it("navigates to FrontLabelConfirm with the barcode, seeded from on-device OCR", async () => {
    const ocrText = "ORGANIC VALLEY\nWhole Milk\n1 L\nUSDA Organic";
    mockRecognizeText.mockResolvedValue({ text: ocrText, blocks: [] });

    await shootInFrontLabelMode();

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("FrontLabelConfirm", {
        imageUri: "file:///label.jpg",
        barcode: BARCODE,
        sessionId: null,
        data: parseFrontLabelFromOCR(ocrText),
      });
    });
    expect(vi.mocked(uploadPhotoForAnalysis)).not.toHaveBeenCalled();
  });

  it("still navigates with an empty seed when on-device OCR fails", async () => {
    mockRecognizeText.mockRejectedValue(new Error("mlkit unavailable"));

    await shootInFrontLabelMode();

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("FrontLabelConfirm", {
        imageUri: "file:///label.jpg",
        barcode: BARCODE,
        sessionId: null,
        data: {
          brand: null,
          productName: null,
          netWeight: null,
          claims: [],
          confidence: 0,
        },
      });
    });
    expect(vi.mocked(uploadPhotoForAnalysis)).not.toHaveBeenCalled();
  });
});

describe("ScanScreen — label mode forwards verifyBarcode to LabelAnalysis", () => {
  // NutritionDetail's "Help verify this product" CTA opens Scan with
  // { mode: "label", verifyBarcode }. LabelAnalysis only submits a
  // verification (POST /api/verification/submit) when it receives
  // verificationMode + verifyBarcode. #46 dropped the forwarding, so every
  // verification label scan logged food instead.
  const BARCODE = "0778918011332";
  const OCR = "Nutrition Facts\nCalories 250";

  const shootInLabelMode = async (params: Record<string, unknown>) => {
    mockRecognizeText.mockResolvedValue({ text: OCR, blocks: [] });
    mockRouteParams.value = params;
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
  };

  it("hands the barcode to LabelAnalysis in verification mode", async () => {
    await shootInLabelMode({ mode: "label", verifyBarcode: BARCODE });

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("LabelAnalysis", {
        imageUri: "file:///label.jpg",
        localOCRText: OCR,
        barcode: BARCODE,
        verificationMode: true,
        verifyBarcode: BARCODE,
      });
    });
    expect(vi.mocked(uploadPhotoForAnalysis)).not.toHaveBeenCalled();
  });

  it("keeps a plain label scan out of verification mode", async () => {
    await shootInLabelMode({ mode: "label" });

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("LabelAnalysis", {
        imageUri: "file:///label.jpg",
        localOCRText: OCR,
      });
    });
  });
});

describe("ScanScreen — fetchProductInfo Warning haptic is gated on liveness (audit L1)", () => {
  const dangerFlag = {
    id: "allergen:tree_nuts",
    kind: "allergen",
    severity: "danger",
    tier: "safety",
    title: "Contains Tree Nuts",
  };

  const driveBarcodeLock = async () => {
    renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    expect(firstHandler).toBeDefined();

    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];

    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }
  };

  it("fires the Warning haptic for a danger flag while the screen is focused", async () => {
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return {
          json: async () => ({
            productName: "Trail Mix",
            calories: 200,
            flags: [dangerFlag],
          }),
        } as Response;
      }
      return { json: async () => ({}) } as Response;
    });

    await driveBarcodeLock();

    await waitFor(() => {
      expect(Haptics.notificationAsync).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Warning,
      );
    });
  });

  // Reproduces audit finding L1 (ScanScreen.tsx ~396-398): fetchProductInfo
  // fired the Warning haptic after its async fetch resolved with no check
  // that the user was still on Scan. Fails on main.
  it("does not fire the Warning haptic when the screen lost focus before the fetch resolved", async () => {
    let resolveFetch: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    mockApiRequest.mockImplementation(async (_method: string, url: string) => {
      if (url.startsWith("/api/nutrition/barcode/")) {
        return pending;
      }
      return { json: async () => ({}) } as Response;
    });

    await driveBarcodeLock();

    // The user leaves Scan while the barcode lookup is still in flight.
    mockNavigationObject.isFocused = () => false;

    await act(async () => {
      resolveFetch({
        json: async () => ({
          productName: "Trail Mix",
          calories: 200,
          flags: [dangerFlag],
        }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Control: the fetch really did resolve and dispatch PRODUCT_LOADED —
    // otherwise "not called" would be true for the wrong reason.
    expect(await screen.findByText("Contains Tree Nuts")).toBeTruthy();
    expect(Haptics.notificationAsync).not.toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning,
    );
  });
});

describe("ScanScreen — onSmartPhotoConfirm's navigate case does not leak untracked destinations", () => {
  // has_barcode and grocery_receipt/restaurant_receipt route to screens whose
  // params never carry `imageUri` (ClassificationRoute in scan-screen-utils.ts).
  // onSmartPhotoConfirm used to call releaseTempUri(imageUri) unconditionally
  // before routing, which forgot the file from pendingTempUrisRef WITHOUT
  // deleting it — for these two outcomes nothing else ever deletes it either.
  // The fix leaves the URI tracked for these outcomes so the existing
  // blur-triggered abandon-cleanup (resetScan -> cleanupPendingUris) deletes
  // it once the navigate's own blur fires — proven below by simulating that
  // blur and asserting deleteAsync eventually runs.

  it("does not permanently leak the capture file when smart-classification hands a barcode to the barcode flow (has_barcode)", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce({
      sessionId: null,
      intent: "auto",
      foods: [],
      overallConfidence: 0.9,
      needsFollowUp: false,
      followUpQuestions: [],
      contentType: "has_barcode",
      barcode: "0778918011332",
    });

    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    const { rerender } = renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    const confirm = await screen.findByLabelText("Continue");
    await act(async () => {
      fireEvent.click(confirm);
    });

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("Scan", {
        lockedBarcode: "0778918011332",
      });
    });
    // Not yet deleted — ScanScreen hasn't blurred yet.
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    // The hand-off never carries the photo, so it stays tracked and the blur
    // the real replace causes must delete it.
    mockIsFocused.value = false;
    await act(async () => {
      rerender(<ScanScreen />);
    });

    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });
  });

  it("does not permanently leak the capture file when smart-classification routes to ReceiptCapture (grocery_receipt)", async () => {
    mockFeatures.value = { receiptScanner: true };
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce({
      sessionId: null,
      intent: "auto",
      foods: [],
      overallConfidence: 0.9,
      needsFollowUp: false,
      followUpQuestions: [],
      contentType: "grocery_receipt",
    });

    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    const { rerender } = renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    const confirm = await screen.findByLabelText("Continue");
    await act(async () => {
      fireEvent.click(confirm);
    });

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("ReceiptCapture");
    });
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    mockIsFocused.value = false;
    await act(async () => {
      rerender(<ScanScreen />);
    });

    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });
  });
});

describe("ScanScreen — abandoned capture files are deleted (audit L2)", () => {
  const classificationResult = {
    sessionId: null,
    intent: "auto" as const,
    foods: [],
    overallConfidence: 0.9,
    needsFollowUp: false,
    followUpQuestions: [],
    contentType: "prepared_meal" as const,
  };

  // Reproduces audit finding L2: capturePhotoToFile writes to the OS temp
  // dir and nothing ever deleted it. Fails on main (deleteAsync is never
  // imported/called by ScanScreen).
  it("deletes the captured photo file when a failed smart classification is retried", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockRejectedValueOnce(
      new Error("classification failed"),
    );

    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    const retry = await screen.findByLabelText("Retake");
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(retry);
    });

    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });
  });

  // Camera audit 2026-11-21 H1: "Try again" dispatched RESET, which parks the
  // phase at IDLE — and only the focus effect ever leaves IDLE. The shutter
  // (and barcode scanning) stayed dead until Scan was reopened.
  it("re-arms the camera after a failed smart classification is retried", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockRejectedValueOnce(
      new Error("classification failed"),
    );

    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    const retry = await screen.findByLabelText("Retake");
    await act(async () => {
      fireEvent.click(retry);
    });

    vi.mocked(uploadPhotoForAnalysis).mockClear();
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce(
      classificationResult,
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    expect(uploadPhotoForAnalysis).toHaveBeenCalledTimes(1);
  });

  // Camera audit 2026-11-21 H1 (premium-blocked half): the blocked route
  // resets and shows the upsell; closing the upsell must hand back a live
  // camera, not one parked at IDLE.
  it("re-arms the camera when the upgrade prompt from a blocked smart route is closed", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce({
      ...classificationResult,
      contentType: "grocery_receipt",
    });

    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    const confirm = await screen.findByLabelText("Continue");
    await act(async () => {
      fireEvent.click(confirm);
    });

    const close = await screen.findByLabelText("Close upgrade prompt");
    await act(async () => {
      fireEvent.click(close);
    });

    vi.mocked(uploadPhotoForAnalysis).mockClear();
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce(
      classificationResult,
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    expect(uploadPhotoForAnalysis).toHaveBeenCalledTimes(1);
  });

  // The other half of the Risk note: leaving Scan mid-classification (no
  // retry, no confirm) must still clean up — abandonment via blur, not just
  // via the retry button.
  it("deletes the captured photo file when the smart flow is abandoned by leaving Scan", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce(
      classificationResult,
    );

    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    const { rerender } = renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    await screen.findByLabelText("Continue");
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    mockIsFocused.value = false;
    await act(async () => {
      rerender(<ScanScreen />);
    });

    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });
  });

  // Drives the real barcode-lock -> STEP2 capture -> confirm flow (the
  // mockShortcutToSessionComplete reducer override used below skips CAMERA_READY
  // straight to SESSION_COMPLETE, so it never runs trackTempUri — a real capture
  // is required for these two tests to actually exercise pendingTempUrisRef).
  const driveToStep2Reviewing = async () => {
    const rendered = renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];
    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }

    fireEvent.click(await screen.findByLabelText("Next: nutrition →"));
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    return rendered;
  };

  // Risk guard: a photo forwarded to NutritionDetail must survive — the
  // SESSION_COMPLETE navigate releases it before firing, so the blur that
  // navigation causes must not also delete it.
  //
  // The original version of this test used mockShortcutToSessionComplete,
  // which jumps CAMERA_READY straight to SESSION_COMPLETE without ever
  // capturing a photo — trackTempUri never ran, so pendingTempUrisRef never
  // held "file:///label.jpg" and the "not deleted" assertion passed whether
  // or not the SESSION_COMPLETE effect's releaseTempUri calls existed
  // (mutation-checked: deleting them here still leaves this version green
  // unless the drive below is real). Driving a real capture makes this test
  // actually depend on the guard.
  it("does not delete the nutrition photo forwarded to NutritionDetail", async () => {
    const { rerender } = await driveToStep2Reviewing();

    fireEvent.click(
      await screen.findByLabelText("Skip", {}, { timeout: 3000 }),
    );

    await waitFor(
      () => {
        expect(mockNavigate).toHaveBeenCalledWith(
          "NutritionDetail",
          expect.objectContaining({
            nutritionImageUri: "file:///label.jpg",
          }),
        );
      },
      { timeout: 3000 },
    );
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    // The navigate above blurs ScanScreen — simulate that and confirm the
    // abandon-cleanup still doesn't delete the file NutritionDetail now owns.
    mockIsFocused.value = false;
    await act(async () => {
      rerender(<ScanScreen />);
    });

    expect(mockDeleteAsync).not.toHaveBeenCalledWith(
      "file:///label.jpg",
      expect.anything(),
    );
  });

  // Positive control (the denominator for the test above): abandoning the
  // scan at STEP2_REVIEWING — before confirming — must still delete the file,
  // proving trackTempUri really did track it and the abandon-cleanup path is
  // live for this flow, not just for the smart-photo flow covered above.
  it("deletes the STEP2 photo when the two-step flow is abandoned before confirming", async () => {
    const { rerender } = await driveToStep2Reviewing();

    await screen.findByLabelText("Retake nutrition label photo");
    expect(mockDeleteAsync).not.toHaveBeenCalled();

    mockIsFocused.value = false;
    await act(async () => {
      rerender(<ScanScreen />);
    });

    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });
  });
});

describe("ScanScreen — Retake keeps the wizard's progress", () => {
  const driveBarcodeLockAndProceed = async () => {
    const rendered = renderComponent(<ScanScreen />);

    const firstAttach = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0];
    const firstHandler = firstAttach.onBarcodeScanned;
    const frame = [
      {
        rawValue: "0778918011332",
        format: "ean-13",
        boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
      },
    ] as Parameters<NonNullable<typeof firstHandler>>[0];
    for (let i = 0; i < 7; i++) {
      await act(async () => {
        atFrame(i, () => firstHandler!(frame));
      });
    }
    fireEvent.click(await screen.findByLabelText("Next: nutrition →"));

    return rendered;
  };

  // Owner decision 2026-11-22: Retake stays in the wizard — no navigate, so
  // no blur reset — and keeps the barcode and earlier photos. Only the
  // discarded photo is deleted.
  it("step 2 Retake re-arms the camera for the label, then finishes to NutritionDetail", async () => {
    mockCapturePhotoToFile
      .mockResolvedValueOnce({ filePath: "/label.jpg" })
      .mockResolvedValueOnce({ filePath: "/label2.jpg" });
    await driveBarcodeLockAndProceed();
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    fireEvent.click(
      await screen.findByLabelText("Retake nutrition label photo"),
    );

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });

    // The camera is armed for the label again; the new photo carries on.
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    fireEvent.click(
      await screen.findByLabelText("Skip", {}, { timeout: 3000 }),
    );
    await waitFor(
      () =>
        expect(mockNavigate).toHaveBeenCalledWith(
          "NutritionDetail",
          expect.objectContaining({
            barcode: "0778918011332",
            nutritionImageUri: "file:///label2.jpg",
          }),
        ),
      { timeout: 3000 },
    );
  });

  // Distinct mock paths per capture: one shared path would make the
  // keep-the-nutrition-photo assertion vacuous.
  it("step 3 Retake discards only the front photo and returns to step 3", async () => {
    mockCapturePhotoToFile
      .mockResolvedValueOnce({ filePath: "/label.jpg" })
      .mockResolvedValueOnce({ filePath: "/front.jpg" })
      .mockResolvedValueOnce({ filePath: "/front2.jpg" });
    await driveBarcodeLockAndProceed();
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    // Auto-advance (1s) out of STEP2_REVIEWING into STEP2_CONFIRMED.
    await screen.findByLabelText("Skip", {}, { timeout: 3000 });

    // Front-of-package capture -> STEP3_REVIEWING.
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    fireEvent.click(await screen.findByLabelText("Retake front label photo"));

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///front.jpg", {
      idempotent: true,
    });
    expect(mockDeleteAsync).not.toHaveBeenCalledWith(
      "file:///label.jpg",
      expect.anything(),
    );
    // Back at step 3's prompt, nutrition photo kept.
    expect(screen.getByLabelText("Skip")).toBeTruthy();

    // A new front photo finishes with both photos on NutritionDetail.
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    await waitFor(
      () =>
        expect(mockNavigate).toHaveBeenCalledWith(
          "NutritionDetail",
          expect.objectContaining({
            barcode: "0778918011332",
            nutritionImageUri: "file:///label.jpg",
            frontImageUri: "file:///front2.jpg",
          }),
        ),
      { timeout: 4000 },
    );
    expect(mockDeleteAsync).not.toHaveBeenCalledWith(
      "file:///label.jpg",
      expect.anything(),
    );
  });
});

// Regression coverage for todos/archive/P2-2026-09-23-touch-targets-regressed-below-44pt.md
// (M13, 2026-09-23 front-end audit): the close-camera button and the confirm
// buttons fell below the 44pt platform minimum. Reads the RAW props each
// Pressable/TouchableOpacity receives (captured above) rather than the
// rendered DOM node — the shared mock drops Pressable's `style` before
// rendering, so a DOM-based assertion can't see it either way.
function flattenStyle(
  style: unknown,
  pressed = false,
): Record<string, unknown> {
  if (typeof style === "function") {
    return flattenStyle(
      (style as (state: { pressed: boolean }) => unknown)({ pressed }),
    );
  }
  if (Array.isArray(style)) {
    return style.reduce(
      (acc: Record<string, unknown>, s) => ({ ...acc, ...flattenStyle(s) }),
      {},
    );
  }
  return (style as Record<string, unknown> | null | undefined) ?? {};
}

function flattenHitSlop(hitSlop: unknown): {
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  if (typeof hitSlop === "number") {
    return { top: hitSlop, bottom: hitSlop, left: hitSlop, right: hitSlop };
  }
  if (hitSlop && typeof hitSlop === "object") {
    const h = hitSlop as Record<string, number>;
    return {
      top: h.top ?? 0,
      bottom: h.bottom ?? 0,
      left: h.left ?? 0,
      right: h.right ?? 0,
    };
  }
  return { top: 0, bottom: 0, left: 0, right: 0 };
}

/** visual box size (explicit width/height, or minWidth/minHeight, or the
 * given fallback) PLUS hitSlop on each axis — hitSlop always adds to the
 * visual box, it never gets shadowed by an explicit size. */
function effectiveTouchSize(
  props: Record<string, unknown> | undefined,
  fallbackVisualSize: number,
): { width: number; height: number } {
  const style = flattenStyle(props?.style);
  const hitSlop = flattenHitSlop(props?.hitSlop);
  const visualWidth =
    typeof style.width === "number"
      ? style.width
      : typeof style.minWidth === "number"
        ? style.minWidth
        : fallbackVisualSize;
  const visualHeight =
    typeof style.height === "number"
      ? style.height
      : typeof style.minHeight === "number"
        ? style.minHeight
        : fallbackVisualSize;
  return {
    width: visualWidth + hitSlop.left + hitSlop.right,
    height: visualHeight + hitSlop.top + hitSlop.bottom,
  };
}

describe("ScanScreen — touch targets meet the 44pt minimum (P2-2026-09-23, M13)", () => {
  beforeEach(() => {
    for (const key of Object.keys(capturedPressProps)) {
      delete capturedPressProps[key];
    }
  });

  it("Close camera button reaches 44pt on both axes", () => {
    renderComponent(<ScanScreen />);

    // Denominator: the button actually rendered and was captured.
    expect(capturedPressProps["Close camera"]).toBeDefined();

    // CameraShell's styles.roundBtn is a fixed 44x44 box (plus a 4pt slop).
    const { width, height } = effectiveTouchSize(
      capturedPressProps["Close camera"],
      44,
    );
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);

    // The top bar sits below the safe-area inset, not flush with the edge.
    const overlay = flattenStyle(
      capturedPressProps["view:scan-top-overlay"]?.style,
    );
    expect(Number(overlay.paddingTop ?? 0)).toBeGreaterThanOrEqual(4);
  });

  describe("confirm-card Dismiss / Log It buttons", () => {
    beforeEach(() => {
      // confirmCard (Dismiss/Log It) only renders when returnAfterLog is true
      // (ScanScreen.tsx's SESSION_COMPLETE effect) — mirrors the "post-log-success
      // close" / "confirm-card safety badge" setups above.
      mockRouteParams.value = { returnAfterLog: true };
      mockShortcutToSessionComplete.value = true;
    });

    it("both reach a 44pt minimum height", async () => {
      renderComponent(<ScanScreen />);
      await screen.findByLabelText("Log It");

      // styles.confirmDismissButton/confirmLogButton (ScanScreen.tsx) are
      // full-width flex-row buttons — only the height axis is at risk here
      // (padding-only, no minHeight); width is governed by the row's flex
      // sizing, not a fixed visual constant.
      const dismissHeight = flattenStyle(
        capturedPressProps["Dismiss"]?.style,
      ).minHeight;
      const logHeight = flattenStyle(
        capturedPressProps["Log It"]?.style,
      ).minHeight;

      expect(dismissHeight).toBeGreaterThanOrEqual(44);
      expect(logHeight).toBeGreaterThanOrEqual(44);
    });
  });
});

describe("ScanScreen — shutter and smart-confirm re-entrancy guards (React Compiler hoist, characterization)", () => {
  const BARCODE_FRAME = [
    {
      rawValue: "0778918011332",
      format: "ean-13",
      boundingBox: { left: 260, top: 590, right: 460, bottom: 690 },
    },
  ];

  it("(a) a double tap on the shutter captures once, and the shutter re-arms afterwards", async () => {
    mockRouteParams.value = { mode: "label" };
    let release!: (v: { filePath: string }) => void;
    mockCapturePhotoToFile.mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    );
    renderComponent(<ScanScreen />);

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    expect(mockCapturePhotoToFile).toHaveBeenCalledTimes(1);

    await act(async () => {
      release({ filePath: "/label.jpg" });
    });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(
        "LabelAnalysis",
        expect.anything(),
      );
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    expect(mockCapturePhotoToFile).toHaveBeenCalledTimes(2);
  });

  it("(b) a failed capture alerts and the shutter re-arms", async () => {
    mockRouteParams.value = { mode: "label" };
    mockCapturePhotoToFile.mockRejectedValueOnce(new Error("camera busy"));
    renderComponent(<ScanScreen />);

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    await waitFor(() => {
      expect(vi.mocked(Alert.alert)).toHaveBeenCalledWith(
        "Capture failed",
        "Please try again.",
      );
    });

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    expect(mockCapturePhotoToFile).toHaveBeenCalledTimes(2);
  });

  it("(c) a double tap on smart confirm runs OCR once, shows busy, navigates once, and re-arms", async () => {
    mockFeatures.value = { menuScanner: true };
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce({
      sessionId: null,
      intent: "auto",
      foods: [],
      overallConfidence: 0.9,
      needsFollowUp: false,
      followUpQuestions: [],
      contentType: "restaurant_menu",
    });
    let release!: (v: { text: string; blocks: never[] }) => void;
    mockRecognizeText.mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    );

    mockRouteParams.value = { intent: UNKNOWN_INTENT };
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    const confirm = await screen.findByLabelText("Continue");
    expect(confirm.getAttribute("aria-busy")).not.toBe("true");

    const onPress = capturedPressProps["Continue"].onPress as () => void;
    await act(async () => {
      onPress();
      onPress();
    });
    expect(mockRecognizeText).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Continue").getAttribute("aria-busy")).toBe(
      "true",
    );

    await act(async () => {
      release({ text: "Burger 12.00\nSalad 9.00", blocks: [] });
    });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith(
        "MenuScanResult",
        expect.anything(),
      );
    });
    expect(
      mockNavigate.mock.calls.filter((c) => c[0] === "MenuScanResult"),
    ).toHaveLength(1);
    await waitFor(() => {
      expect(screen.getByLabelText("Continue").getAttribute("aria-busy")).toBe(
        "false",
      );
    });

    // Re-armed: the guard no longer blocks another confirm.
    mockRecognizeText.mockResolvedValueOnce({
      text: "Burger 12.00",
      blocks: [],
    });
    await act(async () => {
      (capturedPressProps["Continue"].onPress as () => void)();
    });
    await waitFor(() => {
      expect(
        mockNavigate.mock.calls.filter((c) => c[0] === "MenuScanResult"),
      ).toHaveLength(2);
    });
  });

  it("(d) seven barcode frames delivered in ONE synchronous act still lock the barcode", async () => {
    // Without a synchronous ref update at dispatch time, every frame in the
    // burst reads the stale HUNTING phase written at the last render and
    // restarts tracking, so the lock never accumulates.
    renderComponent(<ScanScreen />);
    const handler = vi.mocked(useBarcodeScannerOutput).mock.calls[0][0]
      .onBarcodeScanned!;

    await act(async () => {
      for (let i = 0; i < 7; i++) {
        atFrame(i, () =>
          handler(BARCODE_FRAME as Parameters<typeof handler>[0]),
        );
      }
    });

    await waitFor(() => {
      expect(mockApiRequest).toHaveBeenCalledWith(
        "GET",
        "/api/nutrition/barcode/0778918011332",
      );
    });
  });
});

describe("ScanScreen — teaching tips", () => {
  it("marks the camera as used when the screen opens", () => {
    renderComponent(<ScanScreen />);
    expect(mockMarkFeatureUsed).toHaveBeenCalledWith("scan");
  });
});

// Accessibility audit 2026-11-06 L5: the scan-count pill flipping to "Daily
// limit reached" was silent — speak it once, on the edge into the limit.
describe("ScanScreen — daily scan limit announcement", () => {
  let announce: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
  });

  afterEach(() => {
    announce.mockRestore();
    mockPremiumCamera.value = { isPremium: true, remainingScans: null };
  });

  it("announces when the last free scan is used", () => {
    mockPremiumCamera.value = { isPremium: false, remainingScans: 1 };
    const { rerender } = renderComponent(<ScanScreen />);
    expect(announce).not.toHaveBeenCalledWith("Daily scan limit reached");

    mockPremiumCamera.value = { isPremium: false, remainingScans: 0 };
    act(() => {
      rerender(<ScanScreen />);
    });
    expect(announce).toHaveBeenCalledWith("Daily scan limit reached");
  });

  it("does not announce on opening the camera already at the limit", () => {
    mockPremiumCamera.value = { isPremium: false, remainingScans: 0 };
    renderComponent(<ScanScreen />);
    expect(announce).not.toHaveBeenCalledWith("Daily scan limit reached");
  });
});

describe("ScanScreen — snap anything hand-offs and hold (Task 4)", () => {
  const LOCKED = "0064144043512";
  const barcodeUrl = `/api/nutrition/barcode/${LOCKED}`;
  const hasBarcode = (barcode: string | undefined) => ({
    sessionId: null,
    intent: "auto" as const,
    foods: [],
    overallConfidence: 0.9,
    needsFollowUp: false,
    followUpQuestions: [],
    contentType: "has_barcode" as const,
    barcode,
  });
  const barcodeFetches = () =>
    mockApiRequest.mock.calls.filter((c) => c[1] === barcodeUrl);

  async function snapAndContinue() {
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    const confirm = await screen.findByLabelText("Continue");
    await act(async () => {
      fireEvent.click(confirm);
    });
  }

  it("hands a read barcode to the barcode flow", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce(hasBarcode(LOCKED));
    mockRouteParams.value = { mode: "smart" };
    renderComponent(<ScanScreen />);
    await snapAndContinue();
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("Scan", {
        lockedBarcode: LOCKED,
      });
    });
    expect(mockNavigate).not.toHaveBeenCalledWith(
      "NutritionDetail",
      expect.anything(),
    );
  });

  it("hands an unreadable barcode to the live camera", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce(
      hasBarcode(undefined),
    );
    mockRouteParams.value = { mode: "smart" };
    renderComponent(<ScanScreen />);
    await snapAndContinue();
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("Scan", undefined);
    });
  });

  it("double Continue navigates once", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockResolvedValueOnce(hasBarcode(LOCKED));
    mockRouteParams.value = { mode: "smart" };
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    await screen.findByLabelText("Continue");
    const onPress = capturedPressProps["Continue"].onPress as () => void;
    await act(async () => {
      onPress();
      onPress();
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it("locks a lockedBarcode on arrival", async () => {
    mockRouteParams.value = { lockedBarcode: LOCKED };
    renderComponent(<ScanScreen />);
    await waitFor(() => {
      expect(mockApiRequest).toHaveBeenCalledWith("GET", barcodeUrl);
    });
  });

  it("consumes lockedBarcode once", async () => {
    mockRouteParams.value = { lockedBarcode: LOCKED };
    const { rerender } = renderComponent(<ScanScreen />);
    await waitFor(() => expect(barcodeFetches()).toHaveLength(1));
    mockIsFocused.value = false;
    await act(async () => {
      rerender(<ScanScreen />);
    });
    mockIsFocused.value = true;
    await act(async () => {
      rerender(<ScanScreen />);
    });
    expect(barcodeFetches()).toHaveLength(1);
  });

  it("ignores an invalid lockedBarcode", async () => {
    mockRouteParams.value = { lockedBarcode: "12" };
    renderComponent(<ScanScreen />);
    await act(async () => {});
    expect(
      mockApiRequest.mock.calls.filter((c) =>
        String(c[1]).startsWith("/api/nutrition/barcode/"),
      ),
    ).toHaveLength(0);
  });

  it("pick it myself carries the photo", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockRejectedValueOnce(
      new Error("classification failed"),
    );
    mockRouteParams.value = { mode: "smart" };
    const { rerender } = renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    const pick = await screen.findByLabelText("Pick it myself");
    await act(async () => {
      fireEvent.click(pick);
    });
    expect(mockReplace).toHaveBeenCalledWith("PhotoIntent", {
      imageUri: "file:///label.jpg",
    });
    // Released: the blur that follows must not delete the photo.
    mockIsFocused.value = false;
    await act(async () => {
      rerender(<ScanScreen />);
    });
    expect(mockDeleteAsync).not.toHaveBeenCalled();
  });

  it("holds the feed while classifying and on the smart cards", async () => {
    let resolveUpload!: (v: ReturnType<typeof hasBarcode>) => void;
    vi.mocked(uploadPhotoForAnalysis).mockReturnValueOnce(
      new Promise((r) => {
        resolveUpload = r;
      }),
    );
    mockRouteParams.value = { mode: "smart" };
    renderComponent(<ScanScreen />);
    expect(mockFeedHeld.values.at(-1)).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    expect(mockFeedHeld.values.at(-1)).toBe(true); // CLASSIFYING
    await act(async () => {
      resolveUpload(hasBarcode(LOCKED));
    });
    await screen.findByLabelText("Continue");
    expect(mockFeedHeld.values.at(-1)).toBe(true); // SMART_CONFIRMED
  });

  it("holds the feed on SMART_ERROR", async () => {
    vi.mocked(uploadPhotoForAnalysis).mockRejectedValueOnce(new Error("x"));
    mockRouteParams.value = { mode: "smart" };
    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    await screen.findByLabelText("Retake");
    expect(mockFeedHeld.values.at(-1)).toBe(true);
  });

  it("still holds the feed in BARCODE_LOCKED", async () => {
    mockRouteParams.value = { lockedBarcode: LOCKED };
    renderComponent(<ScanScreen />);
    await waitFor(() => expect(barcodeFetches()).toHaveLength(1));
    expect(mockFeedHeld.values.at(-1)).toBe(true);
  });

  it("no live barcode scanning in snap anything", async () => {
    mockRouteParams.value = { mode: "smart" };
    renderComponent(<ScanScreen />);
    const { Camera } = await import("react-native-vision-camera");
    const props = vi.mocked(Camera).mock.calls.at(-1)![0] as {
      outputs: unknown[];
    };
    // Photo output only: the barcode scanner output is never attached.
    expect(props.outputs).toHaveLength(1);
  });
});

describe("ScanScreen — leaving Scan mid-classification releases the shutter", () => {
  const okResult = {
    sessionId: null,
    intent: "auto" as const,
    foods: [],
    overallConfidence: 0.9,
    needsFollowUp: false,
    followUpQuestions: [],
    contentType: "prepared_meal" as const,
  };

  const setFocus = async (
    focused: boolean,
    rerender: (ui: React.ReactElement) => void,
  ) => {
    mockIsFocused.value = focused;
    mockNavigationObject.isFocused = () => focused;
    await act(async () => {
      rerender(<ScanScreen />);
    });
  };

  it("aborts the in-flight upload on blur and the first tap after returning captures", async () => {
    let settleFirst: (v: typeof okResult) => void = () => {};
    vi.mocked(uploadPhotoForAnalysis)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            settleFirst = resolve;
          }),
      )
      .mockImplementationOnce(() => new Promise(() => {}));
    mockRouteParams.value = { intent: UNKNOWN_INTENT };

    const { rerender } = renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    const firstSignal = vi.mocked(uploadPhotoForAnalysis).mock
      .calls[0][2] as AbortSignal;
    expect(firstSignal.aborted).toBe(false);

    await setFocus(false, rerender);
    expect(firstSignal.aborted).toBe(true);
    await setFocus(true, rerender);

    expect(
      screen.getByLabelText("Take photo").getAttribute("aria-disabled"),
    ).not.toBe("true");
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    expect(mockCapturePhotoToFile).toHaveBeenCalledTimes(2);

    // The abandoned upload finally settles: it must neither fail nor release
    // the guard of the capture that now owns it.
    await act(async () => {
      settleFirst(okResult);
    });
    expect(
      screen.getByLabelText("Take photo").getAttribute("aria-disabled"),
    ).toBe("true");
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    expect(mockCapturePhotoToFile).toHaveBeenCalledTimes(2);
  });

  // Before the upload starts there is no controller to abort, so a capture
  // still taking its photo (or running the picked-intent OCR) used to carry
  // on after the user left: it started an upload, or navigated, from a screen
  // they were no longer on.
  it("drops a capture whose photo lands after the user left Scan", async () => {
    let settlePhoto: (v: { filePath: string }) => void = () => {};
    mockCapturePhotoToFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settlePhoto = resolve;
        }),
    );
    mockRouteParams.value = { intent: UNKNOWN_INTENT };

    const { rerender } = renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    await setFocus(false, rerender);
    mockDeleteAsync.mockClear();
    await act(async () => {
      settlePhoto({ filePath: "/late.jpg" });
    });

    expect(vi.mocked(uploadPhotoForAnalysis)).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Retake")).toBeNull();
    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///late.jpg", {
      idempotent: true,
    });
  });

  it("drops a picked-intent capture whose OCR lands after the user left Scan", async () => {
    let settleOcr: (v: { text: string; blocks: [] }) => void = () => {};
    mockRecognizeText.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settleOcr = resolve;
        }),
    );
    mockFeatures.value = { menuScanner: true };
    mockRouteParams.value = { intent: "menu" };

    const { rerender } = renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });
    expect(mockRecognizeText).toHaveBeenCalledTimes(1);
    await setFocus(false, rerender);
    mockDeleteAsync.mockClear();
    mockNavigate.mockClear();
    await act(async () => {
      settleOcr({ text: "Soup 5.00", blocks: [] });
    });

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDeleteAsync).toHaveBeenCalledWith("file:///label.jpg", {
      idempotent: true,
    });
  });

  // Control for the test above: with the user still on Scan the same capture
  // does navigate, so the "no navigate" assertion is not vacuous.
  it("still routes a picked-intent capture when the user stayed on Scan", async () => {
    mockRecognizeText.mockResolvedValueOnce({ text: "Soup 5.00", blocks: [] });
    mockFeatures.value = { menuScanner: true };
    mockRouteParams.value = { intent: "menu" };

    renderComponent(<ScanScreen />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Take photo"));
    });

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith(
        "MenuScanResult",
        expect.anything(),
      ),
    );
  });
});
