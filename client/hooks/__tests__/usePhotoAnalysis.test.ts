// @vitest-environment jsdom
import React from "react";
import { AccessibilityInfo } from "react-native";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";

import { usePhotoAnalysis } from "../usePhotoAnalysis";
import {
  calculateTotals,
  confirmPhotoAnalysis,
  lookupNutritionByPrep,
  type FoodItem,
  type PhotoAnalysisResponse,
} from "@/lib/photo-upload";
import { ApiError } from "@/lib/api-error";
import { clearJobs, dropJob, getJobs } from "@/lib/jobs";
import { ErrorCode } from "@shared/constants/error-codes";

const {
  mockImpact,
  mockNotification,
  mockUploadPhotoForAnalysis,
  mockDeleteAsyncLegacy,
  mockGoBack,
  mockToastSuccess,
  mockIsFocused,
} = vi.hoisted(() => ({
  mockGoBack: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockIsFocused: vi.fn(() => true),
  mockImpact: vi.fn(),
  mockNotification: vi.fn(),
  mockUploadPhotoForAnalysis: vi.fn(),
  mockDeleteAsyncLegacy: vi.fn().mockResolvedValue(undefined),
}));

const navigation = {
  navigate: vi.fn(),
  goBack: mockGoBack,
  isFocused: mockIsFocused,
};
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => navigation,
  // Actually runs the focus-effect callback (and its returned cleanup) via a
  // real useEffect, instead of no-op'ing it — a no-op mock never executes the
  // cleanup closure, hiding bugs inside it from the whole test file (see
  // docs/solutions/logic-errors/expo-file-system-root-deleteasync-is-a-throwing-stub-2026-09-24.md).
  useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
}));

// The real cleanup imports from the /legacy subpath (see the solution doc
// above) — mock that path, not the package root, so this test's assertions
// match the production import id.
vi.mock("expo-file-system/legacy", () => ({
  deleteAsync: mockDeleteAsyncLegacy,
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: mockImpact,
    notification: mockNotification,
    selection: vi.fn(),
    disabled: false,
  }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: mockToastSuccess,
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

vi.mock("@/lib/photo-upload", () => ({
  uploadPhotoForAnalysis: mockUploadPhotoForAnalysis,
  submitFollowUp: vi.fn(),
  confirmPhotoAnalysis: vi.fn(),
  calculateTotals: vi.fn(() => ({
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
  })),
  lookupNutritionByPrep: vi.fn(),
}));

function makeResponse(
  overrides: Partial<PhotoAnalysisResponse> = {},
): PhotoAnalysisResponse {
  return {
    sessionId: "s1",
    intent: "log",
    foods: [],
    overallConfidence: 0.9,
    needsFollowUp: false,
    followUpQuestions: [],
    ...overrides,
  };
}

function renderUsePhotoAnalysis(
  imageUri: string,
  intent: "log" | "identify" = "log",
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
  return renderHook(() => usePhotoAnalysis(imageUri, intent), { wrapper });
}

beforeEach(() => {
  clearJobs();
  vi.clearAllMocks();
  mockIsFocused.mockReturnValue(true);
});

describe("usePhotoAnalysis — confidence-tiered completion haptic", () => {
  it("fires Success for a high-confidence result", async () => {
    mockUploadPhotoForAnalysis.mockResolvedValue(
      makeResponse({ overallConfidence: 0.9 }),
    );

    renderUsePhotoAnalysis("file://high.jpg");

    await waitFor(() =>
      expect(mockNotification).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Success,
      ),
    );
  });

  it("fires Warning for a medium-confidence result", async () => {
    mockUploadPhotoForAnalysis.mockResolvedValue(
      makeResponse({ overallConfidence: 0.6 }),
    );

    renderUsePhotoAnalysis("file://medium.jpg");

    await waitFor(() =>
      expect(mockNotification).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Warning,
      ),
    );
  });

  it("fires Warning (not silent) for a low-confidence result", async () => {
    mockUploadPhotoForAnalysis.mockResolvedValue(
      makeResponse({ overallConfidence: 0.2 }),
    );

    renderUsePhotoAnalysis("file://low.jpg");

    await waitFor(() =>
      expect(mockNotification).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Warning,
      ),
    );
  });
});

describe("usePhotoAnalysis — temp photo cleanup when the page closes", () => {
  // Reproduces the bug documented in
  // docs/solutions/logic-errors/expo-file-system-root-deleteasync-is-a-throwing-stub-2026-09-24.md:
  // the hook imports deleteAsync from the package root, whose export is a
  // throwing stub in the installed expo-file-system version, so this cleanup
  // has never actually deleted a file. The useFocusEffect mock above actually
  // runs the effect + its cleanup (via a real useEffect), so unmounting here
  // exercises the real cleanup closure end to end.
  it("deletes the photo via expo-file-system/legacy's deleteAsync when the screen unmounts", async () => {
    mockUploadPhotoForAnalysis.mockResolvedValue(makeResponse());

    const { result, unmount } = renderUsePhotoAnalysis(
      "file://cleanup-target.jpg",
    );

    await waitFor(() => expect(result.current.isAnalyzing).toBe(false));
    expect(mockDeleteAsyncLegacy).not.toHaveBeenCalled();

    unmount();

    expect(mockDeleteAsyncLegacy).toHaveBeenCalledWith(
      "file://cleanup-target.jpg",
      { idempotent: true },
    );
  });
});

describe("usePhotoAnalysis — a reading that goes on without the page", () => {
  const asks = { needsFollowUp: true, followUpQuestions: ["How big?"] };

  async function readyOnThePill(
    uri: string,
    response = makeResponse(asks),
  ): Promise<void> {
    let land = (_: PhotoAnalysisResponse) => {};
    mockUploadPhotoForAnalysis.mockReturnValueOnce(
      new Promise((resolve) => (land = resolve)),
    );
    const { unmount } = renderUsePhotoAnalysis(uri);
    await waitFor(() => expect(mockUploadPhotoForAnalysis).toHaveBeenCalled());
    unmount();
    land(response);
    await waitFor(() => expect(getJobs()[0]?.state).toBe("ready"));
    // The tap on the pill.
    dropJob(getJobs()[0].id);
  }

  it("shows the result at once, without uploading again or a second haptic", async () => {
    await readyOnThePill("file://later.jpg");
    const { result } = renderUsePhotoAnalysis("file://later.jpg");
    expect(result.current.isAnalyzing).toBe(false);
    expect(result.current.analysisResult?.sessionId).toBe("s1");
    expect(result.current.showFollowUp).toBe(true);
    await act(async () => {});
    expect(mockUploadPhotoForAnalysis).toHaveBeenCalledOnce();
    expect(mockNotification).not.toHaveBeenCalled();
  });

  it("says at once what fails in front, and later what had failed before", async () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    vi.useFakeTimers();
    try {
      mockUploadPhotoForAnalysis.mockRejectedValue(new Error("offline"));
      const first = renderUsePhotoAnalysis("file://said.jpg");
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(say).toHaveBeenCalledOnce();
      first.unmount();
      say.mockClear();

      const left = renderUsePhotoAnalysis("file://left.jpg");
      left.unmount();
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(getJobs()[0]?.state).toBe("failed");
      const opened = renderUsePhotoAnalysis("file://left.jpg");
      await act(() => vi.advanceTimersByTimeAsync(499));
      expect(say).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(say).toHaveBeenCalledExactlyOnceWith(opened.result.current.error);
    } finally {
      vi.useRealTimers();
      say.mockRestore();
    }
  });

  it("asks nothing from 30 minutes on, and still logs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await readyOnThePill("file://old.jpg", {
        ...makeResponse(asks),
        foods: [
          {
            name: "Toast",
            quantity: "1",
            confidence: 0.4,
            needsClarification: true,
            nutrition: null,
          },
        ],
      });
      vi.setSystemTime(Date.now() + 31 * 60_000);
      const { result } = renderUsePhotoAnalysis("file://old.jpg");
      expect(result.current.showFollowUp).toBe(false);
      vi.mocked(confirmPhotoAnalysis).mockResolvedValue({
        id: 1,
        productName: "Toast",
      });
      await act(() => result.current.handleLogSelected());
      expect(confirmPhotoAnalysis).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a question the server could no longer use when it is answered late", async () => {
    const { submitFollowUp } = await import("@/lib/photo-upload");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      mockUploadPhotoForAnalysis.mockResolvedValue(makeResponse(asks));
      const { result } = renderUsePhotoAnalysis("file://slow.jpg");
      await waitFor(() => expect(result.current.showFollowUp).toBe(true));
      vi.setSystemTime(Date.now() + 31 * 60_000);
      await act(() => result.current.handleFollowUpAnswer("How big?", "Big"));
      expect(result.current.showFollowUp).toBe(false);
      expect(submitFollowUp).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("never shows what was read for another choice, also when the new reading fails", async () => {
    let land = (_: PhotoAnalysisResponse) => {};
    mockUploadPhotoForAnalysis.mockReturnValueOnce(
      new Promise((resolve) => (land = resolve)),
    );
    const first = renderUsePhotoAnalysis("file://two.jpg", "identify");
    first.unmount();
    land({
      ...makeResponse(),
      foods: [
        {
          name: "Old",
          quantity: "1",
          confidence: 0.9,
          needsClarification: false,
          nutrition: null,
        },
      ],
    });
    await waitFor(() => expect(getJobs()[0]?.state).toBe("ready"));

    mockUploadPhotoForAnalysis.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderUsePhotoAnalysis("file://two.jpg");
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.foods).toEqual([]);
    expect(result.current.analysisResult).toBeNull();
  });

  it("asks nothing about a photo the server keeps no session for", async () => {
    mockUploadPhotoForAnalysis.mockResolvedValue(
      makeResponse({ ...asks, sessionId: null }),
    );
    const { result } = renderUsePhotoAnalysis("file://calories.jpg");
    await waitFor(() => expect(result.current.isAnalyzing).toBe(false));
    expect(result.current.showFollowUp).toBe(false);
  });

  it("leaves the feel to the pill when it lands under another page", async () => {
    mockIsFocused.mockReturnValue(false);
    mockUploadPhotoForAnalysis.mockResolvedValue(makeResponse());
    const { result } = renderUsePhotoAnalysis("file://under.jpg");
    await waitFor(() => expect(result.current.isAnalyzing).toBe(false));
    expect(mockNotification).not.toHaveBeenCalled();
  });

  it("tries the same picture again, and only goes back for one too large", async () => {
    mockUploadPhotoForAnalysis.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderUsePhotoAnalysis("file://again.jpg");
    await waitFor(() => expect(result.current.error).not.toBeNull());
    mockUploadPhotoForAnalysis.mockRejectedValueOnce(
      new ApiError("Upload failed: 413", ErrorCode.IMAGE_TOO_LARGE),
    );
    act(() => result.current.handleRetry());
    expect(result.current.isAnalyzing).toBe(true);
    expect(mockGoBack).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.error).toContain("too large"));
    act(() => result.current.handleRetry());
    expect(mockUploadPhotoForAnalysis).toHaveBeenCalledTimes(2);
    expect(mockGoBack).toHaveBeenCalledOnce();
  });
});

describe("usePhotoAnalysis — logging the selected foods", () => {
  const food = {
    name: "Toast",
    quantity: "2 slices",
    confidence: 0.9,
    needsClarification: false,
    nutrition: {
      name: "Toast",
      calories: 240,
      protein: 8,
      carbs: 44,
      fat: 3,
      fiber: 2,
      sugar: 4,
      sodium: 300,
      servingSize: "2 slices",
      source: "usda" as const,
    },
  };

  async function renderAnalyzed(
    foods: FoodItem[] = [food, { ...food, name: "Butter" }],
  ) {
    mockUploadPhotoForAnalysis.mockResolvedValue(makeResponse({ foods }));
    const hook = renderUsePhotoAnalysis("file://meal.jpg");
    await waitFor(() => expect(hook.result.current.selectedItems.size).toBe(2));
    // Drop the analysis-complete haptic so assertions see only the log path.
    mockNotification.mockClear();
    return hook;
  }

  it("selects every food and sets each prep to As Served once the foods arrive", async () => {
    const { result } = await renderAnalyzed();
    expect([...result.current.selectedItems]).toEqual([0, 1]);
    expect(result.current.prepMethods).toEqual({
      0: "As Served",
      1: "As Served",
    });
  });

  it("keeps the user's selection through a same-count edit; re-selects all when the count changes", async () => {
    const { submitFollowUp } = await import("@/lib/photo-upload");
    vi.mocked(submitFollowUp).mockResolvedValue(
      makeResponse({
        foods: [food, { ...food, name: "Butter" }, { ...food, name: "Jam" }],
      }),
    );
    const { result } = await renderAnalyzed();

    act(() => result.current.toggleItemSelection(0));
    act(() => result.current.handleEditFood(1, "name", "Salted butter"));
    expect([...result.current.selectedItems]).toEqual([1]);

    await act(async () => {
      await result.current.handleFollowUpAnswer("How much?", "Two");
    });
    expect([...result.current.selectedItems].sort()).toEqual([0, 1, 2]);
    expect(result.current.prepMethods).toEqual({
      0: "As Served",
      1: "As Served",
      2: "As Served",
    });
  });

  it("looks up a new prep method by food, with the portion to scale to", async () => {
    vi.mocked(lookupNutritionByPrep).mockResolvedValue({
      ...food.nutrition,
      calories: 310,
    });
    const { result } = await renderAnalyzed([
      { ...food, grams: 60 },
      { ...food, name: "Butter" },
    ]);

    await act(async () => {
      await result.current.handlePrepMethodChange(0, "Fried");
    });
    // No weight estimate: still a portion request, so the server marks it.
    await act(async () => {
      await result.current.handlePrepMethodChange(1, "Raw");
    });

    // The quantity stays out of the name: it makes the food match nothing.
    expect(vi.mocked(lookupNutritionByPrep).mock.calls).toEqual([
      ["Toast, fried", { quantity: "2 slices", grams: 60 }],
      ["Butter, raw", { quantity: "2 slices", grams: undefined }],
    ]);
    expect(result.current.foods[0].nutrition?.calories).toBe(310);
  });

  it("looks a new prep up by the database-style name, without its old prep", async () => {
    vi.mocked(lookupNutritionByPrep).mockResolvedValue(food.nutrition);
    const { result } = await renderAnalyzed([
      {
        ...food,
        name: "Grilled chicken breast",
        lookupName: "chicken, breast, grilled",
      },
      { ...food, name: "Butter" },
    ]);

    await act(async () => {
      await result.current.handlePrepMethodChange(0, "Roasted");
    });

    expect(vi.mocked(lookupNutritionByPrep).mock.calls[0][0]).toBe(
      "chicken, breast, roasted",
    );
  });

  it("looks a renamed food up by its new name, not the old food's lookup name", async () => {
    vi.mocked(lookupNutritionByPrep).mockResolvedValue(food.nutrition);
    const { result } = await renderAnalyzed([
      { ...food, name: "Chicken", lookupName: "chicken, breast, grilled" },
      { ...food, name: "Butter" },
    ]);

    // The card's Save always sends the name too: unchanged, it is the same food.
    act(() => {
      result.current.handleEditFood(0, "name", "Chicken");
      result.current.handleEditFood(0, "quantity", "2 pieces");
    });
    await act(async () => {
      await result.current.handlePrepMethodChange(0, "Baked");
    });
    act(() => result.current.handleEditFood(0, "name", "Tofu"));
    await act(async () => {
      await result.current.handlePrepMethodChange(0, "Raw");
    });

    expect(
      vi.mocked(lookupNutritionByPrep).mock.calls.map(([name]) => name),
    ).toEqual(["chicken, breast, baked", "Tofu, raw"]);
  });

  it("puts the analyzed nutrition back when the prep returns to As Served", async () => {
    vi.mocked(lookupNutritionByPrep).mockResolvedValue({
      ...food.nutrition,
      calories: 310,
    });
    const { result } = await renderAnalyzed();

    await act(async () => {
      await result.current.handlePrepMethodChange(0, "Fried");
    });
    expect(result.current.foods[0].nutrition?.calories).toBe(310);
    await act(async () => {
      await result.current.handlePrepMethodChange(0, "As Served");
    });

    expect(result.current.foods[0].nutrition?.calories).toBe(240);
  });

  it.each([
    ["finds nothing", () => Promise.resolve(null)],
    ["fails", () => Promise.reject(new Error("503: upstream"))],
  ])(
    "does not keep the previous prep's nutrition when a lookup %s",
    async (_case, answer) => {
      const { logger } = await import("@/lib/logger");
      const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
      try {
        vi.mocked(lookupNutritionByPrep)
          .mockResolvedValueOnce({ ...food.nutrition, calories: 310 })
          .mockImplementationOnce(answer);
        const { result } = await renderAnalyzed();

        await act(async () => {
          await result.current.handlePrepMethodChange(0, "Fried");
        });
        await act(async () => {
          await result.current.handlePrepMethodChange(0, "Steamed");
        });

        expect(result.current.foods[0].nutrition?.calories).toBe(240);
        expect(result.current.prepLoading[0]).toBe(false);
      } finally {
        errorSpy.mockRestore();
      }
    },
  );

  it("stays loading when an older lookup lands before the newer one", async () => {
    const answers: ((n: typeof food.nutrition) => void)[] = [];
    vi.mocked(lookupNutritionByPrep).mockImplementation(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    const { result } = await renderAnalyzed();

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.handlePrepMethodChange(0, "Fried");
      second = result.current.handlePrepMethodChange(0, "Steamed");
    });
    await act(async () => {
      answers[0]({ ...food.nutrition, calories: 310 });
      await first;
    });
    expect(result.current.prepLoading[0]).toBe(true);
    expect(result.current.foods[0].nutrition?.calories).toBe(240);

    await act(async () => {
      answers[1]({ ...food.nutrition, calories: 250 });
      await second;
    });
    expect(result.current.prepLoading[0]).toBe(false);
    expect(result.current.foods[0].nutrition?.calories).toBe(250);
  });

  it("ignores a lookup that lands after the prep method changed again", async () => {
    let answer!: (n: typeof food.nutrition) => void;
    vi.mocked(lookupNutritionByPrep).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { result } = await renderAnalyzed();

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handlePrepMethodChange(0, "Fried");
    });
    await act(async () => {
      await result.current.handlePrepMethodChange(0, "As Served");
      answer({ ...food.nutrition, calories: 310 });
      await pending;
    });

    expect(result.current.foods[0].nutrition?.calories).toBe(240);
    expect(result.current.prepLoading[0]).toBe(false);
  });

  it("won't log a selected food while its new prep is being looked up", async () => {
    let answer!: (n: typeof food.nutrition) => void;
    vi.mocked(lookupNutritionByPrep).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    vi.mocked(confirmPhotoAnalysis).mockResolvedValue({
      id: 1,
      productName: "Toast, Butter",
    });
    const { result } = await renderAnalyzed();
    expect(result.current.isPrepPending).toBe(false);

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.handlePrepMethodChange(0, "Fried");
    });
    expect(result.current.isPrepPending).toBe(true);
    await act(async () => {
      await result.current.handleLogSelected();
    });
    expect(confirmPhotoAnalysis).not.toHaveBeenCalled();

    await act(async () => {
      answer({ ...food.nutrition, calories: 310 });
      await pending;
    });
    expect(result.current.isPrepPending).toBe(false);
    await act(async () => {
      await result.current.handleLogSelected();
    });
    expect(confirmPhotoAnalysis).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        foods: [
          expect.objectContaining({ name: "Toast", calories: 310 }),
          expect.objectContaining({ name: "Butter", calories: 240 }),
        ],
        preparationMethods: [{ name: "Toast", method: "Fried" }],
      }),
    );
  });

  it("keeps holding when the same prep is picked again and its first lookup fails", async () => {
    const { logger } = await import("@/lib/logger");
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      const calls: {
        resolve: (n: typeof food.nutrition) => void;
        reject: (err: Error) => void;
      }[] = [];
      vi.mocked(lookupNutritionByPrep).mockImplementation(
        () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
      );
      const { result } = await renderAnalyzed();

      const pending: Promise<void>[] = [];
      act(() => {
        for (const method of ["Fried", "Grilled", "Fried"]) {
          pending.push(result.current.handlePrepMethodChange(0, method));
        }
      });
      await act(async () => {
        calls[0].reject(new Error("timed out"));
        await pending[0];
      });
      expect(result.current.isPrepPending).toBe(true);

      await act(async () => {
        calls[2].resolve({ ...food.nutrition, calories: 310 });
        await pending[2];
      });
      expect(result.current.isPrepPending).toBe(false);
      expect(result.current.foods[0].nutrition?.calories).toBe(310);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("tells screen readers once that the numbers are updating", async () => {
    const announceSpy = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    try {
      let answer!: (n: typeof food.nutrition) => void;
      vi.mocked(lookupNutritionByPrep).mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const { result } = await renderAnalyzed();
      expect(announceSpy).not.toHaveBeenCalled();

      let pending!: Promise<void>;
      act(() => {
        pending = result.current.handlePrepMethodChange(0, "Fried");
      });
      await act(async () => {
        answer(food.nutrition);
        await pending;
      });
      expect(announceSpy).toHaveBeenCalledExactlyOnceWith("Updating nutrition");
    } finally {
      announceSpy.mockRestore();
    }
  });

  it("doesn't hold the log for a food that isn't selected", async () => {
    vi.mocked(lookupNutritionByPrep).mockReturnValue(new Promise(() => {}));
    const { result } = await renderAnalyzed();

    act(() => {
      void result.current.handlePrepMethodChange(0, "Fried");
    });
    expect(result.current.isPrepPending).toBe(true);
    act(() => result.current.toggleItemSelection(0));
    expect(result.current.isPrepPending).toBe(false);
  });

  // R48: these direct-call catch blocks bypass MutationCache.onError, so a
  // systematic 5xx / contract break was invisible off-device.
  it("reports a failed prep-method lookup (keeps the previous nutrition)", async () => {
    const { logger } = await import("@/lib/logger");
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      const boom = new Error("500: upstream");
      vi.mocked(lookupNutritionByPrep).mockRejectedValue(boom);
      const { result } = await renderAnalyzed();

      await act(async () => {
        await result.current.handlePrepMethodChange(0, "Fried");
      });

      expect(errorSpy).toHaveBeenCalledWith("Prep-method lookup failed", boom);
      expect(result.current.foods[0].nutrition?.calories).toBe(240);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("reports a failed follow-up refinement (continues without it)", async () => {
    const { logger } = await import("@/lib/logger");
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
    try {
      const { submitFollowUp } = await import("@/lib/photo-upload");
      const boom = new Error("500: upstream");
      vi.mocked(submitFollowUp).mockRejectedValue(boom);
      const { result } = await renderAnalyzed();

      await act(async () => {
        await result.current.handleFollowUpAnswer("How much?", "Two");
      });

      expect(errorSpy).toHaveBeenCalledWith(
        "Photo follow-up refinement failed",
        boom,
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("confirms the log with a calorie toast and leaves the haptic to it", async () => {
    vi.mocked(calculateTotals).mockReturnValue({
      calories: 479.6,
      protein: 16,
      carbs: 88,
      fat: 6,
    });
    vi.mocked(confirmPhotoAnalysis).mockResolvedValue({
      id: 1,
      productName: "Toast, Butter",
    });
    const { result } = await renderAnalyzed();

    await act(async () => {
      await result.current.handleLogSelected();
    });

    expect(mockToastSuccess).toHaveBeenCalledWith("Added · 480 kcal");
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    // The toast fires the Success haptic itself.
    expect(mockNotification).not.toHaveBeenCalled();
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it("never shows the server's error text when the log fails", async () => {
    vi.mocked(confirmPhotoAnalysis).mockRejectedValue(
      new ApiError("relation scanned_items violates constraint", "INTERNAL"),
    );
    const { result } = await renderAnalyzed();

    await act(async () => {
      await result.current.handleLogSelected();
    });

    expect(result.current.error).toBe(
      "Couldn't save this meal. Please try again.",
    );
    expect(result.current.error).not.toContain("scanned_items");
    expect(mockNotification).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Error,
    );
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
    // Selection survives so the user can retry.
    expect(result.current.selectedItems.size).toBe(2);
  });

  it("logs again, and keeps the meal, when that is what failed", async () => {
    vi.mocked(confirmPhotoAnalysis)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ id: 1, productName: "Toast" });
    const { result } = await renderAnalyzed();
    await act(() => result.current.handleLogSelected());
    expect(result.current.error).toBe(
      "Couldn't save this meal. Please try again.",
    );
    await act(async () => result.current.handleRetry());
    expect(confirmPhotoAnalysis).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
    expect(mockUploadPhotoForAnalysis).toHaveBeenCalledOnce();
  });

  it("explains a rate limit instead of the generic failure", async () => {
    vi.mocked(confirmPhotoAnalysis).mockRejectedValue(
      new ApiError("Too many requests", ErrorCode.RATE_LIMITED),
    );
    const { result } = await renderAnalyzed();

    await act(async () => {
      await result.current.handleLogSelected();
    });

    expect(result.current.error).toBe(
      "Too many requests. Please wait a moment and try again.",
    );
  });
});

describe("usePhotoAnalysis — analysis failure copy", () => {
  async function failWith(err: unknown) {
    mockUploadPhotoForAnalysis.mockRejectedValue(err);
    const hook = renderUsePhotoAnalysis("file://meal.jpg");
    await waitFor(() => expect(hook.result.current.error).not.toBeNull());
    return hook.result.current.error;
  }

  it("never shows the thrown error's text", async () => {
    const error = await failWith(
      new ApiError("Upload failed: 500", "INTERNAL"),
    );
    expect(error).toBe("Couldn't analyze this photo. Please try again.");
    expect(mockNotification).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Error,
    );
  });

  it("treats non-API failures (network, auth, bad response) as generic", async () => {
    expect(await failWith(new TypeError("Network request failed"))).toBe(
      "Couldn't analyze this photo. Please try again.",
    );
  });

  it.each([
    [
      ErrorCode.LIMIT_REACHED,
      "You've reached today's scan limit. Try again tomorrow, or upgrade for unlimited scans.",
    ],
    [
      ErrorCode.RATE_LIMITED,
      "Too many requests. Please wait a moment and try again.",
    ],
    [
      ErrorCode.IMAGE_TOO_LARGE,
      "This photo is too large to analyze. Please try another.",
    ],
    [
      "SESSION_LIMIT_REACHED",
      "Too many scans in progress. Please wait a moment and try again.",
    ],
    [
      "USER_SESSION_LIMIT",
      "Too many scans in progress. Please wait a moment and try again.",
    ],
  ])("explains %s", async (code, copy) => {
    expect(await failWith(new ApiError("Upload failed: 429", code))).toBe(copy);
  });
});
