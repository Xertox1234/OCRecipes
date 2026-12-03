// @vitest-environment jsdom
import React, { useImperativeHandle } from "react";
import { screen, fireEvent, waitFor, act } from "@testing-library/react";
import * as RN from "react-native";

import { ApiError, OfflineError } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";
import { renderComponent } from "../../../../test/utils/render-component";
import RecipeImportBrowserScreen from "../RecipeImportBrowserScreen";

const {
  mockReplace,
  mockGoBack,
  mockGetState,
  mockSetOptions,
  mockRouteParams,
  mockParsePage,
  mockExtract,
  mockReload,
  webViewGoBack,
  webViewProps,
} = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  mockGoBack: vi.fn(),
  mockGetState: vi.fn(),
  mockSetOptions: vi.fn(),
  mockRouteParams: vi.fn(),
  mockParsePage: vi.fn(),
  mockExtract: vi.fn(),
  mockReload: vi.fn(),
  webViewGoBack: vi.fn(),
  webViewProps: { current: null as null | Record<string, any> },
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    replace: mockReplace,
    goBack: mockGoBack,
    getState: mockGetState,
    setOptions: mockSetOptions,
    setParams: vi.fn(),
    dispatch: vi.fn(),
    addListener: vi.fn(() => () => {}),
    getParent: () => ({ navigate: vi.fn() }),
  }),
  useRoute: () => ({ params: mockRouteParams() }),
  usePreventRemove: vi.fn(),
  useIsFocused: () => true,
}));

vi.mock("@/hooks/useMealPlanRecipes", () => ({
  useParseRecipeFromPage: () => ({ mutateAsync: mockParsePage }),
}));

vi.mock("@/lib/import-browser/ImportWebView", () => ({
  ImportWebView: (props: Record<string, any>) => {
    webViewProps.current = props;
    React.useEffect(() => {
      webViewMounts += 1;
    }, []);
    useImperativeHandle(props.ref, () => ({
      extract: mockExtract,
      reload: mockReload,
      goBack: webViewGoBack,
    }));
    return <div data-testid="import-webview" />;
  },
}));

const RECIPE_BLOCK = JSON.stringify({ "@type": "Recipe", name: "Soup" });
const OTHER_BLOCK = JSON.stringify({ "@type": "WebSite" });
const NO_RECIPE_MESSAGE =
  "No recipe on this page yet — sign in or open the recipe, then try again.";
const LOAD_FAILED_MESSAGE =
  "This page didn't load. Check your connection, then tap Reload.";

let webViewMounts = 0;

function sendBlocks(blocks: string[], url: string) {
  act(() => {
    webViewProps.current!.onBlocks(blocks, url);
  });
}

beforeEach(() => {
  webViewMounts = 0;
  vi.clearAllMocks();
  webViewProps.current = null;
  mockGetState.mockReturnValue({ index: 1, routes: [{}, {}] });
  mockRouteParams.mockReturnValue({
    url: "https://example.com/start",
    returnToMealPlan: { mealType: "dinner", plannedDate: "2026-11-09" },
    fromHome: undefined,
  });
});

describe("RecipeImportBrowserScreen", () => {
  it("shows the Recipe found bar only after blocks containing a Recipe arrive", () => {
    renderComponent(<RecipeImportBrowserScreen />);
    expect(screen.queryByText(/Recipe found/)).toBeNull();

    sendBlocks([OTHER_BLOCK], "https://example.com/home");
    expect(screen.queryByText(/Recipe found/)).toBeNull();

    sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
    expect(screen.getByText(/Recipe found/)).toBeTruthy();
  });

  it("Import sends the latest blocks and the current page URL to parse-page and replaces to RecipeCreate", async () => {
    mockParsePage.mockResolvedValue({ title: "Soup" });
    renderComponent(<RecipeImportBrowserScreen />);
    sendBlocks([OTHER_BLOCK], "https://example.com/old");
    sendBlocks([RECIPE_BLOCK], "https://example.com/soup");

    fireEvent.click(screen.getByRole("button", { name: "Import this recipe" }));

    await waitFor(() =>
      expect(mockParsePage).toHaveBeenCalledWith({
        url: "https://example.com/soup",
        ldJson: [RECIPE_BLOCK],
      }),
    );
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("RecipeCreate", {
        prefill: { title: "Soup" },
        returnToMealPlan: { mealType: "dinner", plannedDate: "2026-11-09" },
        fromHome: undefined,
      }),
    );
  });

  it("a double tap sends one parse-page", async () => {
    mockParsePage.mockReturnValue(new Promise(() => {}));
    renderComponent(<RecipeImportBrowserScreen />);
    sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
    const button = screen.getByRole("button", { name: "Import this recipe" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mockParsePage).toHaveBeenCalledTimes(1);
  });

  it("manual Import on a page with no recipe lets the server decide and shows its no-recipe message", async () => {
    mockParsePage.mockRejectedValue(
      new ApiError("nope", ErrorCode.NO_RECIPE_DATA, 422),
    );
    renderComponent(<RecipeImportBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(mockExtract).toHaveBeenCalled();
    sendBlocks([OTHER_BLOCK], "https://example.com/login");

    await waitFor(() =>
      expect(screen.getByText(NO_RECIPE_MESSAGE)).toBeTruthy(),
    );
    // The device hint is shallow; the server's finder searches deeper.
    expect(mockParsePage).toHaveBeenCalledWith({
      url: "https://example.com/login",
      ldJson: [OTHER_BLOCK],
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("manual Import on a page with zero blocks never calls parse-page", async () => {
    renderComponent(<RecipeImportBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    sendBlocks([], "https://example.com/login");

    await waitFor(() =>
      expect(screen.getByText(NO_RECIPE_MESSAGE)).toBeTruthy(),
    );
    expect(mockParsePage).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows the found bar for a Recipe nested deeper than one @graph", () => {
    renderComponent(<RecipeImportBrowserScreen />);
    sendBlocks(
      [JSON.stringify({ "@graph": [{ "@graph": [{ "@type": "Recipe" }] }] })],
      "https://example.com/soup",
    );
    expect(screen.getByText(/Recipe found/)).toBeTruthy();
  });

  it("manual Import uses the blocks from its own extraction", async () => {
    mockParsePage.mockResolvedValue({ title: "Soup" });
    renderComponent(<RecipeImportBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
    await waitFor(() =>
      expect(mockParsePage).toHaveBeenCalledWith({
        url: "https://example.com/soup",
        ldJson: [RECIPE_BLOCK],
      }),
    );
  });

  // L-crel-1: a page that never loaded is not "no recipe on this page".
  it("after a failed load, Import says the page didn't load and asks for Reload", async () => {
    renderComponent(<RecipeImportBrowserScreen />);
    act(() => {
      webViewProps.current!.onLoadFailed();
    });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText(LOAD_FAILED_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(NO_RECIPE_MESSAGE)).toBeNull();
    expect(mockExtract).not.toHaveBeenCalled();
  });

  it("Reload after a failed load remounts the page and clears the message", async () => {
    renderComponent(<RecipeImportBrowserScreen />);
    act(() => {
      webViewProps.current!.onLoadFailed();
    });
    expect(await screen.findByText(LOAD_FAILED_MESSAGE)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reload page" }));
    await waitFor(() =>
      expect(screen.queryByText(LOAD_FAILED_MESSAGE)).toBeNull(),
    );
    // A dead Android renderer can't reload in place: a new WebView mounts.
    expect(mockReload).not.toHaveBeenCalled();
    expect(webViewMounts).toBe(2);
  });

  it("a page that loads after a failure (Back, a link) clears the failure", async () => {
    renderComponent(<RecipeImportBrowserScreen />);
    act(() => {
      webViewProps.current!.onLoadFailed();
    });
    expect(await screen.findByText(LOAD_FAILED_MESSAGE)).toBeTruthy();
    // The extractor answers only from a page that loaded.
    sendBlocks([OTHER_BLOCK], "https://a.test/other");
    expect(screen.queryByText(LOAD_FAILED_MESSAGE)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(mockExtract).toHaveBeenCalledOnce();
  });

  it("a navigation event after the failure does not erase its message", async () => {
    renderComponent(<RecipeImportBrowserScreen />);
    act(() => {
      webViewProps.current!.onLoadFailed();
      webViewProps.current!.onNavigationChange("https://a.test/broken", false);
    });
    expect(await screen.findByText(LOAD_FAILED_MESSAGE)).toBeTruthy();
  });

  it("Reload on a page that loaded reloads in place (control)", () => {
    renderComponent(<RecipeImportBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Reload page" }));
    expect(mockReload).toHaveBeenCalledOnce();
    expect(webViewMounts).toBe(1);
  });

  it("an offline import says so (L-crel-2)", async () => {
    mockParsePage.mockRejectedValue(new OfflineError());
    renderComponent(<RecipeImportBrowserScreen />);
    sendBlocks([RECIPE_BLOCK], "https://a.test/soup");
    fireEvent.click(screen.getByRole("button", { name: "Import this recipe" }));
    expect(
      await screen.findByText("You're offline. Connect, then try again."),
    ).toBeTruthy();
  });

  it("manual Import with no reply shows the message after the timeout", async () => {
    vi.useFakeTimers();
    try {
      renderComponent(<RecipeImportBrowserScreen />);
      fireEvent.click(screen.getByRole("button", { name: "Import" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3100);
      });
      expect(screen.getByText(NO_RECIPE_MESSAGE)).toBeTruthy();
      expect(mockParsePage).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("parse-page 422 shows the message and stays on the screen", async () => {
    mockParsePage.mockRejectedValue(
      new ApiError("nope", ErrorCode.NO_RECIPE_DATA, 422),
    );
    renderComponent(<RecipeImportBrowserScreen />);
    sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
    fireEvent.click(screen.getByRole("button", { name: "Import this recipe" }));

    await waitFor(() =>
      expect(screen.getByText(NO_RECIPE_MESSAGE)).toBeTruthy(),
    );
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId("import-webview")).toBeTruthy();
  });

  it("close returns to the previous screen", () => {
    renderComponent(<RecipeImportBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(mockGoBack).toHaveBeenCalled();
  });

  it("header and Import control have accessibility labels/roles", () => {
    renderComponent(<RecipeImportBrowserScreen />);
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload page" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import" })).toBeTruthy();
    expect(screen.getByLabelText("example.com, secure")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reload page" }));
    expect(mockReload).toHaveBeenCalled();
  });

  it("shows the current domain as the user navigates", () => {
    renderComponent(<RecipeImportBrowserScreen />);
    act(() => {
      webViewProps.current!.onNavigationChange("https://www.other.com/login");
    });
    expect(screen.getByText("www.other.com")).toBeTruthy();
  });

  it("drops the found bar when the page changes", async () => {
    renderComponent(<RecipeImportBrowserScreen />);
    sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
    expect(screen.getByText(/Recipe found/)).toBeTruthy();

    act(() => {
      webViewProps.current!.onNavigationChange(
        "https://example.com/other",
        true,
      );
    });
    expect(screen.queryByText(/Recipe found/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    act(() => {
      webViewProps.current!.onNavigationChange(
        "https://example.com/other",
        true,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mockParsePage).not.toHaveBeenCalled();
  });

  it("on iOS announces the no-recipe message", async () => {
    mockParsePage.mockRejectedValue(
      new ApiError("nope", ErrorCode.NO_RECIPE_DATA, 422),
    );
    const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    renderComponent(<RecipeImportBrowserScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    sendBlocks([OTHER_BLOCK], "https://example.com/login");
    await waitFor(() =>
      expect(announce).toHaveBeenCalledWith(NO_RECIPE_MESSAGE),
    );
  });

  describe("announcing the import press", () => {
    it("announces 'Importing recipe' once when the found-bar import starts, not on mount", async () => {
      mockParsePage.mockReturnValue(new Promise(() => {}));
      const announce = vi.spyOn(
        RN.AccessibilityInfo,
        "announceForAccessibility",
      );
      announce.mockClear();
      renderComponent(<RecipeImportBrowserScreen />);
      expect(announce).not.toHaveBeenCalledWith("Importing recipe");
      sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
      fireEvent.click(
        screen.getByRole("button", { name: "Import this recipe" }),
      );
      await waitFor(() =>
        expect(announce).toHaveBeenCalledWith("Importing recipe"),
      );
      expect(
        announce.mock.calls.filter((c) => c[0] === "Importing recipe"),
      ).toHaveLength(1);
    });

    it("announces on the manual Import path too, and not for a zero-block page", async () => {
      mockParsePage.mockReturnValue(new Promise(() => {}));
      const announce = vi.spyOn(
        RN.AccessibilityInfo,
        "announceForAccessibility",
      );
      announce.mockClear();
      renderComponent(<RecipeImportBrowserScreen />);
      fireEvent.click(screen.getByRole("button", { name: "Import" }));
      sendBlocks([], "https://example.com/login");
      await waitFor(() =>
        expect(screen.getByText(NO_RECIPE_MESSAGE)).toBeTruthy(),
      );
      expect(announce).not.toHaveBeenCalledWith("Importing recipe");
    });

    it("announces on Android as well (the live region does not carry it)", async () => {
      (RN.Platform as { OS: string }).OS = "android";
      try {
        mockParsePage.mockReturnValue(new Promise(() => {}));
        const announce = vi.spyOn(
          RN.AccessibilityInfo,
          "announceForAccessibility",
        );
        announce.mockClear();
        renderComponent(<RecipeImportBrowserScreen />);
        fireEvent.click(screen.getByRole("button", { name: "Import" }));
        sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
        await waitFor(() =>
          expect(announce).toHaveBeenCalledWith("Importing recipe"),
        );
      } finally {
        (RN.Platform as { OS: string }).OS = "ios";
      }
    });

    it("the polite live region wraps only the status text, not the Import button", async () => {
      mockParsePage.mockRejectedValue(
        new ApiError("nope", ErrorCode.NO_RECIPE_DATA, 422),
      );
      renderComponent(<RecipeImportBrowserScreen />);
      sendBlocks([RECIPE_BLOCK], "https://example.com/soup");
      fireEvent.click(
        screen.getByRole("button", { name: "Import this recipe" }),
      );
      const text = await screen.findByText(NO_RECIPE_MESSAGE);
      const region = text.closest("[aria-live]");
      expect(region).not.toBeNull();
      expect(region!.contains(text)).toBe(true);
      expect(
        region!.querySelector('[aria-label="Import this recipe"]'),
      ).toBeNull();
    });
  });

  describe("Android hardware back", () => {
    function backHandler() {
      const calls = vi.mocked(RN.BackHandler.addEventListener).mock.calls;
      return calls.at(-1)?.[1] as (() => boolean) | undefined;
    }
    beforeEach(() => {
      (RN.Platform as { OS: string }).OS = "android";
      vi.mocked(RN.BackHandler.addEventListener).mockClear();
    });
    afterEach(() => {
      (RN.Platform as { OS: string }).OS = "ios";
    });

    it("goes back inside the page while the WebView can", () => {
      renderComponent(<RecipeImportBrowserScreen />);
      act(() => {
        webViewProps.current!.onNavigationChange("https://example.com/b", true);
      });
      expect(backHandler()!()).toBe(true);
      expect(webViewGoBack).toHaveBeenCalled();
    });

    it("lets the default close happen when the WebView cannot go back", () => {
      renderComponent(<RecipeImportBrowserScreen />);
      act(() => {
        webViewProps.current!.onNavigationChange(
          "https://example.com/a",
          false,
        );
      });
      expect(backHandler()!()).toBe(false);
      expect(webViewGoBack).not.toHaveBeenCalled();
    });
  });
});
