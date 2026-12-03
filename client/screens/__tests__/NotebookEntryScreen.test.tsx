// @vitest-environment jsdom
import React from "react";
import * as RN from "react-native";
import { screen, fireEvent } from "@testing-library/react";
import { usePreventRemove } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { USER_NOTE_TYPES } from "@shared/schemas/coach-notebook";
import { renderComponent } from "../../../test/utils/render-component";
import NotebookEntryScreen from "../NotebookEntryScreen";
import { expectRealBox } from "./helpers/touch-target-capture";

// ── Hoisted mock factories ────────────────────────────────────────────────────
const {
  mockUseNotebookEntries,
  mockCreateMutateAsync,
  mockUpdateMutateAsync,
  mockGoBack,
  mockCanGoBack,
  mockNavigate,
  mockReset,
  mockRefetch,
  mockRouteParams,
  mockToast,
  mockScheduleReminder,
  mockCancelReminder,
} = vi.hoisted(() => ({
  mockUseNotebookEntries: vi.fn(),
  mockCreateMutateAsync: vi.fn(),
  mockUpdateMutateAsync: vi.fn(),
  mockGoBack: vi.fn(),
  mockCanGoBack: vi.fn(),
  mockNavigate: vi.fn(),
  mockReset: vi.fn(),
  mockRefetch: vi.fn(),
  mockRouteParams: { params: undefined as { entryId?: number } | undefined },
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  mockScheduleReminder: vi.fn(),
  mockCancelReminder: vi.fn(),
}));
const { mockDispatch, mockConfirm, mockKeyboardDismiss } = vi.hoisted(() => ({
  mockDispatch: vi.fn(),
  mockConfirm: vi.fn(),
  mockKeyboardDismiss: vi.fn(),
}));

// The shared react-native mock has no Keyboard; the discard prompt closes it.
// Pressable is wrapped to keep its raw props for the touch-target check.
vi.mock("react-native", async (importOriginal) => {
  const { withCapturedPressable } = await import(
    "./helpers/touch-target-capture"
  );
  return {
    ...withCapturedPressable(
      await importOriginal<typeof import("react-native")>(),
    ),
    Keyboard: { dismiss: mockKeyboardDismiss },
  };
});

vi.mock("@/hooks/useNotebook", () => ({
  useNotebookEntries: () => mockUseNotebookEntries(),
  useCreateNotebookEntry: () => ({
    mutateAsync: mockCreateMutateAsync,
    isPending: false,
  }),
  useUpdateNotebookEntry: () => ({
    mutateAsync: mockUpdateMutateAsync,
    isPending: false,
  }),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    goBack: mockGoBack,
    canGoBack: mockCanGoBack,
    navigate: mockNavigate,
    reset: mockReset,
    dispatch: mockDispatch,
  }),
  useRoute: () => mockRouteParams,
  usePreventRemove: vi.fn(),
}));

vi.mock("@/components/ConfirmationModal", () => ({
  useConfirmationModal: () => ({
    confirm: mockConfirm,
    ConfirmationModal: () => null,
    behindContentA11yProps: {},
  }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => mockToast,
}));

vi.mock("@/hooks/useNotebookNotifications", () => ({
  useNotebookNotifications: () => ({
    scheduleCommitmentReminder: mockScheduleReminder,
    cancelCommitmentReminder: mockCancelReminder,
  }),
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeEntry(
  overrides: Partial<{
    id: number;
    type: string;
    content: string;
    status: string;
    followUpDate: string | null;
    sourceConversationId: number | null;
    dedupeKey: string | null;
    createdAt: string;
    updatedAt: string;
  }> = {},
) {
  return {
    id: 42,
    type: "insight",
    content: "A great insight",
    status: "active",
    followUpDate: null,
    sourceConversationId: null,
    dedupeKey: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function setupEntries(
  entries: ReturnType<typeof makeEntry>[],
  opts: { isLoading?: boolean; isError?: boolean; paused?: boolean } = {},
) {
  mockUseNotebookEntries.mockReturnValue({
    data: entries,
    isLoading: opts.isLoading ?? false,
    isError: opts.isError ?? false,
    fetchStatus: opts.paused ? "paused" : "idle",
    refetch: mockRefetch,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRouteParams.params = undefined;
  mockCanGoBack.mockReturnValue(true);
  mockScheduleReminder.mockResolvedValue(undefined);
  mockCancelReminder.mockResolvedValue(undefined);
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("NotebookEntryScreen — create mode (entryId omitted)", () => {
  it("renders the Save button when entryId is omitted", () => {
    mockRouteParams.params = undefined;
    setupEntries([]);

    renderComponent(<NotebookEntryScreen />);
    expect(screen.getByText("Save")).toBeDefined();
  });
});

describe("NotebookEntryScreen — entryId = 0 (malformed deep link)", () => {
  it("shows not-found when entryId is 0 and loading has settled", () => {
    // A deep link like ocrecipes://notebook-entry/bad coerces entryId to 0 via
    // parseIntOrZero; no entry will match id===0, so the not-found view fires.
    mockRouteParams.params = { entryId: 0 };
    setupEntries([], { isLoading: false });

    renderComponent(<NotebookEntryScreen />);
    expect(
      screen.getByText(
        "This entry couldn't be found. It may have been deleted.",
      ),
    ).toBeDefined();
    // No Retry button — it's a not-found, not an error
    expect(screen.queryByText("Retry")).toBeNull();
  });

  it("does NOT show not-found while still loading", () => {
    // isLoading=true → the guard `!isLoading && !entry` is false → don't show
    // the not-found screen yet; the entry may still be in flight.
    mockRouteParams.params = { entryId: 0 };
    setupEntries([], { isLoading: true });

    renderComponent(<NotebookEntryScreen />);
    expect(
      screen.queryByText(
        "This entry couldn't be found. It may have been deleted.",
      ),
    ).toBeNull();
  });
});

describe("NotebookEntryScreen — isError (network failure)", () => {
  it("shows error message and Retry button when query errors", () => {
    mockRouteParams.params = { entryId: 99 };
    setupEntries([], { isLoading: false, isError: true });

    renderComponent(<NotebookEntryScreen />);
    expect(
      screen.getByText(
        "Couldn't load this entry. Check your connection and try again.",
      ),
    ).toBeDefined();
    expect(screen.getByText("Retry")).toBeDefined();
  });

  it("calls refetch when Retry is pressed", () => {
    mockRouteParams.params = { entryId: 99 };
    setupEntries([], { isLoading: false, isError: true });

    renderComponent(<NotebookEntryScreen />);
    fireEvent.click(screen.getByText("Retry"));
    expect(mockRefetch).toHaveBeenCalledOnce();
  });
});

describe("NotebookEntryScreen — paused (offline cold start)", () => {
  it("says it is offline instead of claiming the entry was deleted", () => {
    mockRouteParams.params = { entryId: 99 };
    setupEntries([], { paused: true });

    renderComponent(<NotebookEntryScreen />);
    expect(
      screen.getByText(
        "You're offline. This entry will load when you're back online.",
      ),
    ).toBeDefined();
    expect(screen.queryByText(/couldn't be found/)).toBeNull();
  });
});

describe("NotebookEntryScreen — cold-load valid entry", () => {
  it("populates content from the loaded entry", () => {
    mockRouteParams.params = { entryId: 42 };
    setupEntries([
      makeEntry({ id: 42, content: "My notebook thought", type: "insight" }),
    ]);

    renderComponent(<NotebookEntryScreen />);
    // The content TextInput should show the entry's content value
    const input = screen.getByDisplayValue("My notebook thought");
    expect(input).toBeDefined();
  });

  it("shows the Save button (edit mode)", () => {
    mockRouteParams.params = { entryId: 42 };
    setupEntries([makeEntry({ id: 42 })]);

    renderComponent(<NotebookEntryScreen />);
    expect(screen.getByText("Save")).toBeDefined();
  });

  it("populates the form once an entry that was still loading at mount arrives", () => {
    mockRouteParams.params = { entryId: 42 };
    setupEntries([], { isLoading: true });
    const { rerender } = renderComponent(<NotebookEntryScreen />);

    setupEntries([
      makeEntry({ id: 42, content: "Arrived late", type: "insight" }),
    ]);
    rerender(<NotebookEntryScreen />);

    expect(screen.getByDisplayValue("Arrived late")).toBeDefined();
  });

  it("a same-id background refetch does not overwrite an in-progress edit", () => {
    mockRouteParams.params = { entryId: 42 };
    setupEntries([makeEntry({ id: 42, content: "Original" })]);
    const { rerender } = renderComponent(<NotebookEntryScreen />);

    fireEvent.change(screen.getByDisplayValue("Original"), {
      target: { value: "My edit" },
    });
    setupEntries([makeEntry({ id: 42, content: "Refetched copy" })]);
    rerender(<NotebookEntryScreen />);

    expect(screen.getByDisplayValue("My edit")).toBeDefined();
    expect(screen.queryByDisplayValue("Refetched copy")).toBeNull();
  });
});

describe("NotebookEntryScreen — safe back navigation", () => {
  // A cold-start deep link (e.g. a push-notification tap) can land this
  // screen as the stack's sole entry — goBack() would be a silent no-op.
  it("goes back normally when a back stack exists", () => {
    mockCanGoBack.mockReturnValue(true);
    mockRouteParams.params = { entryId: 42 };
    setupEntries([makeEntry({ id: 42 })]);

    renderComponent(<NotebookEntryScreen />);
    fireEvent.click(screen.getByLabelText("Go back"));

    expect(mockGoBack).toHaveBeenCalledOnce();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("falls back to the Coach tab when there is no back stack", () => {
    mockCanGoBack.mockReturnValue(false);
    mockRouteParams.params = { entryId: 42 };
    setupEntries([makeEntry({ id: 42 })]);

    renderComponent(<NotebookEntryScreen />);
    fireEvent.click(screen.getByLabelText("Go back"));

    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Main", params: { screen: "CoachTab" } }],
    });
  });

  it("falls back to the Coach tab from the not-found screen when there is no back stack", () => {
    mockCanGoBack.mockReturnValue(false);
    mockRouteParams.params = { entryId: 0 };
    setupEntries([], { isLoading: false });

    renderComponent(<NotebookEntryScreen />);
    fireEvent.click(screen.getByLabelText("Go back"));

    expect(mockGoBack).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Main", params: { screen: "CoachTab" } }],
    });
  });

  it("falls back after a successful save when there is no back stack", async () => {
    mockCanGoBack.mockReturnValue(false);
    mockRouteParams.params = undefined;
    setupEntries([]);
    mockCreateMutateAsync.mockResolvedValue(
      makeEntry({ type: "insight", followUpDate: null }),
    );

    renderComponent(<NotebookEntryScreen />);
    fireEvent.change(screen.getByDisplayValue(""), {
      target: { value: "A new thought" },
    });
    fireEvent.click(screen.getByText("Save"));

    await Promise.resolve();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Main", params: { screen: "CoachTab" } }],
    });
  });
});

// Back, a swipe or the Android back button dropped a typed note without a
// word (simulator, 2026-11-08). Leaving with unsaved text now asks first.
describe("NotebookEntryScreen — leaving with an unsaved note", () => {
  interface PreventRemoveEvent {
    preventDefault: () => void;
    data: { action: { type: string } };
  }

  /** Fire a removal the way React Navigation's usePreventRemove would. */
  function leaveScreen() {
    const calls = vi.mocked(usePreventRemove).mock.calls;
    const handler = calls[calls.length - 1][1] as (
      e: PreventRemoveEvent,
    ) => void;
    handler({ preventDefault: vi.fn(), data: { action: { type: "GO_BACK" } } });
  }

  it("asks before discarding a typed note, and leaves on Discard", () => {
    setupEntries([]);
    renderComponent(<NotebookEntryScreen />);
    fireEvent.change(screen.getByDisplayValue(""), {
      target: { value: "Half-written thought" },
    });

    leaveScreen();

    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Discard changes?", destructive: true }),
    );
    // The keyboard stayed up and covered the sheet (simulator, 2026-11-08).
    expect(mockKeyboardDismiss).toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    (mockConfirm.mock.calls[0][0] as { onConfirm: () => void }).onConfirm();
    expect(mockDispatch).toHaveBeenCalledWith({ type: "GO_BACK" });
  });

  it("leaves at once when nothing was typed", () => {
    setupEntries([]);
    renderComponent(<NotebookEntryScreen />);

    leaveScreen();

    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledWith({ type: "GO_BACK" });
  });

  it("does not ask on the way out after a save", async () => {
    setupEntries([]);
    mockCreateMutateAsync.mockResolvedValue(
      makeEntry({ type: "insight", followUpDate: null }),
    );
    renderComponent(<NotebookEntryScreen />);
    fireEvent.change(screen.getByDisplayValue(""), {
      target: { value: "A new thought" },
    });
    fireEvent.click(screen.getByText("Save"));
    await Promise.resolve();

    leaveScreen();

    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledWith({ type: "GO_BACK" });
  });
});

// The server stores a follow-up date as LOCAL midnight in the user's zone
// (server/routes/notebook.ts). Reading it back as a UTC date put it a day
// early for anyone east of UTC (audit 2026-10-29 M-xc-1).
describe("NotebookEntryScreen — follow-up date east of UTC", () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    // Assigning undefined would store the string "undefined".
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it("keeps the local follow-up day when saving and scheduling the reminder", async () => {
    process.env.TZ = "Australia/Sydney"; // UTC+11 on 30 Oct 2026
    // Local midnight 2026-10-30 in Sydney is 2026-10-29T13:00Z.
    const stored = "2026-10-29T13:00:00.000Z";
    const entry = makeEntry({
      type: "commitment",
      content: "Walk after dinner",
      followUpDate: stored,
    });
    mockRouteParams.params = { entryId: 42 };
    setupEntries([entry]);
    mockUpdateMutateAsync.mockResolvedValue({ ...entry, content: "Walk" });

    renderComponent(<NotebookEntryScreen />);
    fireEvent.change(screen.getByDisplayValue("Walk after dinner"), {
      target: { value: "Walk" },
    });
    fireEvent.click(screen.getByText("Save"));

    await vi.waitFor(() => expect(mockScheduleReminder).toHaveBeenCalled());
    expect(mockUpdateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ followUpDate: "2026-10-30" }),
    );
    expect(mockScheduleReminder).toHaveBeenCalledWith(42, "Walk", "2026-10-30");
  });
});

// The entry is already saved when the reminder is scheduled — a reminder
// failure must not keep the user on the form, where a second Save would
// create a duplicate entry (audit 2026-10-29 L-crel-9).
describe("NotebookEntryScreen — reminder failure after a successful save", () => {
  it("still leaves the screen and says the reminder wasn't set", async () => {
    mockRouteParams.params = undefined;
    setupEntries([]);
    mockCreateMutateAsync.mockResolvedValue(
      makeEntry({
        id: 7,
        type: "commitment",
        content: "Stretch",
        followUpDate: "2026-11-02T00:00:00.000Z",
      }),
    );
    mockScheduleReminder.mockRejectedValue(new Error("notifications denied"));

    renderComponent(<NotebookEntryScreen />);
    fireEvent.change(screen.getByDisplayValue(""), {
      target: { value: "Stretch" },
    });
    fireEvent.click(screen.getByText("Save"));

    await vi.waitFor(() => expect(mockGoBack).toHaveBeenCalled());
    expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
    expect(mockToast.error).toHaveBeenCalledWith(
      expect.stringMatching(/reminder/i),
    );
  });
});

// The entry-type pills are SelectableTiles: picking a type ticks
// `selection()` once (the real useHaptics → expo-haptics mock).
describe("NotebookEntryScreen — one selection tick per type pick", () => {
  it("every entry-type pill ticks once", () => {
    setupEntries([]);
    renderComponent(<NotebookEntryScreen />);
    const pills = screen.getAllByRole("radio");
    // Denominator: one pill per kind of note a user can add.
    expect(pills).toHaveLength(USER_NOTE_TYPES.length);

    for (const [i, pill] of pills.entries()) {
      vi.mocked(Haptics.selectionAsync).mockClear();
      fireEvent.click(pill);
      expect(
        vi.mocked(Haptics.selectionAsync).mock.calls.length,
        `pill ${i}`,
      ).toBe(1);
    }
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });
});

describe("NotebookEntryScreen — note field label", () => {
  it('floats "Note" on the content field and shows an example once focused', () => {
    mockRouteParams.params = undefined;
    setupEntries([]);
    renderComponent(<NotebookEntryScreen />);
    expect(
      screen.getAllByTestId("focus-field-label").map((l) => l.textContent),
    ).toContain("Note");
    const input = screen.getByLabelText("Note");
    fireEvent.focus(input);
    expect(input.getAttribute("placeholder")).toMatch(/^e\.g\. /);
  });

  it("drops the CONTENT caps caption the floating label replaces", () => {
    mockRouteParams.params = undefined;
    setupEntries([]);
    renderComponent(<NotebookEntryScreen />);
    expect(screen.queryByText("CONTENT")).toBeNull();
    expect(screen.getByText("TYPE")).toBeDefined();
  });
});

// Spec §5.1: Save is pressable with an empty note; pressing it names the
// field, moves focus there and buzzes — and never saves.
describe("NotebookEntryScreen — empty note", () => {
  const ERROR = "Write something to save.";

  it("Save with no note flags and focuses it, buzzes, and never creates", () => {
    mockRouteParams.params = undefined;
    setupEntries([]);
    renderComponent(<NotebookEntryScreen />);

    const save = screen.getByRole("button", { name: "Save entry" });
    expect(save.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(save);

    expect(screen.getByText(ERROR)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Note"));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Error,
    );
    expect(mockCreateMutateAsync).not.toHaveBeenCalled();
  });

  it("an edited entry emptied out says so on Save instead of saving", () => {
    mockRouteParams.params = { entryId: 42 };
    setupEntries([makeEntry({ id: 42, content: "Old thought" })]);
    renderComponent(<NotebookEntryScreen />);

    fireEvent.change(screen.getByDisplayValue("Old thought"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));

    expect(screen.getByText(ERROR)).toBeTruthy();
    expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
  });
});

// --- Voice input: ownership ends with the session ---------------------------
// useSpeechToText is mocked with a mutable state object so a test can play the
// recognizer's side (the real one is one recognizer shared by every field).
const { mockSpeech, mockStartListening, mockStopListening } = vi.hoisted(
  () => ({
    mockSpeech: {
      value: {
        isListening: false,
        transcript: "",
        isFinal: false,
        volume: 0,
        error: null as string | null,
      },
    },
    mockStartListening: vi.fn(),
    mockStopListening: vi.fn(),
  }),
);

vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    ...mockSpeech.value,
    startListening: mockStartListening,
    stopListening: mockStopListening,
  }),
}));

function resetSpeech() {
  mockSpeech.value = {
    isListening: false,
    transcript: "",
    isFinal: false,
    volume: 0,
    error: null,
  };
  mockStartListening.mockClear();
  mockStopListening.mockClear();
}

describe("NotebookEntryScreen — voice ownership", () => {
  beforeEach(() => {
    resetSpeech();
    mockRouteParams.params = undefined;
    setupEntries([]);
  });

  it("does not write a transcript that arrives after the session ended", () => {
    const { rerender } = renderComponent(<NotebookEntryScreen />);
    const input = screen.getByLabelText("Note") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "felt good" } });
    fireEvent.click(screen.getByLabelText("Start voice input"));

    mockSpeech.value = {
      ...mockSpeech.value,
      isListening: true,
      transcript: "after lunch",
    };
    rerender(<NotebookEntryScreen />);
    expect(input.value).toBe("felt good after lunch");

    // The session times out on its own...
    mockSpeech.value = { ...mockSpeech.value, isListening: false };
    rerender(<NotebookEntryScreen />);
    // ...then the shared recognizer is used by another field.
    mockSpeech.value = {
      ...mockSpeech.value,
      isListening: true,
      transcript: "stray words",
    };
    rerender(<NotebookEntryScreen />);
    expect(input.value).toBe("felt good after lunch");
  });
});

// Coach chat audit 2026-11-24 (M8): the picker offered all eight kinds, so a
// user could add a note "What Coach knows" never shows again.
describe("NotebookEntryScreen — the kinds of note a user can hold", () => {
  it("a new note offers the three kinds and starts as a preference", async () => {
    mockRouteParams.params = undefined;
    setupEntries([]);
    mockCreateMutateAsync.mockResolvedValue(
      makeEntry({ id: 7, type: "preference", content: "Likes oats" }),
    );
    renderComponent(<NotebookEntryScreen />);
    expect(
      screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Goal", "Preference", "Commitment"]);

    fireEvent.change(screen.getByDisplayValue(""), {
      target: { value: "Likes oats" },
    });
    fireEvent.click(screen.getByText("Save"));
    await vi.waitFor(() => expect(mockCreateMutateAsync).toHaveBeenCalled());
    expect(mockCreateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ type: "preference" }),
    );
  });

  it("a note Coach wrote as another kind keeps that kind shown and selected", async () => {
    const entry = makeEntry({ id: 42, type: "insight", content: "Old text" });
    mockRouteParams.params = { entryId: 42 };
    setupEntries([entry]);
    mockUpdateMutateAsync.mockResolvedValue({ ...entry, content: "New text" });
    renderComponent(<NotebookEntryScreen />);
    expect(
      screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Goal", "Preference", "Commitment", "Insight"]);

    fireEvent.change(screen.getByDisplayValue("Old text"), {
      target: { value: "New text" },
    });
    fireEvent.click(screen.getByText("Save"));
    await vi.waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalled());
    // The note's own kind goes with the save unchanged; the server accepts
    // an unchanged kind and only holds a change to the three.
    expect(mockUpdateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ type: "insight", content: "New text" }),
    );
  });

  it("sends the kind when the user changes it", async () => {
    const entry = makeEntry({ id: 42, type: "insight", content: "Old text" });
    mockRouteParams.params = { entryId: 42 };
    setupEntries([entry]);
    mockUpdateMutateAsync.mockResolvedValue({ ...entry, type: "goal" });
    renderComponent(<NotebookEntryScreen />);
    fireEvent.click(screen.getByRole("radio", { name: "Goal" }));
    fireEvent.click(screen.getByText("Save"));
    await vi.waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalled());
    expect(mockUpdateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ type: "goal" }),
    );
  });
});

// Coach chat audit 2026-11-24 (M15): opened from a reminder before the list
// has loaded, the editor drew a blank form that counted as edited.
describe("NotebookEntryScreen — while the note is still loading", () => {
  it("shows a loading state, not an editable form", () => {
    mockRouteParams.params = { entryId: 42 };
    setupEntries([], { isLoading: true });
    renderComponent(<NotebookEntryScreen />);

    expect(screen.getByLabelText("Loading this note")).toBeDefined();
    expect(screen.queryByText("Save")).toBeNull();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
  });

  it("a new note is never held behind the loading state", () => {
    mockRouteParams.params = undefined;
    setupEntries([], { isLoading: true });
    renderComponent(<NotebookEntryScreen />);

    expect(screen.getByText("Save")).toBeDefined();
  });
});

// Accessibility audit 2026-11-21: the type chips were ~32pt with a hitSlop the
// horizontal ScrollView's bounds clip.
describe("NotebookEntryScreen — type chip touch targets", () => {
  it("each type chip is a real 44pt box", () => {
    mockRouteParams.params = undefined;
    setupEntries([]);
    renderComponent(<NotebookEntryScreen />);
    const radios = screen.getAllByRole("radio");
    expect(radios.length).toBeGreaterThan(1);
    for (const radio of radios) {
      expectRealBox(radio.getAttribute("aria-label") ?? "");
    }
  });
});

// Accessibility audit 2026-11-21: the follow-up date changed in silence.
describe("NotebookEntryScreen — follow-up date announcements", () => {
  function openCommitment() {
    const entry = makeEntry({
      type: "commitment",
      content: "Walk after dinner",
      followUpDate: "2099-06-10T12:00:00.000Z",
    });
    mockRouteParams.params = { entryId: 42 };
    setupEntries([entry]);
    renderComponent(<NotebookEntryScreen />);
  }

  it("says the new date for each step and quick pick, and when it is cleared", () => {
    const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    announce.mockClear();
    openCommitment();
    expect(announce).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Later by one day" }));
    expect(announce).toHaveBeenCalledTimes(1);
    expect(String(announce.mock.calls[0][0])).toMatch(/^Follow-up date: .*11/);

    fireEvent.click(screen.getByRole("button", { name: "Earlier by one day" }));
    expect(announce).toHaveBeenCalledTimes(2);
    expect(String(announce.mock.calls[1][0])).toMatch(/^Follow-up date: .*10/);

    fireEvent.click(
      screen.getByRole("button", { name: "Clear follow-up date" }),
    );
    expect(announce).toHaveBeenCalledTimes(3);
    expect(announce.mock.calls[2][0]).toBe("Follow-up date cleared.");

    fireEvent.click(
      screen.getAllByRole("button", { name: /^Set follow-up to / })[0],
    );
    expect(announce).toHaveBeenCalledTimes(4);
    expect(String(announce.mock.calls[3][0])).toMatch(/^Follow-up date: /);
    announce.mockRestore();
  });
});
