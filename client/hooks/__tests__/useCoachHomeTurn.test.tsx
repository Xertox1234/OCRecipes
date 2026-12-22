// @vitest-environment jsdom
import React from "react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { useCoachHomeTurn } from "../useCoachHomeTurn";
import { refreshCoachTimeline } from "@/hooks/useCoachTimeline";
import { QUERY_KEYS } from "@/lib/query-keys";

const { stream, main } = vi.hoisted(() => ({
  stream: {
    startStream: vi.fn(),
    options: null as null | {
      trackText?: boolean;
      onDone: (fullText: string, blocks?: unknown[]) => void;
      onError: (message: string, code?: string) => void;
    },
  },
  main: {
    data: { id: 7 } as { id: number } | undefined,
    refetch: vi.fn(),
  },
}));

vi.mock("@/hooks/useCoachStream", () => ({
  useCoachStream: (options: NonNullable<typeof stream.options>) => {
    stream.options = options;
    return {
      startStream: stream.startStream,
      isStreaming: false,
      textStore: {},
    };
  },
}));
vi.mock("@/hooks/useCoachPhotoSend", () => ({
  useCoachPhotoSend: () => ({
    sendFrom: vi.fn(),
    isSendingPhoto: false,
    isPhotoBusy: () => false,
  }),
}));
vi.mock("@/hooks/useCoachTimeline", () => ({
  COACH_TIMELINE_KEY: ["/api/chat/timeline"],
  MAIN_COACH_KEY: ["/api/chat/main"],
  refreshCoachTimeline: vi.fn(async () => undefined),
  useMainCoachConversation: () => main,
}));

function setup() {
  const client = new QueryClient();
  const scrollToEnd = vi.fn();
  const onHandoffResend = vi.fn();
  const hook = renderHook(
    () =>
      useCoachHomeTurn({
        pages: [],
        openCard: null,
        scrollToEnd,
        openScanner: vi.fn(),
        onPickFailure: vi.fn(),
        onHandoffResend,
      }),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { ...hook, client, scrollToEnd, onHandoffResend };
}

describe("useCoachHomeTurn", () => {
  beforeEach(() => {
    stream.startStream.mockReset();
    main.data = { id: 7 };
    main.refetch.mockReset();
  });

  it("sends the typed question to the main chat and empties the box", async () => {
    const { result, scrollToEnd } = setup();
    act(() => result.current.setInputText("  what's for lunch?  "));

    let sent = false;
    await act(async () => {
      sent = await result.current.send();
    });

    expect(sent).toBe(true);
    expect(stream.startStream).toHaveBeenCalledWith(7, "what's for lunch?", {
      writeCards: true,
      homeCards: true,
    });
    expect(result.current.sentText).toBe("what's for lunch?");
    expect(result.current.inputText).toBe("");
    expect(scrollToEnd).toHaveBeenCalled();
  });

  it("does not track the reply's text on the screen", () => {
    setup();
    expect(stream.options?.trackText).toBe(false);
  });

  it("gives the question back and shows the limit banner at the daily limit", async () => {
    const { result } = setup();
    act(() => result.current.setInputText("one more"));
    await act(async () => {
      await result.current.send();
    });

    act(() => stream.options?.onError("limit", "DAILY_LIMIT_REACHED"));

    expect(result.current.sentText).toBeNull();
    expect(result.current.inputText).toBe("one more");
    expect(result.current.atDailyLimit).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it("looks for the main chat again when it was deleted", async () => {
    const { result, client } = setup();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await act(async () => {
      await result.current.send("hello");
    });

    act(() => stream.options?.onError("gone", "NOT_FOUND"));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["/api/chat/main"] });
    expect(result.current.error).toBeTruthy();
    expect(result.current.atDailyLimit).toBe(false);
  });

  it("says so, and sends nothing, when the main chat cannot be found", async () => {
    main.data = undefined;
    main.refetch.mockResolvedValue({ data: undefined, error: new Error("x") });
    const { result } = setup();

    let sent = true;
    await act(async () => {
      sent = await result.current.send("hello");
    });

    expect(sent).toBe(false);
    expect(stream.startStream).not.toHaveBeenCalled();
    expect(result.current.error).toBe(
      "Couldn't start the chat. Check your connection.",
    );
  });

  // The Coach can log a small food with no Save tap to refresh the day.
  describe("a food logged at once", () => {
    const card = (status: "saved" | "live") => ({
      type: "write_card",
      cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      kind: "food",
      payload: {
        items: [
          {
            name: "Apple",
            unitLabel: "apple",
            perUnit: { calories: 95, protein: 0, carbs: 25, fat: 0 },
            count: 1,
            source: "estimate",
          },
        ],
        mealType: "snack",
        day: "today",
      },
      status,
      loggedAtOnce: status === "saved",
    });
    const summary = { queryKey: QUERY_KEYS.dailySummary };

    it("refreshes the day's totals when the reply arrives", async () => {
      const { result, client } = setup();
      const invalidate = vi.spyOn(client, "invalidateQueries");
      await act(async () => void (await result.current.send("an apple")));
      act(() => stream.options?.onDone("Logged.", [card("saved")]));
      expect(invalidate).toHaveBeenCalledWith(summary);
    });

    it("leaves them alone for a card that waits on Save", async () => {
      const { result, client } = setup();
      const invalidate = vi.spyOn(client, "invalidateQueries");
      await act(async () => void (await result.current.send("an apple")));
      act(() => stream.options?.onDone("Save it?", [card("live")]));
      expect(invalidate).not.toHaveBeenCalledWith(summary);
    });

    /** The next timeline refresh brings the reply the server saved. */
    const savedOnRefresh = (client: QueryClient) =>
      vi.mocked(refreshCoachTimeline).mockImplementationOnce(async () => {
        const reply = {
          id: 12,
          role: "assistant",
          content: "Logged.",
          createdAt: "2026-12-22T12:00:00Z",
          metadata: { blocks: [card("saved")] },
        };
        const question = { ...reply, id: 11, role: "user", metadata: null };
        client.setQueryData(["/api/chat/timeline"], {
          pages: [{ messages: [reply, question] }],
          pageParams: [undefined],
        });
      });

    it("refreshes them when the stream failed after the log", async () => {
      const { result, client } = setup();
      const invalidate = vi.spyOn(client, "invalidateQueries");
      await act(async () => void (await result.current.send("an apple")));
      savedOnRefresh(client);
      await act(async () => stream.options?.onError("network"));
      expect(invalidate).toHaveBeenCalledWith(summary);
    });

    // Back from the background on a dead socket: a partial text, no cards.
    it("refreshes them when the reply ends early without its cards", async () => {
      const { result, client } = setup();
      const invalidate = vi.spyOn(client, "invalidateQueries");
      await act(async () => void (await result.current.send("an apple")));
      savedOnRefresh(client);
      await act(async () => stream.options?.onDone("Log"));
      expect(invalidate).toHaveBeenCalledWith(summary);
    });
  });

  describe("voice call hand-offs", () => {
    it("sends the Coach's written turn, replacing the saved question", async () => {
      const { result } = setup();
      act(() => result.current.setInputText("my draft"));

      let sent = false;
      await act(async () => {
        sent = await result.current.sendHandoff({
          content: "Log two eggs",
          regenerateOf: 41,
        });
      });

      expect(sent).toBe(true);
      expect(stream.startStream).toHaveBeenCalledWith(7, "Log two eggs", {
        writeCards: true,
        homeCards: true,
        regenerateOf: 41,
      });
      // The message box keeps what the user was typing.
      expect(result.current.inputText).toBe("my draft");
    });

    it("sends a refused Regenerate again as a plain message, quietly", async () => {
      const { result, onHandoffResend } = setup();
      await act(async () => {
        await result.current.sendHandoff({
          content: "Log two eggs",
          regenerateOf: 41,
        });
      });

      act(() => stream.options?.onError("conflict", "CONFLICT"));

      expect(onHandoffResend).toHaveBeenCalledWith({ content: "Log two eggs" });
      expect(result.current.error).toBeNull();
      expect(result.current.inputText).toBe("");
      expect(result.current.sentText).toBeNull();
    });

    it("never puts a failed hand-off into the message box", async () => {
      const { result, onHandoffResend } = setup();
      await act(async () => {
        await result.current.sendHandoff({ content: "Log two eggs" });
      });

      act(() => stream.options?.onError("boom", "INTERNAL_ERROR"));

      expect(onHandoffResend).not.toHaveBeenCalled();
      expect(result.current.inputText).toBe("");
      expect(result.current.error).toBeTruthy();
    });

    it("puts a failed typed question back as before", async () => {
      const { result, onHandoffResend } = setup();
      act(() => result.current.setInputText("hello"));
      await act(async () => {
        await result.current.send();
      });

      act(() => stream.options?.onError("conflict", "CONFLICT"));

      expect(onHandoffResend).not.toHaveBeenCalled();
      expect(result.current.inputText).toBe("hello");
    });
  });
});
