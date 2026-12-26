// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { AccessibilityInfo, Alert } from "react-native";
import type { DayNotesResponse } from "@shared/schemas/day-notes";
import { renderComponent } from "../../../../test/utils/render-component";
import { createQueryWrapper } from "../../../../test/utils/query-wrapper";
import { DAY_NOTES_KEY } from "@/hooks/useDayNotes";
import { PastDays } from "../PastDays";

const { api, toast, pro, openAiSharing } = vi.hoisted(() => ({
  openAiSharing: vi.fn(),
  api: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  pro: { is: true },
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
}));
vi.mock("@/navigation/openAiSharing", () => ({ openAiSharing }));
vi.mock("@/hooks/useRefreshOnFocus", () => ({ useRefreshOnFocus: vi.fn() }));
vi.mock("@/lib/timezone", () => ({ getDeviceTimezone: () => "UTC" }));
vi.mock("@/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => pro.is,
}));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-24",
}));

const NOTES = [
  { day: "2026-12-23", text: "You planned salmon for Thursday." },
  { day: "2026-12-21", text: "You shopped for the week." },
];
let saved: DayNotesResponse;
let failing: string | null;

beforeEach(() => {
  vi.clearAllMocks();
  pro.is = true;
  failing = null;
  saved = { enabled: true, waitingFor: null, notes: NOTES };
  api.mockImplementation(
    async (method: string, path: string, body?: object) => {
      if (failing === method) throw new Error("500");
      const day = path.split("/day-notes/")[1];
      if (method === "DELETE") {
        saved = {
          ...saved,
          notes: day ? saved.notes.filter((n) => n.day !== day) : [],
        };
      }
      if (method === "PUT") saved = { ...saved, ...body };
      return { json: async () => saved };
    },
  );
});

const show = () => {
  const { wrapper: Wrapper, queryClient } = createQueryWrapper();
  renderComponent(
    <Wrapper>
      <PastDays />
    </Wrapper>,
  );
  return queryClient;
};
const theSwitch = () =>
  screen.findByRole("switch", { name: "Remember past days" });

describe("Past days", () => {
  it("lists the notes under their days, with the switch", async () => {
    show();
    expect((await theSwitch()).getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("header").map((h) => h.textContent)).toEqual([
      "Past days",
    ]);
    expect(screen.getByText("Yesterday")).toBeTruthy();
    expect(screen.getByText("Monday, December 21")).toBeTruthy();
    expect(screen.getByText("You shopped for the week.")).toBeTruthy();
    expect(
      screen.getByText("Forgetting a day deletes the note, not your chat."),
    ).toBeTruthy();
  });

  it("forgets one day and says so", async () => {
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    announce.mockClear();
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Forget Yesterday" }),
    );
    await waitFor(() => expect(screen.queryByText(NOTES[0].text)).toBeNull());
    expect(api).toHaveBeenCalledWith(
      "DELETE",
      "/api/coach/day-notes/2026-12-23",
    );
    expect(screen.getByText(NOTES[1].text)).toBeTruthy();
    expect(announce).toHaveBeenCalledWith("Forgot Yesterday");
    announce.mockRestore();
  });

  it("keeps the day and says why when forgetting fails", async () => {
    failing = "DELETE";
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Forget Yesterday" }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't forget that day. Please try again.",
      ),
    );
    expect(screen.getByText(NOTES[0].text)).toBeTruthy();
  });

  it("asks before it forgets all of them", async () => {
    const alert = vi.spyOn(Alert, "alert");
    alert.mockClear();
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Forget all of these days" }),
    );
    expect(api).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0][2] as {
      style?: string;
      onPress?: () => void;
    }[];
    act(() => {
      buttons.find((b) => b.style === "destructive")?.onPress?.();
    });
    await waitFor(() => expect(screen.queryByText(NOTES[1].text)).toBeNull());
    expect(api).toHaveBeenCalledWith("DELETE", "/api/coach/day-notes");
    expect(
      screen.queryByRole("button", { name: "Forget all of these days" }),
    ).toBeNull();
    alert.mockRestore();
  });

  it("switches the notes off", async () => {
    show();
    fireEvent.click(await theSwitch());
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("PUT", "/api/coach/day-notes", {
        enabled: false,
      }),
    );
    await waitFor(async () =>
      expect((await theSwitch()).getAttribute("aria-checked")).toBe("false"),
    );
    // What is kept can still be read.
    expect(screen.getByText(NOTES[0].text)).toBeTruthy();
  });

  it("goes back and says so when the switch can't be saved", async () => {
    failing = "PUT";
    show();
    fireEvent.click(await theSwitch());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't change that. Please try again.",
      ),
    );
    expect((await theSwitch()).getAttribute("aria-checked")).toBe("true");
  });

  it.each([
    ["health", /health details/],
    ["ai", /AI permission to cover/],
  ] as const)("says what it waits for: %s", async (waitingFor, words) => {
    saved = { ...saved, waitingFor };
    show();
    await theSwitch();
    expect(screen.getByText(words)).toBeTruthy();
  });

  // The permission can be off, or a yes to an older list: Settings would only
  // offer to turn that one off.
  it("opens the AI question it waits for", async () => {
    saved = { ...saved, waitingFor: "ai" };
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Review AI permission" }),
    );
    expect(openAiSharing).toHaveBeenCalled();
  });

  it("says when the first note comes", async () => {
    saved = { ...saved, notes: [] };
    show();
    expect(await screen.findByText(/No notes yet/)).toBeTruthy();
  });

  // As drawn: the switch, then the notes.
  it("starts with the switch", async () => {
    show();
    const position = (await theSwitch()).compareDocumentPosition(
      screen.getByRole("header"),
    );
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["off", { enabled: false }],
    ["waiting", { waitingFor: "ai" as const }],
  ])("promises no first note while it is %s", async (_, now) => {
    saved = { ...saved, ...now, notes: [] };
    show();
    expect(await screen.findByText("No notes yet.")).toBeTruthy();
  });

  it("shows four days, then the rest", async () => {
    saved = {
      ...saved,
      notes: Array.from({ length: 9 }, (_, i) => ({
        day: `2026-12-${20 - i}`,
        text: `Note ${i}.`,
      })),
    };
    show();
    expect(await screen.findByText("Note 3.")).toBeTruthy();
    expect(screen.queryByText("Note 4.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show 5 older days" }));
    expect(screen.getByText("Note 8.")).toBeTruthy();
  });

  it("offers a retry when the notes can't be loaded", async () => {
    failing = "GET";
    show();
    const retry = await screen.findByRole("button", {
      name: "Retry loading past days",
    });
    failing = null;
    fireEvent.click(retry);
    expect(await screen.findByText(NOTES[0].text)).toBeTruthy();
  });

  // Gone for a moment, it would take a screen reader's place with it.
  it("stays on the screen while it tries again", async () => {
    failing = "GET";
    show();
    const retry = await screen.findByRole("button", {
      name: "Retry loading past days",
    });
    api.mockImplementation(() => new Promise(() => {}));
    fireEvent.click(retry);
    expect(await screen.findByText("Loading…")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Retry loading past days" }),
    ).toBe(retry);
  });

  describe("without Pro", () => {
    beforeEach(() => {
      pro.is = false;
    });

    it("keeps old notes readable and deletable, without the switch", async () => {
      show();
      expect(await screen.findByText(NOTES[0].text)).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Forget Yesterday" }),
      ).toBeTruthy();
      expect(screen.getByText(/Without Pro/)).toBeTruthy();
      expect(screen.queryByRole("switch")).toBeNull();
    });

    it("shows nothing without old notes", async () => {
      saved = { ...saved, notes: [] };
      const queryClient = show();
      await waitFor(() =>
        expect(queryClient.getQueryData(DAY_NOTES_KEY)).toBeTruthy(),
      );
      // The screen hears of it a moment later.
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(screen.queryByText("Past days")).toBeNull();
    });
  });
});
