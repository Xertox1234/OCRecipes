// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import CoachRemindersScreen from "../CoachRemindersScreen";

const { mockApiRequest, mockPermission, mockToastSuccess } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
  mockPermission: {
    state: "on" as "unknown" | "on" | "off",
    turnOn: vi.fn(),
  },
  mockToastSuccess: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({ apiRequest: mockApiRequest }));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({
    success: mockToastSuccess,
    error: vi.fn(),
    info: vi.fn(),
  }),
}));
vi.mock("@/hooks/useNotificationPermission", () => ({
  useNotificationPermission: () => mockPermission,
}));

const LABELS = [
  "Meal logging nudges",
  "Commitment follow-ups",
  "Daily check-in",
  "Expiring food",
] as const;

function mockProfile(profile: unknown) {
  mockApiRequest.mockResolvedValue({ json: async () => profile });
}

/** Whether each row's switch is on. */
function switchStates() {
  return Object.fromEntries(
    LABELS.map((label) => {
      const control = screen.getByRole("switch", { name: label });
      return [label, control.getAttribute("aria-checked") === "true"];
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPermission.state = "on";
});

describe("CoachRemindersScreen", () => {
  it("shows every reminder on when the user has no dietary profile", async () => {
    mockProfile(null);
    renderComponent(<CoachRemindersScreen />);

    // Switches are enabled only once the query has settled successfully.
    await waitFor(() =>
      expect(
        (screen.getByRole("switch", { name: LABELS[0] }) as HTMLInputElement)
          .disabled,
      ).toBe(false),
    );
    expect(
      screen.queryByText("Couldn't load your reminder settings."),
    ).toBeNull();
    expect(switchStates()).toEqual({
      "Meal logging nudges": true,
      "Commitment follow-ups": true,
      "Daily check-in": true,
      "Expiring food": true,
    });
  });

  // A row that only looked like a switch once made VoiceOver announce one
  // whose double-tap did nothing (audit 2026-11-06 C2): the named switch must
  // take the press itself, from its words too, and be the row's only stop.
  it("each row is one switch that takes the press anywhere on it", async () => {
    mockProfile(null);
    renderComponent(<CoachRemindersScreen />);

    await waitFor(() => screen.getAllByRole("switch"));
    expect(screen.getAllByRole("switch")).toHaveLength(LABELS.length);
    for (const label of LABELS) {
      const control = screen.getByRole("switch", { name: label });
      expect(control.tagName).toBe("BUTTON");
      expect(control.contains(screen.getByText(label))).toBe(true);
      expect(control.closest('[aria-hidden="true"]')).toBeNull();
    }
  });

  it("shows the expiring-food nudge as off when the user muted it", async () => {
    mockProfile({ reminderMutes: { "pantry-expiring": true } });
    renderComponent(<CoachRemindersScreen />);

    await waitFor(() => expect(switchStates()["Expiring food"]).toBe(false));
  });

  it("shows a muted category as off", async () => {
    mockProfile({ reminderMutes: { commitment: true } });
    renderComponent(<CoachRemindersScreen />);

    await waitFor(() =>
      expect(switchStates()["Commitment follow-ups"]).toBe(false),
    );
    expect(switchStates()).toEqual({
      "Meal logging nudges": true,
      "Commitment follow-ups": false,
      "Daily check-in": true,
      "Expiring food": true,
    });
  });
});

// Coach chat audit 2026-11-24 L31: the switch read only the server copy, and
// the mutation finished before the refetch landed, so a tapped switch flipped
// back to its old position and then over again; while loading, every switch
// showed "on".
describe("CoachRemindersScreen — a toggle holds its new position", () => {
  function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }
  const json = (body: unknown) => ({ json: async () => body });

  it("shows the new value at once and keeps it until the server copy arrives", async () => {
    const patch = deferred<unknown>();
    const refetch = deferred<unknown>();
    let gets = 0;
    mockApiRequest.mockImplementation((method: string) => {
      if (method === "PATCH") return patch.promise;
      gets += 1;
      return gets === 1 ? Promise.resolve(json(null)) : refetch.promise;
    });
    renderComponent(<CoachRemindersScreen />);
    await waitFor(() => expect(switchStates()[LABELS[0]]).toBe(true));

    fireEvent.click(screen.getByRole("switch", { name: LABELS[0] }));
    // TanStack posts the pending state a tick later.
    await waitFor(() => expect(switchStates()[LABELS[0]]).toBe(false));

    // The save lands; the refetch is still in flight.
    await act(async () => {
      patch.resolve(json({ reminderMutes: { "meal-log": true } }));
      // Let TanStack's scheduled state updates run (it notifies on a timer).
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(switchStates()[LABELS[0]]).toBe(false);

    await act(async () => {
      refetch.resolve(json({ reminderMutes: { "meal-log": true } }));
    });
    await waitFor(() => expect(switchStates()[LABELS[0]]).toBe(false));
  });

  it("goes back when the save fails", async () => {
    const patch = deferred<unknown>();
    mockApiRequest.mockImplementation((method: string) =>
      method === "PATCH" ? patch.promise : Promise.resolve(json(null)),
    );
    renderComponent(<CoachRemindersScreen />);
    await waitFor(() => expect(switchStates()[LABELS[0]]).toBe(true));

    fireEvent.click(screen.getByRole("switch", { name: LABELS[0] }));
    // TanStack posts the pending state a tick later.
    await waitFor(() => expect(switchStates()[LABELS[0]]).toBe(false));
    await act(async () => {
      patch.reject(new Error("offline"));
    });
    await waitFor(() => expect(switchStates()[LABELS[0]]).toBe(true));
  });

  it("shows a loading state, not switches that all read on", () => {
    mockApiRequest.mockImplementation(() => new Promise(() => {}));
    renderComponent(<CoachRemindersScreen />);
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });
});

// Two of these reminders are phone notifications. With the phone's permission
// off, their switches read "on" while nothing could ever arrive.
describe("CoachRemindersScreen — notifications off on this phone", () => {
  const NOTICE = "Notifications are off on this phone";
  const TURN_ON = { name: "Turn on notifications" };

  async function renderReady() {
    mockProfile(null);
    renderComponent(<CoachRemindersScreen />);
    await waitFor(() => screen.getAllByRole("switch"));
  }

  it.each(["on", "unknown"] as const)(
    "says nothing when the permission is %s",
    async (state) => {
      mockPermission.state = state;
      await renderReady();
      expect(screen.queryByText(NOTICE)).toBeNull();
      expect(screen.queryByRole("button", TURN_ON)).toBeNull();
    },
  );

  it("offers to turn them on, and says so once they are", async () => {
    mockPermission.state = "off";
    mockPermission.turnOn.mockResolvedValue(true);
    await renderReady();
    expect(screen.getByText(NOTICE)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", TURN_ON));
    });

    expect(mockPermission.turnOn).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith("Notifications are on");
  });

  it("does not claim they are on after a no", async () => {
    mockPermission.state = "off";
    mockPermission.turnOn.mockResolvedValue(false);
    await renderReady();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", TURN_ON));
    });
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });
});

// "Meal logging nudges" and "Daily check-in" have only the in-app channel
// (server/services/notifications/registry.ts).
describe("CoachRemindersScreen — says where each reminder shows up", () => {
  it.each([
    ["Meal logging nudges", /in your Coach chat/],
    ["Daily check-in", /in your Coach chat/],
    ["Commitment follow-ups", /^A notification /],
    ["Expiring food", /^A notification /],
  ])("%s", async (label, where) => {
    mockProfile(null);
    renderComponent(<CoachRemindersScreen />);
    const control = await waitFor(() =>
      screen.getByRole("switch", { name: label }),
    );
    expect(within(control).getByText(where)).toBeTruthy();
  });
});
