// @vitest-environment jsdom
import { screen, fireEvent } from "@testing-library/react";
import { Alert, AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../test/utils/render-component";
import NotebookScreen from "../NotebookScreen";
import { expectRealBox } from "./helpers/touch-target-capture";

vi.mock("react-native", async (importOriginal) => {
  const { withCapturedPressable } = await import(
    "./helpers/touch-target-capture"
  );
  return withCapturedPressable(
    await importOriginal<typeof import("react-native")>(),
  );
});

const { mockUseNotebookEntries, mockRefetch, mockToast, m, mockNavigate } =
  vi.hoisted(() => ({
    mockUseNotebookEntries: vi.fn(),
    mockRefetch: vi.fn(),
    mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    m: { confirm: vi.fn(), reject: vi.fn(), clear: vi.fn() },
    mockNavigate: vi.fn(),
  }));

vi.mock("@/hooks/useNotebook", () => ({
  useNotebookEntries: () => mockUseNotebookEntries(),
  useConfirmNotebookEntries: () => ({ mutate: m.confirm }),
  useRejectNotebookEntries: () => ({ mutate: m.reject }),
  useClearNotebook: () => ({ mutate: m.clear }),
}));

const { pro } = vi.hoisted(() => ({ pro: { is: true } }));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => pro.is,
}));
vi.mock("@/components/coach/PastDays", () => ({
  PastDays: () => <div data-testid="past-days" />,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: vi.fn() }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => mockToast,
}));

const entry = (
  id: number,
  type: string,
  content: string,
  confirmedAt: string | null = "2026-11-01",
) => ({ id, type, status: "active", content, confirmedAt, label: null });

function renderWith(data: unknown[] | undefined, extra: object = {}) {
  mockUseNotebookEntries.mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    refetch: mockRefetch,
    ...extra,
  });
  renderComponent(<NotebookScreen />);
}

beforeEach(() => vi.clearAllMocks());

describe("What Coach knows", () => {
  it("explains itself and groups memories by meaning", () => {
    renderWith([
      entry(1, "goal", "The user aims for 120 g protein a day"),
      entry(2, "preference", "User avoids dairy"),
      entry(3, "commitment", "User plans to try pumpkin seeds"),
      entry(4, "insight", "Snacks late"),
      entry(5, "coaching_strategy", "Be blunt"),
    ]);
    expect(screen.getByText("What Coach knows")).toBeTruthy();
    expect(
      screen.getByText(
        "Coach uses these to tailor advice. Remove anything that's wrong.",
      ),
    ).toBeTruthy();
    for (const h of [
      "Goals",
      "Preferences",
      "Trying",
      "How Coach talks to you",
    ]) {
      expect(screen.getByText(h)).toBeTruthy();
    }
    expect(screen.getByText("You avoid dairy")).toBeTruthy();
    expect(screen.queryByText("Snacks late")).toBeNull();
    expect(screen.queryByText("Be blunt")).toBeNull();
    expect(
      screen.getByText("Keeps suggestions short and practical."),
    ).toBeTruthy();
  });

  it("asks about an unconfirmed memory: Yes confirms, Remove rejects", () => {
    renderWith([entry(7, "preference", "User likes quick breakfasts", null)]);
    expect(screen.getByText("Is this right?")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /^Yes, that's right:/ }),
    );
    expect(m.confirm).toHaveBeenCalledWith([7], expect.anything());
    fireEvent.click(screen.getByRole("button", { name: /^Remove:/ }));
    expect(m.reject).toHaveBeenCalledWith([7], expect.anything());
  });

  it("Edit opens the entry", () => {
    renderWith([entry(7, "preference", "User likes quick breakfasts", null)]);
    fireEvent.click(screen.getByRole("button", { name: /^Edit:/ }));
    expect(mockNavigate).toHaveBeenCalledWith("NotebookEntry", { entryId: 7 });
  });

  // Coach chat audit 2026-11-24 (M16): with several memories a screen
  // reader heard "Remove, Remove, Remove", and Remove is permanent.
  it("names the memory in each of its three buttons", () => {
    renderWith([
      entry(7, "preference", "User likes quick breakfasts", null),
      entry(8, "goal", "User wants 120 g protein", null),
    ]);
    const names = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? "")
      .filter((n) => /^(Yes, that's right|Edit|Remove):/.test(n));
    expect(names).toHaveLength(6);
    expect(new Set(names).size).toBe(6);
    fireEvent.click(
      screen.getByRole("button", { name: /^Remove: .*120 g protein/ }),
    );
    expect(m.reject).toHaveBeenCalledWith([8], expect.anything());
  });

  it("a confirmed memory opens its entry on tap", () => {
    renderWith([entry(2, "preference", "User avoids dairy")]);
    expect(screen.queryByText("Is this right?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "You avoid dairy" }));
    expect(mockNavigate).toHaveBeenCalledWith("NotebookEntry", { entryId: 2 });
  });

  it("Clear everything asks first, then clears", () => {
    const alert = vi.spyOn(Alert, "alert");
    renderWith([entry(2, "preference", "User avoids dairy")]);
    fireEvent.click(
      screen.getByRole("button", { name: "Clear everything Coach knows" }),
    );
    expect(m.clear).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2] as {
      text: string;
      onPress?: () => void;
    }[];
    buttons.find((b) => b.text === "Clear everything")?.onPress?.();
    expect(m.clear).toHaveBeenCalledTimes(1);
  });

  // The Coach reads the notebook with Pro only.
  it("doesn't promise Free users that Coach uses these", () => {
    pro.is = false;
    renderWith([entry(2, "preference", "User avoids dairy")]);
    pro.is = true;
    expect(
      screen.getByText(
        "Without Pro, Coach doesn't use these in chat. You can still see and remove them.",
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Add something for Coach to know" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "You avoid dairy" }),
    ).toBeTruthy();
  });

  it("Add stays", () => {
    renderWith([]);
    fireEvent.click(
      screen.getByRole("button", { name: "Add something for Coach to know" }),
    );
    expect(mockNavigate).toHaveBeenCalledWith("NotebookEntry", {});
  });

  it("has a plain empty state", () => {
    renderWith([]);
    expect(
      screen.getByText(
        "Coach hasn't saved anything yet. Things you tell it about your goals and preferences show up here.",
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Clear everything Coach knows" }),
    ).toBeNull();
  });

  // The notes about past days load on their own.
  it.each([
    ["an empty notebook", [], {}],
    ["a notebook that can't load", undefined, { isError: true }],
    ["a notebook with entries", [entry(2, "preference", "No dairy")], {}],
  ])("shows past days with %s", (_, data, extra) => {
    renderWith(data, extra);
    expect(screen.getByTestId("past-days")).toBeTruthy();
  });

  // Under a long notebook nobody would find the switch.
  it("puts past days above the notebook", () => {
    renderWith([entry(2, "preference", "User avoids dairy")]);
    const position = screen
      .getByTestId("past-days")
      .compareDocumentPosition(screen.getByText("You avoid dairy"));
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says that Clear everything takes the past days too", () => {
    const alert = vi.spyOn(Alert, "alert");
    alert.mockClear();
    renderWith([entry(2, "preference", "User avoids dairy")]);
    fireEvent.click(
      screen.getByRole("button", { name: "Clear everything Coach knows" }),
    );
    expect(alert.mock.calls[0][1]).toMatch(/notes about past days/);
  });

  it("shows an error with a retry when the entries fail to load", () => {
    renderWith(undefined, { isError: true });
    fireEvent.click(screen.getByText("Try Again"));
    expect(mockRefetch).toHaveBeenCalled();
  });

  it("shows an offline state when the entries query is paused", () => {
    renderWith(undefined, { fetchStatus: "paused" });
    expect(screen.getByText("You're offline")).toBeDefined();
  });
});

// Accessibility audit 2026-11-21: + Add was a ~28pt pill and Close a 24pt
// icon, both leaning on a hitSlop the header's bounds clip.
describe("What Coach knows — header touch targets", () => {
  // At the largest text the title pushed Close off this full-screen page.
  it("lets the title give way to the buttons", () => {
    renderWith([]);
    const title = screen.getByText("What Coach knows");
    expect(title.style.flexShrink).toBe("1");
  });

  it.each(["Add something for Coach to know", "Close"])(
    "%s is a real 44pt box",
    (label) => {
      renderWith([]);
      expectRealBox(label, label === "Close");
    },
  );
});

// Accessibility audit 2026-11-21: Yes and Remove changed the page in silence.
describe("announcing Yes and Remove", () => {
  const succeed = (fn: ReturnType<typeof vi.fn>) =>
    fn.mockImplementation((_ids: number[], opts?: { onSuccess?: () => void }) =>
      opts?.onSuccess?.(),
    );

  it("says the memory was saved when Yes goes through", () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    announce.mockClear();
    succeed(m.confirm);
    renderWith([entry(7, "preference", "User likes quick breakfasts", null)]);
    fireEvent.click(
      screen.getByRole("button", { name: /^Yes, that's right:/ }),
    );
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce.mock.calls[0][0]).toMatch(/^Saved: /);
    announce.mockRestore();
  });

  it("says the memory was removed when Remove goes through", () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    announce.mockClear();
    succeed(m.reject);
    renderWith([entry(7, "preference", "User likes quick breakfasts", null)]);
    fireEvent.click(screen.getByRole("button", { name: /^Remove:/ }));
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce.mock.calls[0][0]).toMatch(/^Removed: /);
    announce.mockRestore();
  });

  it("announces nothing before the change has gone through", () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    announce.mockClear();
    m.confirm.mockImplementation(() => undefined);
    renderWith([entry(7, "preference", "User likes quick breakfasts", null)]);
    fireEvent.click(
      screen.getByRole("button", { name: /^Yes, that's right:/ }),
    );
    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
  });
});
