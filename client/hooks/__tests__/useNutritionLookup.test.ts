// @vitest-environment jsdom
import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { useNutritionLookup } from "../useNutritionLookup";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";
import { getServingContextLabel } from "@/components/nutrition/nutrition-detail-utils";
import { ApiError } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";

const {
  mockGoBack,
  mockReset,
  mockPopTo,
  mockToastError,
  mockToastSuccess,
  mockApiRequest,
  mockNotification,
} = vi.hoisted(() => ({
  mockGoBack: vi.fn(),
  mockReset: vi.fn(),
  mockPopTo: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockApiRequest: vi.fn(),
  mockNotification: vi.fn(),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    goBack: mockGoBack,
    reset: mockReset,
    popTo: mockPopTo,
  }),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuthContext: () => ({ user: { id: 1 } }),
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ notification: mockNotification, impact: vi.fn() }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: mockToastSuccess,
    error: mockToastError,
    info: vi.fn(),
  }),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
  getApiUrl: () => "http://localhost:3000",
}));

vi.mock("@/lib/token-storage", () => ({
  tokenStorage: { get: vi.fn(), set: vi.fn(), clear: vi.fn() },
}));

describe("useNutritionLookup — addToLogMutation error surfacing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks keeps implementations; drop any mockImplementation a test
    // set so it can't answer the next test's requests.
    mockApiRequest.mockReset();
  });

  it("surfaces an error toast when POST /api/scanned-items fails", async () => {
    mockApiRequest.mockRejectedValueOnce(new Error("network down"));
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ imageUri: "photo.jpg" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleAddToLog();
    });

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it("shows a rate-limit-specific message when the server throttles the request", async () => {
    mockApiRequest.mockRejectedValueOnce(
      new ApiError("429: Too Many Requests", ErrorCode.RATE_LIMITED),
    );
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ imageUri: "photo.jpg" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleAddToLog();
    });

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Too many requests. Please wait a moment and try again.",
      ),
    );
  });

  it("does not show an error toast and resets to Today on success", async () => {
    mockApiRequest.mockResolvedValueOnce({
      json: async () => ({ id: 1 }),
    });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ imageUri: "photo.jpg" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleAddToLog();
    });

    // NutritionDetail is pushed from inside the scan fullScreenModal, so
    // goBack() would pop to the live camera — see Task 7 (D5 fix). It must be a
    // POP, not a reset: reaching Main means dismissing two stacked native modal
    // presentations, and `reset` silently no-ops there on iOS (device-verified
    // 2026-07-30). See the sibling test in useNutritionLookup.labelRead.test.tsx
    // for the full rationale.
    await waitFor(() =>
      expect(mockPopTo).toHaveBeenCalledWith("Main", { screen: "HomeTab" }),
    );
    // Cardinality alongside the argument check — `toHaveBeenCalledWith` alone
    // passes for a double pop, which would flash Today twice and re-run the
    // navigator's mount effects.
    expect(mockPopTo).toHaveBeenCalledTimes(1);
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("confirms the log with a calorie toast and leaves the haptic to it", async () => {
    // Keyed on the method: a named product also fires a micronutrient GET,
    // which would otherwise consume a one-shot mock meant for the POST.
    mockApiRequest.mockImplementation(async (method: string) => ({
      json: async () => (method === "POST" ? { id: 1 } : {}),
    }));
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ imageUri: "photo.jpg" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => {
      result.current.setNutrition({
        productName: "Oat bar",
        servingSize: "1 bar",
        calories: 212.6,
      });
    });

    await act(async () => {
      result.current.handleAddToLog();
    });

    await waitFor(() =>
      expect(mockToastSuccess).toHaveBeenCalledWith("Added · 213 kcal"),
    );
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    // The toast fires the Success haptic itself — a second one here would
    // double-buzz.
    expect(mockNotification).not.toHaveBeenCalled();
  });

  // P1-2026-09-23: addToLogMutation used to invalidate only scannedItems and
  // dailySummary on a real online success, leaving Home's calorie header
  // (useDailyBudget) stale.
  it("invalidates /api/daily-budget on a successful online log", async () => {
    mockApiRequest.mockResolvedValueOnce({
      json: async () => ({ id: 1 }),
    });
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(
      () => useNutritionLookup({ imageUri: "photo.jpg" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleAddToLog();
    });

    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["/api/daily-budget"],
      }),
    );
  });
});

describe("useNutritionLookup — isPer100g regression (P2-2026-07-14)", () => {
  const mockServerFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockServerFetch);
    // Non-critical follow-up call inside fetchBarcodeData — resolve it so it
    // doesn't throw noise; the hook already treats its failure as harmless.
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: async () => ({ hasFrontLabelData: false }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not mark a real, scaled serving size as per-100g (Cherry Coke case)", async () => {
    // Server response shaped like the fixed barcode-lookup service: a real
    // serving size (355ml) was parsed and used to scale the values, and
    // isServingDataTrusted correctly reflects that — independent of whether
    // a secondary source (CNF/USDA) cross-validated the calorie count.
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        productName: "Cherry Coke",
        brandName: "Coca-Cola",
        barcode: "049000028911",
        per100g: { calories: 23, protein: 0, carbs: 5.8, fat: 0 },
        perServing: { calories: 82, protein: 0, carbs: 20.6, fat: 0 },
        servingInfo: {
          displayLabel: "355 ml",
          grams: 355,
          wasCorrected: false,
        },
        isServingDataTrusted: true,
        source: "openfoodfacts",
      }),
    });

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "049000028911" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Formula under regression guard: !isServingDataTrusted && !wasCorrected
    // = !true && !false = false — must NOT show "(per 100g)".
    expect(result.current.isPer100g).toBe(false);
  });

  it("marks a product with no serving-size data at all as per-100g", async () => {
    // No real serving data existed to scale — the legitimate case where the
    // per-100g/"Check package" treatment must be preserved.
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        productName: "Mystery Snack",
        brandName: "GenericBrand",
        barcode: "012345678905",
        per100g: { calories: 400, protein: 5, carbs: 60, fat: 10 },
        perServing: { calories: 400, protein: 5, carbs: 60, fat: 10 },
        servingInfo: {
          displayLabel: "100g",
          grams: 100,
          wasCorrected: false,
        },
        isServingDataTrusted: false,
        source: "openfoodfacts",
      }),
    });

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "012345678905" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Formula under regression guard: !isServingDataTrusted && !wasCorrected
    // = !false && !false = true — the per-100g/Check-package treatment shows.
    expect(result.current.isPer100g).toBe(true);
  });

  it("does not mark a corrected (estimated) serving as per-100g", async () => {
    // Discriminates the full two-term formula from a `!isServingDataTrusted`-
    // only simplification: isServingDataTrusted is false (correctly — the
    // serving was estimated, not real), but wasCorrected is true, so the
    // full formula (`!isServingDataTrusted && !wasCorrected`) still evaluates
    // to false. A simplified `!isServingDataTrusted` alone would wrongly
    // evaluate to true here and mislabel an already-scaled estimate as
    // per-100g — this test fails under that regression.
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        productName: "Hot Chocolate K-Cup Pods",
        brandName: undefined,
        barcode: "0663447217174",
        per100g: { calories: 400, protein: 5, carbs: 80, fat: 5 },
        perServing: { calories: 60, protein: 0.8, carbs: 12, fat: 0.8 },
        servingInfo: {
          displayLabel: "~15g (estimated)",
          grams: 15,
          wasCorrected: true,
          correctionReason:
            "Original serving (236g) appears to be the full package — adjusted to ~15g.",
        },
        isServingDataTrusted: false,
        source: "openfoodfacts",
      }),
    });

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "0663447217174" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Formula under regression guard: !isServingDataTrusted && !wasCorrected
    // = !false && !true = false — must NOT show "(per 100g)".
    expect(result.current.isPer100g).toBe(false);
  });
});

describe("useNutritionLookup — trust-the-label override (Task 5)", () => {
  const mockServerFetch = vi.fn();

  // Minimal-but-complete buildBarcodeResponseBody-shaped body — the hook
  // reads perServing/servingInfo/etc. off the OK response before it ever
  // looks at `conflict`, so a partial body would throw before assertions run.
  function baseBody(overrides: Record<string, unknown> = {}) {
    return {
      productName: "Cherry Coke",
      brandName: "Coca-Cola",
      barcode: "06772408",
      perServing: {
        calories: 39,
        protein: 0,
        carbs: 10,
        fat: 0,
        fiber: 0,
        sugar: 10,
        sodium: 5,
        saturatedFat: 0,
        transFat: 0,
        cholesterol: 0,
        caffeine: 10,
      },
      per100g: { calories: 11, protein: 0, carbs: 2.8, fat: 0 },
      servingInfo: { displayLabel: "355 ml", grams: 355, wasCorrected: false },
      isServingDataTrusted: true,
      imageUrl: undefined,
      novaGroup: 4,
      nutriScore: "e",
      flags: [{ id: "processing:ultra" }],
      verificationLevel: "unverified",
      ...overrides,
    };
  }

  function mockBarcodeFetch(overrides: Record<string, unknown> = {}) {
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => baseBody(overrides),
    });
    return mockServerFetch;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockServerFetch);
    // Non-critical follow-up call inside fetchBarcodeData — resolve it so it
    // doesn't derail the barcode-path assertions under test.
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: async () => ({ hasFrontLabelData: false }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs to the barcode endpoint with labelNutrition when the label is readable", async () => {
    const fetchSpy = mockBarcodeFetch();
    const { wrapper } = createQueryWrapper();
    renderHook(
      () =>
        useNutritionLookup({
          barcode: "06772408",
          ocrText: "Per 355 mL\nCalories 150\nSugars / Sucres 39 g",
        }),
      { wrapper },
    );

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const call = fetchSpy.mock.calls.at(-1)!;
    expect(call[1]?.method).toBe("POST");
    const body = JSON.parse(call[1]!.body as string);
    expect(body.labelNutrition.totalSugars).toBe(39);
    // All five VALUE keys must be present (the server schema is `.nullable()`
    // but not `.optional()` for those — an omitted key 400s the whole request),
    // plus `directReads`, the OCR provenance the server needs to decide whether
    // it may compare `saturatedFat` against the database record.
    expect(Object.keys(body.labelNutrition).sort()).toEqual(
      [
        "calories",
        "directReads",
        "saturatedFat",
        "servingSize",
        "totalFat",
        "totalSugars",
      ].sort(),
    );
    // And it carries the real parse, not an empty placeholder: this panel reads
    // calories and sugars off actual glyphs. `saturatedFat` has no line here at
    // all, so it is absent from the list as well as null — nothing about a
    // missing field may look like a direct read.
    expect(body.labelNutrition.directReads.sort()).toEqual(
      ["calories", "totalSugars"].sort(),
    );
  });

  it("GETs (no POST) when ocrText is absent or unreadable", async () => {
    const fetchSpy = mockBarcodeFetch();
    const { wrapper } = createQueryWrapper();
    renderHook(
      () =>
        useNutritionLookup({ barcode: "06772408", ocrText: "blurry nothing" }),
      { wrapper },
    );

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    expect(fetchSpy.mock.calls.at(-1)![1]?.method ?? "GET").toBe("GET");
  });

  it("GETs (no POST) when ocrText param is not provided at all", async () => {
    const fetchSpy = mockBarcodeFetch();
    const { wrapper } = createQueryWrapper();
    renderHook(() => useNutritionLookup({ barcode: "06772408" }), { wrapper });

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    expect(fetchSpy.mock.calls.at(-1)![1]?.method ?? "GET").toBe("GET");
  });

  it("exposes conflict and toggles nutrition+flags between DB and label", async () => {
    mockBarcodeFetch({
      conflict: {
        fields: ["sugar"],
        label: baseBody({
          perServing: {
            calories: 150,
            protein: 0,
            carbs: 39,
            fat: 0,
            fiber: 0,
            sugar: 39,
            sodium: 5,
            saturatedFat: 0,
            transFat: 0,
            cholesterol: 0,
            caffeine: 10,
          },
          flags: [{ id: "processing:ultra" }, { id: "nutrient:sugar" }],
        }),
      },
    });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () =>
        useNutritionLookup({
          barcode: "06772408",
          ocrText: "Per 355 mL\nCalories 150\nSugars / Sucres 39 g",
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.conflict).not.toBeNull());
    // Health-facing default: trust the label.
    expect(result.current.activeSource).toBe("label");
    expect(result.current.nutrition?.calories).toBe(150);
    expect(result.current.flags.map((f) => f.id)).toContain("nutrient:sugar");
    expect(result.current.dbNutrition?.calories).toBe(39);

    act(() => result.current.chooseSource("database"));
    expect(result.current.nutrition?.calories).toBe(39);
    expect(result.current.activeSource).toBe("database");

    act(() => result.current.chooseSource("label"));
    expect(result.current.nutrition?.calories).toBe(150);
    expect(result.current.activeSource).toBe("label");
  });

  it("swaps serving-control state so a serving edit rescales from the ACTIVE source's per-100g", async () => {
    mockBarcodeFetch({
      // DB per-100g calories = 11 (baseBody default = the wrong Cherry Coke entry)
      conflict: {
        fields: ["calories", "sugar"],
        label: baseBody({
          perServing: {
            calories: 150,
            protein: 0,
            carbs: 39,
            fat: 0,
            fiber: 0,
            sugar: 39,
            sodium: 5,
            saturatedFat: 0,
            transFat: 0,
            cholesterol: 0,
            caffeine: 10,
          },
          // Label per-100g is DISTINCT from the DB's (42 vs 11) so a rescale
          // reveals which source's per-100g the serving controls are using.
          per100g: { calories: 42, protein: 0, carbs: 11, fat: 0 },
          flags: [{ id: "processing:ultra" }, { id: "nutrient:sugar" }],
        }),
      },
    });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () =>
        useNutritionLookup({
          barcode: "06772408",
          ocrText: "Per 355 mL\nCalories 150\nSugars / Sucres 39 g",
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.conflict).not.toBeNull());
    // Default is the label → serving controls must scale from the LABEL per-100g.
    expect(result.current.activeSource).toBe("label");
    expect(result.current.validatedData?.per100g.calories).toBe(42);
    act(() => result.current.recalculateNutrition(100, 1));
    expect(result.current.nutrition?.calories).toBe(42); // label per-100g, NOT the DB's 11

    // Toggling to the DB moves the serving-control source with it.
    act(() => result.current.chooseSource("database"));
    expect(result.current.validatedData?.per100g.calories).toBe(11);
    act(() => result.current.recalculateNutrition(100, 1));
    expect(result.current.nutrition?.calories).toBe(11);
  });

  it("does not surface a conflict when the server returns none", async () => {
    mockBarcodeFetch();
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () =>
        useNutritionLookup({
          barcode: "06772408",
          ocrText: "Per 355 mL\nCalories 150\nSugars / Sucres 39 g",
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.conflict).toBeNull();
    expect(result.current.activeSource).toBe("database");
  });

  // Characterization test added for P1-2026-09-23 (atomic lookup state
  // refactor): pins the current asymmetry — `correctionNotice` always comes
  // from the DB leg's servingInfo, even when the label is the ACTIVE
  // (displayed) source and carries its OWN, different correction.
  it("correctionNotice comes from the DB's servingInfo, not the label's, even though the label is active", async () => {
    mockBarcodeFetch({
      servingInfo: {
        displayLabel: "355 ml",
        grams: 355,
        wasCorrected: true,
        correctionReason: "DB serving corrected",
      },
      conflict: {
        fields: ["calories"],
        label: baseBody({
          perServing: {
            calories: 150,
            protein: 0,
            carbs: 39,
            fat: 0,
            fiber: 0,
            sugar: 39,
            sodium: 5,
            saturatedFat: 0,
            transFat: 0,
            cholesterol: 0,
            caffeine: 10,
          },
          servingInfo: {
            displayLabel: "1 can (355 mL)",
            grams: 355,
            wasCorrected: true,
            correctionReason: "Label serving corrected",
          },
        }),
      },
    });

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () =>
        useNutritionLookup({
          barcode: "06772408",
          ocrText: "Per 355 mL\nCalories 150\nSugars / Sucres 39 g",
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.conflict).not.toBeNull());
    expect(result.current.activeSource).toBe("label");
    expect(result.current.nutrition?.calories).toBe(150);
    expect(result.current.correctionNotice).toBe("DB serving corrected");
  });
});

describe("useNutritionLookup — isBeverage (Task 8)", () => {
  const mockServerFetch = vi.fn();

  // Minimal-but-complete buildBarcodeResponseBody-shaped body — the hook
  // reads perServing/servingInfo/etc. off the OK response before it ever
  // looks at isBeverage, so a partial body would throw before assertions run.
  function baseBody(overrides: Record<string, unknown> = {}) {
    return {
      productName: "Cherry Coke",
      brandName: "Coca-Cola",
      barcode: "06772408",
      perServing: {
        calories: 39,
        protein: 0,
        carbs: 10,
        fat: 0,
        fiber: 0,
        sugar: 10,
        sodium: 5,
        saturatedFat: 0,
        transFat: 0,
        cholesterol: 0,
        caffeine: 10,
      },
      per100g: { calories: 11, protein: 0, carbs: 2.8, fat: 0 },
      servingInfo: { displayLabel: "355 ml", grams: 355, wasCorrected: false },
      isServingDataTrusted: true,
      imageUrl: undefined,
      flags: [],
      verificationLevel: "unverified",
      ...overrides,
    };
  }

  function mockBarcodeFetch(overrides: Record<string, unknown> = {}) {
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => baseBody(overrides),
    });
    return mockServerFetch;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockServerFetch);
    // Non-critical follow-up calls inside fetchBarcodeData (front-label
    // verification) and the micronutrients query — resolve
    // them so they don't derail the isBeverage assertions under test.
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: async () => ({
        hasFrontLabelData: false,
        foodName: "Leftover chili",
        micronutrients: [],
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exposes isBeverage from a successful barcode response", async () => {
    mockBarcodeFetch({ isBeverage: true });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "06772408" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isBeverage).toBe(true);
  });

  it("exposes false from a successful barcode response with a categorized non-beverage", async () => {
    // `false` is a real signal, not the absence of one — Task 4 emits it
    // whenever the server DOES have category data and the product isn't a
    // drink, which is the majority path for categorized food. `toBe`, not
    // `toBeFalsy`: the latter also passes on null and would hide a
    // false→null collapse regression.
    mockBarcodeFetch({ isBeverage: false });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "06772408" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isBeverage).toBe(false);
  });

  it("exposes null when isBeverage is absent from the response (USDA-only shape)", async () => {
    // The normal path for uncategorized products now that the server omits
    // the key rather than sending false. Null means "no signal", which
    // resolveBasis treats as unknown rather than defaulting to food.
    mockBarcodeFetch();
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "06772408" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isBeverage).toBeNull();
  });

  it("exposes null when isBeverage is present but not a boolean", async () => {
    // The response is consumed as untyped json(); a wire field must be
    // narrowed at the boundary, not trusted.
    mockBarcodeFetch({ isBeverage: "true" });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "06772408" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isBeverage).toBeNull();
  });

  it("exposes null on the image-entry path, which never runs the barcode handler", async () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ imageUri: "file:///manual.jpg" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    // The imageUri branch never calls fetchBarcodeData, so isBeverage keeps
    // its null initialiser. This assertion moved off the saved-item path when
    // that branch was removed (2026-09-17); imageUri is the surviving entry
    // mode that reaches the hook without a barcode lookup.
    expect(result.current.isBeverage).toBeNull();
    expect(mockServerFetch).not.toHaveBeenCalled();
  });

  it("resets isBeverage to null on a re-fetch (same hook instance) that takes a non-success path", async () => {
    // `isBeverage` is written ONLY in the `serverRes.ok` branch, so it needs
    // its own entry in the per-lookup reset block alongside `flags`,
    // `conflict`, `labelUsed`, etc. — otherwise a re-fetch on the same hook
    // instance (e.g. a mounted screen handed a new barcode) leaks the PRIOR
    // product's classification into every non-success exit.
    mockBarcodeFetch({ isBeverage: true });
    const { wrapper } = createQueryWrapper();
    const { result, rerender } = renderHook(
      ({ barcode }: { barcode: string }) => useNutritionLookup({ barcode }),
      { wrapper, initialProps: { barcode: "06772408" } },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isBeverage).toBe(true);

    // Second barcode: the server fetch fails outright — landing on the
    // total-outage path,
    // which never touches `isBeverage`. Without the reset, the hook would
    // still be reporting the FIRST product's `true` here.
    mockServerFetch.mockRejectedValueOnce(new Error("network down"));

    rerender({ barcode: "00000000" });

    await waitFor(() =>
      expect(result.current.nutrition?.barcode).toBe("00000000"),
    );
    expect(result.current.isBeverage).toBeNull();
  });
});

describe("useNutritionLookup — correctionNotice/isPer100g reset per lookup (P2-2026-09-23)", () => {
  // Out-of-contract file (not in this todo's Scope Contract): needed for AC #4.
  // `NutritionDetailScreen.test.tsx` mocks the hook's return value directly
  // (`renderScan`), so no edit there can ever exercise `fetchBarcodeData`'s
  // reset block or go red on this bug — only a real hook render can.
  const mockServerFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockServerFetch);
    // Non-critical follow-up call inside fetchBarcodeData — resolve it so it
    // doesn't throw noise; the hook already treats its failure as harmless.
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: async () => ({ hasFrontLabelData: false }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resets correctionNotice to null on a re-fetch (same hook instance) that takes a non-success path", async () => {
    // `correctionNotice` is written ONLY on a successful lookup whose
    // `servingInfo.wasCorrected` is true, so it needs its own entry in the
    // per-lookup reset block alongside `flags`, `conflict`, `isBeverage`,
    // etc. — otherwise a re-fetch on the same hook instance (e.g. a mounted
    // screen handed a new barcode after a label retake) leaks the PRIOR
    // product's correction notice into every non-success exit, including one
    // that also sets `error` — the two-announce collision this todo closes.
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        productName: "Hot Chocolate K-Cup Pods",
        brandName: undefined,
        barcode: "0663447217174",
        per100g: { calories: 400, protein: 5, carbs: 80, fat: 5 },
        perServing: { calories: 60, protein: 0.8, carbs: 12, fat: 0.8 },
        servingInfo: {
          displayLabel: "~15g (estimated)",
          grams: 15,
          wasCorrected: true,
          correctionReason:
            "Original serving (236g) appears to be the full package — adjusted to ~15g.",
        },
        isServingDataTrusted: false,
        source: "openfoodfacts",
      }),
    });

    const { wrapper } = createQueryWrapper();
    const { result, rerender } = renderHook(
      ({ barcode }: { barcode: string }) => useNutritionLookup({ barcode }),
      { wrapper, initialProps: { barcode: "0663447217174" } },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.correctionNotice).toMatch(/adjusted/i);

    // Second barcode: the server fetch fails outright — landing on the
    // total-outage path,
    // which never touches `correctionNotice`. Without the reset, the hook
    // would still be reporting the FIRST product's stale notice here.
    mockServerFetch.mockRejectedValueOnce(new Error("network down"));

    rerender({ barcode: "00000000" });

    await waitFor(() =>
      expect(result.current.nutrition?.barcode).toBe("00000000"),
    );
    expect(result.current.correctionNotice).toBeNull();
  });

  it("resets isPer100g to false on a re-fetch (same hook instance) that takes a non-success path", async () => {
    // `isPer100g` is written ONLY on a successful lookup (formula:
    // `!isServingDataTrusted && !wasCorrected`), so — like `isBeverage` above
    // — it needs its own entry in the per-lookup reset block. Without it, a
    // re-fetch that takes a non-success path inherits the PRIOR product's
    // `true`, mislabeling the "Values shown per 100g" banner state.
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        productName: "Mystery Snack",
        brandName: "GenericBrand",
        barcode: "012345678905",
        per100g: { calories: 400, protein: 5, carbs: 60, fat: 10 },
        perServing: { calories: 400, protein: 5, carbs: 60, fat: 10 },
        servingInfo: {
          displayLabel: "100g",
          grams: 100,
          wasCorrected: false,
        },
        isServingDataTrusted: false,
        source: "openfoodfacts",
      }),
    });

    const { wrapper } = createQueryWrapper();
    const { result, rerender } = renderHook(
      ({ barcode }: { barcode: string }) => useNutritionLookup({ barcode }),
      { wrapper, initialProps: { barcode: "012345678905" } },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isPer100g).toBe(true);

    mockServerFetch.mockRejectedValueOnce(new Error("network down"));

    rerender({ barcode: "00000000" });

    await waitFor(() =>
      expect(result.current.nutrition?.barcode).toBe("00000000"),
    );
    expect(result.current.isPer100g).toBe(false);
  });

  // The inverse direction: states set only on a FAILURE (or conditional)
  // exit must not survive into a later lookup that takes a different exit.
  const SUCCESS_BODY = {
    productName: "Mystery Snack",
    brandName: "GenericBrand",
    per100g: { calories: 400, protein: 5, carbs: 60, fat: 10 },
    perServing: { calories: 400, protein: 5, carbs: 60, fat: 10 },
    servingInfo: { displayLabel: "100g", grams: 100, wasCorrected: false },
    isServingDataTrusted: true,
    source: "openfoodfacts",
  };

  function renderLookup(barcode: string) {
    const { wrapper } = createQueryWrapper();
    return renderHook(
      ({ barcode: code }: { barcode: string }) =>
        useNutritionLookup({ barcode: code }),
      { wrapper, initialProps: { barcode } },
    );
  }

  it("clears a prior lookup's error when the next lookup succeeds", async () => {
    mockServerFetch.mockRejectedValueOnce(new Error("network down"));
    const { result, rerender } = renderLookup("00000000");
    await waitFor(() => expect(result.current.error).not.toBeNull());

    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...SUCCESS_BODY, barcode: "012345678905" }),
    });
    rerender({ barcode: "012345678905" });

    await waitFor(() =>
      expect(result.current.nutrition?.productName).toBe("Mystery Snack"),
    );
    expect(result.current.error).toBeNull();
  });

  it("hides a prior lookup's manual-search card when the next barcode resolves", async () => {
    mockServerFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ notInDatabase: true }),
    });
    const { result, rerender } = renderLookup("11111111");
    await waitFor(() => expect(result.current.showManualSearch).toBe(true));

    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...SUCCESS_BODY, barcode: "012345678905" }),
    });
    rerender({ barcode: "012345678905" });

    await waitFor(() =>
      expect(result.current.nutrition?.productName).toBe("Mystery Snack"),
    );
    expect(result.current.showManualSearch).toBe(false);
  });

  it("does not carry a prior product's verification level into a lookup without one", async () => {
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...SUCCESS_BODY,
        barcode: "012345678905",
        verificationLevel: "verified",
      }),
    });
    const { result, rerender } = renderLookup("012345678905");
    await waitFor(() =>
      expect(result.current.verificationLevel).toBe("verified"),
    );

    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...SUCCESS_BODY,
        productName: "Other Snack",
        barcode: "098765432109",
      }),
    });
    rerender({ barcode: "098765432109" });

    await waitFor(() =>
      expect(result.current.nutrition?.productName).toBe("Other Snack"),
    );
    expect(result.current.verificationLevel).toBe("unverified");
  });

  it("does not carry a prior product's front-label flag into a lookup that fails", async () => {
    mockApiRequest.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ hasFrontLabelData: true }),
    });
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...SUCCESS_BODY, barcode: "012345678905" }),
    });
    const { result, rerender } = renderLookup("012345678905");
    await waitFor(() => expect(result.current.hasFrontLabelData).toBe(true));

    mockServerFetch.mockRejectedValueOnce(new Error("network down"));
    rerender({ barcode: "00000000" });

    await waitFor(() =>
      expect(result.current.nutrition?.barcode).toBe("00000000"),
    );
    expect(result.current.hasFrontLabelData).toBe(false);
  });

  // Added for P1-2026-09-23 (atomic lookup state refactor). Also closes the
  // separately-tracked todos/P3-2026-09-26-nutrition-lookup-serving-size-grams-not-reset.md
  // as a side effect: `lookupStateFromOutcome` commits a FULL LookupState for
  // every outcome. `not-in-database`, `not-found` and `total-outage` carry
  // no `servingSizeGrams` field, so they fall back to
  // `INITIAL_LOOKUP_STATE.servingSizeGrams` (null), and nothing inherits the
  // prior product's.
  it("resets servingSizeGrams to null on a re-fetch (same hook instance) that takes a non-success path", async () => {
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...SUCCESS_BODY, barcode: "012345678905" }),
    });
    const { result, rerender } = renderLookup("012345678905");
    await waitFor(() => expect(result.current.servingSizeGrams).toBe(100));

    mockServerFetch.mockRejectedValueOnce(new Error("network down"));
    rerender({ barcode: "00000000" });

    await waitFor(() =>
      expect(result.current.nutrition?.barcode).toBe("00000000"),
    );
    expect(result.current.servingSizeGrams).toBeNull();
  });
});

// The lookup answers per 100 g (CNF, USDA) or per serving (API Ninjas, or a
// cached copy of it); only `servingSize` tells them apart.
describe("useNutritionLookup — manual search reads the answer's serving size", () => {
  const ROW = {
    name: "chili",
    calories: 340,
    protein: 17,
    carbs: 34,
    fat: 8.5,
    fiber: 6.8,
    sugar: 5.1,
    sodium: 680,
    source: "cache",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ notInDatabase: true }),
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function searchFor(row: Record<string, unknown>) {
    mockApiRequest.mockResolvedValue({ ok: true, json: async () => row });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "11111111" }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.showManualSearch).toBe(true));
    await act(() => result.current.handleManualSearch("chili"));
    return result;
  }

  it("keeps a known serving and derives per 100 g from it", async () => {
    const result = await searchFor({ ...ROW, servingSize: "170g" });

    // Per 100 g drives the colour bands and every other gram amount.
    expect(result.current.validatedData?.per100g.calories).toBeCloseTo(200);
    expect(result.current.validatedData?.per100g.sodium).toBeCloseTo(400);

    // The serving itself is what is shown first, and what Add logs.
    expect(result.current.nutrition).toMatchObject({
      calories: 340,
      protein: 17,
      sodium: 680,
      servingSize: "170g",
    });
    expect(result.current.servingSizeGrams).toBe(170);
    expect(result.current.isPer100g).toBe(false);
    expect(result.current.servingOptions[0]).toMatchObject({
      label: "170g",
      grams: 170,
      isDefault: true,
    });

    act(() => result.current.recalculateNutrition(100, 1));
    expect(result.current.nutrition?.calories).toBeCloseTo(200);
    act(() => result.current.recalculateNutrition(170, 2));
    expect(result.current.nutrition?.calories).toBeCloseTo(680);
  });

  it("leaves a per-100 g answer unchanged", async () => {
    const result = await searchFor({ ...ROW, servingSize: "100g" });

    expect(result.current.nutrition).toMatchObject({
      calories: 340,
      protein: 17,
      carbs: 34,
      fat: 8.5,
      fiber: 6.8,
      sugar: 5.1,
      sodium: 680,
      servingSize: "100g",
    });
    expect(result.current.validatedData?.per100g.calories).toBe(340);
    expect(result.current.servingSizeGrams).toBe(100);
    expect(result.current.isPer100g).toBe(true);
  });

  it.each([
    ["1 serving", "1 serving"],
    ["0g", "1 serving"],
    [undefined, "1 serving"],
  ])(
    "does not call a serving of unknown weight (%s) 100 g",
    async (servingSize, label) => {
      const result = await searchFor({ ...ROW, servingSize });

      expect(result.current.nutrition?.calories).toBe(340);
      expect(result.current.nutrition?.servingSize).toBe(label);
      expect(result.current.isPer100g).toBe(false);
      expect(result.current.servingSizeGrams).toBeNull();
      expect(result.current.validatedData?.per100g.calories).toBeUndefined();
      // No weight to scale from, so no gram choices either.
      expect(result.current.servingOptions).toEqual([]);

      // Counting servings still works.
      act(() => result.current.recalculateNutrition(null, 2));
      expect(result.current.nutrition?.calories).toBe(680);
      expect(result.current.nutrition?.servingSize).toBe(label);
    },
  );
});

// Characterization test added for P1-2026-09-23 (atomic lookup state
// refactor): the front-label verification call is non-critical — a failure
// there must not block or corrupt the rest of an otherwise-successful lookup.
describe("useNutritionLookup — verification endpoint failure (P1-2026-09-23 characterization)", () => {
  const mockServerFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockServerFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("hasFrontLabelData stays false when the verification call fails, without blocking the rest of a successful lookup", async () => {
    mockApiRequest.mockRejectedValueOnce(
      new Error("verification endpoint down"),
    );
    mockServerFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        productName: "Cherry Coke",
        brandName: "Coca-Cola",
        barcode: "06772408",
        perServing: { calories: 39, protein: 0, carbs: 10, fat: 0 },
        per100g: { calories: 11, protein: 0, carbs: 2.8, fat: 0 },
        servingInfo: {
          displayLabel: "355 ml",
          grams: 355,
          wasCorrected: false,
        },
        isServingDataTrusted: true,
        flags: [],
      }),
    });

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => useNutritionLookup({ barcode: "06772408" }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.nutrition?.productName).toBe("Cherry Coke");
    expect(result.current.error).toBeNull();
    expect(result.current.hasFrontLabelData).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// P1-2026-09-23 AC #4: out-of-order responses for a superseded lookup are
// discarded. Hand-rolled deferreds (no Promise.withResolvers) so the test
// controls exactly when each network call resolves, and in which order.
// ---------------------------------------------------------------------------
describe("useNutritionLookup — stale-response discard (P1-2026-09-23, AC #4)", () => {
  const mockServerFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockServerFetch);
    mockApiRequest.mockResolvedValue({
      ok: true,
      json: async () => ({ hasFrontLabelData: false }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function serverOkResponse(productName: string, barcode: string) {
    return {
      ok: true,
      json: async () => ({
        productName,
        barcode,
        perServing: { calories: 100, protein: 0, carbs: 0, fat: 0 },
        per100g: { calories: 100, protein: 0, carbs: 0, fat: 0 },
        servingInfo: {
          displayLabel: "1 serving",
          grams: 100,
          wasCorrected: false,
        },
        isServingDataTrusted: true,
        flags: [],
      }),
    };
  }

  it("(i) barcode A in flight, rerender to barcode B, resolve B then A late — final state is B's, isLoading false", async () => {
    let resolveA!: (v: Response) => void;
    const pA = new Promise<Response>((r) => {
      resolveA = r;
    });
    let resolveB!: (v: Response) => void;
    const pB = new Promise<Response>((r) => {
      resolveB = r;
    });

    mockServerFetch
      .mockImplementationOnce(() => pA)
      .mockImplementationOnce(() => pB);

    const { wrapper } = createQueryWrapper();
    const { result, rerender } = renderHook(
      ({ barcode }: { barcode: string }) => useNutritionLookup({ barcode }),
      { wrapper, initialProps: { barcode: "AAAAAAAA" } },
    );

    // Barcode A's fetch is genuinely in flight before we supersede it.
    await waitFor(() => expect(mockServerFetch).toHaveBeenCalledTimes(1));

    rerender({ barcode: "BBBBBBBB" });
    await waitFor(() => expect(mockServerFetch).toHaveBeenCalledTimes(2));

    resolveB(serverOkResponse("Product B", "BBBBBBBB") as unknown as Response);
    await waitFor(() =>
      expect(result.current.nutrition?.productName).toBe("Product B"),
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // A resolves late — its outcome must be discarded, not overwrite B's.
    await act(async () => {
      resolveA(
        serverOkResponse("Product A", "AAAAAAAA") as unknown as Response,
      );
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(result.current.nutrition?.productName).toBe("Product B");
    expect(result.current.nutrition?.barcode).toBe("BBBBBBBB");
    expect(result.current.flags).toEqual([]);
    expect(result.current.validatedData?.perServing.calories).toBe(100);
    expect(result.current.isLoading).toBe(false);
  });

  it("(ii) same barcode, ocrText retake fires a newer lookup — resolve newer first, older late — newer wins", async () => {
    let resolveOld!: (v: Response) => void;
    const pOld = new Promise<Response>((r) => {
      resolveOld = r;
    });
    let resolveNew!: (v: Response) => void;
    const pNew = new Promise<Response>((r) => {
      resolveNew = r;
    });

    mockServerFetch
      .mockImplementationOnce(() => pOld)
      .mockImplementationOnce(() => pNew);

    const { wrapper } = createQueryWrapper();
    const { result, rerender } = renderHook<
      ReturnType<typeof useNutritionLookup>,
      { ocrText: string | null }
    >(({ ocrText }) => useNutritionLookup({ barcode: "SAMECODE", ocrText }), {
      wrapper,
      initialProps: { ocrText: null },
    });

    await waitFor(() => expect(mockServerFetch).toHaveBeenCalledTimes(1));

    // Same barcode, a fresh (still-unreadable) OCR retake — the effect
    // re-fires because `ocrText` changed, not `barcode`.
    rerender({ ocrText: "blurry retake text" });
    await waitFor(() => expect(mockServerFetch).toHaveBeenCalledTimes(2));

    resolveNew(
      serverOkResponse("Newer Product", "SAMECODE") as unknown as Response,
    );
    await waitFor(() =>
      expect(result.current.nutrition?.productName).toBe("Newer Product"),
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // The OLDER response resolves late — it must be discarded.
    await act(async () => {
      resolveOld(
        serverOkResponse("Older Product", "SAMECODE") as unknown as Response,
      );
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(result.current.nutrition?.productName).toBe("Newer Product");
    expect(result.current.isLoading).toBe(false);
  });
});
