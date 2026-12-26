// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";

import { useCoachHomeSaves } from "../useCoachHomeSaves";

const book = vi.hoisted(() => ({
  saves: [{ id: 4, type: "preference", content: "You avoid dairy" }],
  checkForSaves: vi.fn(),
  confirm: vi.fn(),
  undo: vi.fn(),
}));
const acknowledge = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/hooks/useNotebookSaves", () => ({ useNotebookSaves: () => book }));
vi.mock("@/hooks/useAcknowledgeReminders", () => ({
  useAcknowledgeReminders: () => ({ acknowledge }),
}));

const setup = (first = {}) =>
  renderHook(useCoachHomeSaves, {
    initialProps: { notebook: true, focused: true, sending: false, ...first },
  });
const chat = { notebook: true, focused: true, sending: false };

beforeEach(() => {
  vi.clearAllMocks();
  acknowledge.mockResolvedValue({});
});

describe("useCoachHomeSaves", () => {
  it("looks for saves on opening, after each turn, and on coming back", () => {
    const { rerender } = setup();
    expect(book.checkForSaves).toHaveBeenCalledTimes(1);
    rerender({ ...chat, sending: true });
    expect(book.checkForSaves).toHaveBeenCalledTimes(1);
    rerender(chat);
    expect(book.checkForSaves).toHaveBeenCalledTimes(2);
    rerender({ ...chat, focused: false });
    expect(book.checkForSaves).toHaveBeenCalledTimes(2);
    rerender(chat);
    expect(book.checkForSaves).toHaveBeenCalledTimes(3);
  });

  it("keeps what is shown at the next message, and on leaving the chat", () => {
    const { rerender } = setup();
    expect(book.confirm).not.toHaveBeenCalled();
    rerender({ ...chat, sending: true });
    expect(book.confirm).toHaveBeenCalledTimes(1);
    rerender(chat);
    expect(book.confirm).toHaveBeenCalledTimes(1);
    rerender({ ...chat, focused: false });
    expect(book.confirm).toHaveBeenCalledTimes(2);
  });

  // The notebook is Coach Pro's.
  it("neither looks nor shows without the notebook", () => {
    const { result } = setup({ notebook: false });
    expect(book.checkForSaves).not.toHaveBeenCalled();
    expect(result.current.saves).toEqual([]);
  });

  it("marks waiting reminders as seen at the first message only, on every plan", async () => {
    const { rerender } = setup({ notebook: false });
    expect(acknowledge).not.toHaveBeenCalled();
    for (const sending of [true, false, true])
      await act(async () => rerender({ ...chat, notebook: false, sending }));
    expect(acknowledge).toHaveBeenCalledTimes(1);
  });

  it("tries again at the next message when that failed", async () => {
    acknowledge.mockRejectedValueOnce(new Error("offline"));
    const { rerender } = setup();
    for (const sending of [true, false, true])
      await act(async () => rerender({ ...chat, sending }));
    expect(acknowledge).toHaveBeenCalledTimes(2);
  });
});
