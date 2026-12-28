// @vitest-environment jsdom
import React from "react";
import { act, renderHook } from "@testing-library/react";
import { AccessibilityInfo, Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { useCoachHomeTurn } from "../useCoachHomeTurn";
import { createStreamTextStore, type StreamTextStore } from "../useCoachStream";
import { refreshCoachTimeline } from "@/hooks/useCoachTimeline";
import { getViewedCoachConversation } from "@/hooks/useCoachUnreadReplies";
import { clearJobs, getJobs, replyTopic, startJob } from "@/lib/jobs";
import { clearCardTaps, recordCardTap } from "@/lib/coach-card-tap-store";
import { QUERY_KEYS } from "@/lib/query-keys";

const { stream, main, photo, buzz, net, say } = vi.hoisted(() => ({
  say: vi.fn(),
  net: { isOffline: false },
  buzz: vi.fn(),
  photo: {
    options: null as null | {
      onStart: (kind: "photo") => void;
      onSettled: (
        conversationId: number,
        failure: { atDailyLimit: boolean; chatGone?: boolean } | null,
        sentBrief: unknown,
        replyText?: string,
      ) => Promise<void>;
    },
  },
  stream: {
    textStore: null as unknown as StreamTextStore,
    isStreaming: false,
    startStream: vi.fn(),
    options: null as null | {
      trackText?: boolean;
      notifyWhenAway?: boolean;
      onDone: (fullText: string, blocks?: unknown[]) => void;
      onError: (message: string, code?: string) => void;
    },
  },
  main: {
    data: { id: 7 } as { id: number } | undefined,
    refetch: vi.fn(),
  },
}));

vi.mock("@/hooks/useCoachStream", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useCoachStream")>()),
  useCoachStream: (options: NonNullable<typeof stream.options>) => {
    stream.options = options;
    return {
      startStream: stream.startStream,
      isStreaming: stream.isStreaming,
      textStore: stream.textStore,
    };
  },
}));
vi.mock("@/lib/announce-together", () => ({ announceTogether: say }));
vi.mock("@/hooks/useNetworkStatus", () => ({ useNetworkStatus: () => net }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ impact: buzz }),
}));
vi.mock("@/hooks/useCoachPhotoSend", () => ({
  useCoachPhotoSend: (options: NonNullable<typeof photo.options>) => {
    photo.options = options;
    return {
      sendFrom: vi.fn(),
      isSendingPhoto: false,
      isPhotoBusy: () => false,
    };
  },
}));
vi.mock("@/hooks/useCoachTimeline", () => ({
  COACH_TIMELINE_KEY: ["/api/chat/timeline"],
  MAIN_COACH_KEY: ["/api/chat/main"],
  refreshCoachTimeline: vi.fn(async () => true),
  useMainCoachConversation: () => main,
}));

stream.textStore = createStreamTextStore();

type Turn = ReturnType<typeof useCoachHomeTurn>;
/** The words kept in the chat as not sent. */
const kept = (turn: Turn) => turn.unsent.map((u) => u.text);

type OpenCard = Parameters<typeof useCoachHomeTurn>[0]["openCard"];

function setup(
  screenContext?: string,
  openCard: OpenCard = null,
  pages: Parameters<typeof useCoachHomeTurn>[0]["pages"] = [],
) {
  const client = new QueryClient();
  const scrollToEnd = vi.fn();
  const onHandoffResend = vi.fn();
  const hook = renderHook(
    ({ focused, covered = false }: { focused: boolean; covered?: boolean }) =>
      useCoachHomeTurn({
        focused,
        covered,
        pages,
        openCard,
        scrollToEnd,
        openScanner: vi.fn(),
        onPickFailure: vi.fn(),
        onHandoffResend,
        screenContext,
      }),
    {
      initialProps: { focused: true } as {
        focused: boolean;
        covered?: boolean;
      },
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

  it("tells the Coach what is being cooked, but not with a recipe search card's button", async () => {
    const { result } = setup("On step 2 of 5");
    await act(async () => {
      await result.current.send("can I use butter?");
    });
    expect(stream.startStream).toHaveBeenCalledWith(7, "can I use butter?", {
      writeCards: true,
      homeCards: true,
      screenContext: "On step 2 of 5",
    });
  });

  it("says that a typed question is being thought about, not a second try", async () => {
    const say = vi
      .spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions")
      .mockImplementation(() => {});
    say.mockClear();
    const { result } = setup();
    await act(async () => void (await result.current.send("lunch?")));
    expect(say).toHaveBeenCalledWith("Your Coach is thinking", { queue: true });
    act(() => stream.options?.onError("boom", "INTERNAL_ERROR"));
    say.mockClear();
    await act(
      async () =>
        void (await result.current.sendAgain({ messageId: 3, content: "x" })),
    );
    // The screen says "Asking again" there.
    expect(say).not.toHaveBeenCalled();
  });

  it("buzzes for words sent from the box, not for a chip or an empty box", async () => {
    const { result } = setup();
    buzz.mockClear();
    await act(async () => void (await result.current.send()));
    await act(async () => void (await result.current.send("lunch?")));
    expect(buzz).not.toHaveBeenCalled();
    act(() => stream.options?.onError("boom", "INTERNAL_ERROR"));
    act(() => result.current.setInputText("lunch?"));
    await act(async () => void (await result.current.send()));
    expect(buzz).toHaveBeenCalledExactlyOnceWith("medium");
  });

  it("does not track the reply's text on the screen", () => {
    setup();
    expect(stream.options?.trackText).toBe(false);
  });

  // The pill says "Your Coach answered" when the answer lands on another page.
  it("marks the chat as seen only while it is in front", () => {
    const { client, rerender } = setup();
    expect(stream.options?.notifyWhenAway).toBe(true);
    expect(getViewedCoachConversation(client)).toBe(7);
    rerender({ focused: false });
    expect(getViewedCoachConversation(client)).toBeNull();
    rerender({ focused: true });
    expect(getViewedCoachConversation(client)).toBe(7);
  });

  it("shows the reply on the pill only while the chat can't be seen", () => {
    const { rerender } = setup();
    startJob({ kind: "reply", words: "Answering", topic: replyTopic(7) });
    expect(getJobs()).toEqual([]);
    rerender({ focused: true, covered: true });
    expect(getJobs()).toHaveLength(1);
    rerender({ focused: true, covered: false });
    expect(getJobs()).toEqual([]);
    rerender({ focused: false });
    expect(getJobs()).toHaveLength(1);
    act(() => clearJobs());
  });

  it("tells the Coach what was tapped on its cards, once", async () => {
    clearCardTaps();
    const tap = { messageId: 4, blockIndex: 1, control: "button" } as const;
    recordCardTap(tap);
    const { result } = setup();
    await act(async () => void (await result.current.send("and then?")));
    expect(stream.startStream).toHaveBeenLastCalledWith(7, "and then?", {
      writeCards: true,
      homeCards: true,
      cardTaps: [tap],
    });
    act(() => stream.options?.onError("lost"));
    await act(async () => void (await result.current.send("again")));
    expect(stream.startStream).toHaveBeenLastCalledWith(7, "again", {
      writeCards: true,
      homeCards: true,
    });
  });

  it("keeps the question and shows the limit banner at the daily limit", async () => {
    const { result } = setup();
    act(() => result.current.setInputText("one more"));
    await act(async () => {
      await result.current.send();
    });

    act(() => stream.options?.onError("limit", "DAILY_LIMIT_REACHED"));

    expect(result.current.sentText).toBeNull();
    expect(result.current.inputText).toBe("");
    expect(result.current.unsent).toEqual([
      expect.objectContaining({ text: "one more", canRetry: false }),
    ]);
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
    expect(result.current.unsent[0].reason).toBeTruthy();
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

    // Its card comes already saved, so no Save tap says so.
    it.each(["ios", "android"] as const)(
      "is said with the reply (%s)",
      async (os) => {
        const before = Platform.OS;
        Platform.OS = os;
        const say = vi.fn();
        vi.spyOn(
          AccessibilityInfo,
          "announceForAccessibility",
        ).mockImplementation(say);
        vi.spyOn(
          AccessibilityInfo,
          "announceForAccessibilityWithOptions",
        ).mockImplementation((words) => say(words));
        const { result } = setup();
        await act(async () => void (await result.current.send("an apple")));
        const saved = { ...card("saved"), receipt: "✓ Logged 1 apple" };
        act(() => stream.options?.onDone("There you go.", [saved]));
        expect(say).toHaveBeenLastCalledWith(
          "There you go. Logged 1 apple. Undo is on the card.",
        );
        act(() => stream.options?.onDone("", [saved]));
        expect(say).toHaveBeenLastCalledWith(
          "Logged 1 apple. Undo is on the card.",
        );
        Platform.OS = before;
      },
    );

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
        return true;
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

  describe("a reply that ends with nothing", () => {
    const ask = async () => {
      const hook = setup();
      act(() => hook.result.current.setInputText("dinner ideas"));
      await act(async () => void (await hook.result.current.send()));
      return hook;
    };

    it("keeps the words out of the box when the question was saved", async () => {
      const { result, client } = await ask();
      vi.mocked(refreshCoachTimeline).mockImplementationOnce(async () => {
        client.setQueryData(["/api/chat/timeline"], {
          pages: [
            {
              messages: [
                {
                  id: 11,
                  role: "user",
                  content: "dinner ideas",
                  createdAt: "2026-12-22T12:00:00Z",
                  metadata: null,
                },
              ],
            },
          ],
          pageParams: [undefined],
        });
        return true;
      });
      await act(async () => stream.options?.onDone(""));
      expect(result.current.inputText).toBe("");
      expect(result.current.error).toBeNull();
    });

    it("says so when the chat could not be read again", async () => {
      const { result } = await ask();
      vi.mocked(refreshCoachTimeline).mockResolvedValueOnce(false);
      await act(async () => stream.options?.onDone(""));
      expect(result.current.sentText).toBeNull();
      expect(result.current.inputText).toBe("");
      expect(result.current.unsent).toEqual([
        expect.objectContaining({
          text: "dinner ideas",
          reason: "Couldn't load the reply. Check your connection.",
        }),
      ]);
      expect(result.current.error).toBeNull();
    });

    it("never puts a voice hand-off's words into the message box", async () => {
      const { result } = setup();
      await act(async () => {
        await result.current.sendHandoff({ content: "Log two eggs" });
      });
      await act(async () => stream.options?.onDone(""));
      expect(result.current.sentText).toBeNull();
      expect(result.current.inputText).toBe("");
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

    it("keeps a failed typed question in the chat as before", async () => {
      const { result, onHandoffResend } = setup();
      act(() => result.current.setInputText("hello"));
      await act(async () => {
        await result.current.send();
      });

      act(() => stream.options?.onError("conflict", "CONFLICT"));

      expect(onHandoffResend).not.toHaveBeenCalled();
      expect(kept(result.current)).toEqual(["hello"]);
    });
  });

  describe("Try again", () => {
    const retry = { content: "what can I make?", messageId: 41 };

    it("replaces the saved question, and leaves the message box alone", async () => {
      const { result } = setup();
      act(() => result.current.setInputText("my draft"));
      let sent = false;
      await act(async () => {
        sent = await result.current.sendAgain(retry);
      });
      expect(sent).toBe(true);
      expect(stream.startStream).toHaveBeenCalledWith(7, "what can I make?", {
        writeCards: true,
        homeCards: true,
        regenerateOf: 41,
      });
      expect(result.current.sentText).toBe("what can I make?");
      expect(result.current.inputText).toBe("my draft");
    });

    it("sends the open card's edits only while that card stays", async () => {
      const liveCard = { cardId: "c1", edits: { severity: "mild" as const } };
      const { result } = setup(undefined, liveCard);
      await act(async () => {
        await result.current.sendAgain({ ...retry, cardGoes: true });
      });
      expect(stream.startStream.mock.lastCall?.[2]).not.toHaveProperty(
        "liveCard",
      );
      act(() => stream.options?.onError("boom", "INTERNAL_ERROR"));
      await act(async () => {
        await result.current.sendAgain({ ...retry, cardGoes: false });
      });
      expect(stream.startStream).toHaveBeenCalledTimes(2);
      expect(stream.startStream.mock.lastCall?.[2]).toMatchObject({ liveCard });
    });

    const onScreen = [
      [
        {
          id: 42,
          conversationId: 7,
          role: "assistant" as const,
          content: "A bowl.",
          createdAt: "2026-12-26T12:00:00Z",
        },
      ],
    ];
    const failWith = async (messages: object[]) => {
      const view = setup(undefined, null, onScreen);
      view.client.setQueryData(["/api/chat/timeline"], {
        pages: [{ messages, hasMore: false }],
      });
      await act(async () => {
        await view.result.current.sendAgain(retry);
      });
      await act(async () => stream.options?.onError("boom", "INTERNAL_ERROR"));
      return view.result;
    };

    it("says so when it fails, and keeps a question still in the chat out of the box", async () => {
      const result = await failWith([
        { id: 42, role: "assistant", content: "A bowl." },
        { id: 41, role: "user", content: "what can I make?" },
      ]);
      expect(result.current.sentText).toBeNull();
      expect(result.current.error).toBeTruthy();
      expect(result.current.inputText).toBe("");
    });

    it("gives the question back when the server let go of it", async () => {
      const result = await failWith([
        { id: 40, role: "assistant", content: "Hello." },
      ]);
      expect(kept(result.current)).toEqual(["what can I make?"]);
      // Said once, under the words.
      expect(result.current.error).toBeNull();
    });

    it("holds the question until the chat can be read, then gives it back if it is gone", async () => {
      const { result, client } = setup(undefined, null, onScreen);
      const read = (ids: number[]) => ({
        pages: [
          {
            messages: ids.map((id) => ({
              id,
              role: id % 2 ? "user" : "assistant",
              content: "x",
            })),
            hasMore: false,
          },
        ],
      });
      const key = ["/api/chat/timeline"];
      client.setQueryData(key, read([42, 41]));
      await act(async () => void (await result.current.sendAgain(retry)));
      vi.mocked(refreshCoachTimeline).mockResolvedValueOnce(false);
      await act(async () => stream.options?.onError("boom", "INTERNAL_ERROR"));
      // The old copy still shows the exchange: it can't be asked again yet.
      expect(result.current.inputText).toBe("");
      expect(result.current.unsureQuestion).toBe(41);
      // A change made on this phone is not a read of the chat.
      await act(async () => void client.setQueryData(key, read([42, 41])));
      expect(result.current.unsureQuestion).toBe(41);
      await act(
        async () =>
          void (await client.fetchQuery({
            queryKey: key,
            queryFn: async () => read([40]),
          })),
      );
      expect(result.current.unsureQuestion).toBeNull();
      expect(kept(result.current)).toEqual(["what can I make?"]);
    });

    describe("when the chat can't be read after it failed", () => {
      beforeEach(() => {
        vi.useFakeTimers();
        vi.mocked(refreshCoachTimeline).mockResolvedValue(false);
      });
      afterEach(() => {
        vi.mocked(refreshCoachTimeline).mockResolvedValue(true);
        vi.useRealTimers();
      });
      const later = (ms: number) =>
        act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
      const old = [
        { id: 42, role: "assistant", content: "A bowl." },
        { id: 41, role: "user", content: "what can I make?" },
      ];

      it("looks again by itself, and stops once it was read", async () => {
        const result = await failWith(old);
        await later(3000);
        expect(result.current.unsureQuestion).toBe(41);
        // Read, however it reached the phone's copy.
        vi.mocked(refreshCoachTimeline).mockResolvedValue(true);
        await later(5000);
        expect(result.current.unsureQuestion).toBeNull();
        expect(result.current.inputText).toBe("");
        const looks = vi.mocked(refreshCoachTimeline).mock.calls.length;
        await later(60000);
        expect(refreshCoachTimeline).toHaveBeenCalledTimes(looks);
      });

      it("looks again for a second one that failed before the first was settled", async () => {
        const result = await failWith(old);
        await later(60000);
        await act(async () => void (await result.current.sendAgain(retry)));
        await act(async () =>
          stream.options?.onError("boom", "INTERNAL_ERROR"),
        );
        expect(result.current.unsureQuestion).toBe(41);
        vi.mocked(refreshCoachTimeline).mockResolvedValue(true);
        await later(60000);
        expect(result.current.unsureQuestion).toBeNull();
      });

      it("gives the question back when a later look shows it is gone", async () => {
        const result = await failWith([
          { id: 40, role: "assistant", content: "Hello." },
        ]);
        expect(kept(result.current)).toEqual([]);
        vi.mocked(refreshCoachTimeline).mockResolvedValue(true);
        await later(3000);
        expect(kept(result.current)).toEqual(["what can I make?"]);
      });
    });

    it("lets the question be asked again once the chat shows it is still there", async () => {
      const result = await failWith([
        { id: 41, role: "user", content: "what can I make?" },
      ]);
      expect(result.current.unsureQuestion).toBeNull();
    });
  });

  describe("recipe search taps", () => {
    const action = {
      type: "none_of_these" as const,
      flowId: "2f1c2f52-7a4e-4a53-9f5e-6f3c1f0f2b11",
    };
    const tap = async (
      result: ReturnType<typeof setup>["result"],
    ): Promise<boolean> => {
      let sent = false;
      await act(async () => {
        sent = await result.current.sendFinderAction(action, "None of these");
      });
      return sent;
    };

    it("send the button's words with the action", async () => {
      const { result } = setup("On step 2 of 5");
      act(() => result.current.setInputText("my draft"));
      expect(await tap(result)).toBe(true);
      expect(stream.startStream).toHaveBeenCalledWith(7, "None of these", {
        writeCards: true,
        homeCards: true,
        finderAction: action,
      });
      expect(result.current.inputText).toBe("my draft");
    });

    it("never put a button's words into the message box when they fail", async () => {
      const { result } = setup();
      await tap(result);
      act(() => stream.options?.onError("conflict", "CONFLICT"));
      expect(result.current.inputText).toBe("");
      expect(result.current.sentText).toBeNull();
      expect(result.current.error).toBe(
        "Recipe finder isn't available right now.",
      );
      // The next typed question is a plain one again.
      await act(async () => void (await result.current.send("hello")));
      expect(stream.startStream).toHaveBeenLastCalledWith(7, "hello", {
        writeCards: true,
        homeCards: true,
      });
      expect(kept(result.current)).toEqual([]);
      act(() => stream.options?.onError("boom", "INTERNAL_ERROR"));
      expect(kept(result.current)).toEqual(["hello"]);
    });

    // The server drops a tap it has no answer for, question included.
    it("let the chat go when the server had nothing to answer", async () => {
      const { result } = setup();
      await tap(result);
      await act(async () => stream.options?.onDone(""));
      expect(result.current.sentText).toBeNull();
      expect(result.current.inputText).toBe("");
      expect(await tap(result)).toBe(true);
    });
  });

  it("keeps a typed question when nothing was answered or saved", async () => {
    const { result } = setup();
    await act(async () => void (await result.current.send("find ideas")));
    await act(async () => stream.options?.onDone(""));
    expect(result.current.sentText).toBeNull();
    expect(kept(result.current)).toEqual(["find ideas"]);
  });

  it("waits for the saved copy of a reply that is only a card", async () => {
    let arrive = () => {};
    const { result, client } = setup();
    vi.mocked(refreshCoachTimeline).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          arrive = () => {
            client.setQueryData(["/api/chat/timeline"], {
              pages: [
                {
                  messages: [
                    {
                      id: 12,
                      role: "assistant",
                      content: "",
                      createdAt: "2026-12-22T12:00:00Z",
                    },
                  ],
                },
              ],
              pageParams: [undefined],
            });
            resolve(true);
          };
        }),
    );
    await act(async () => void (await result.current.send("a soup")));
    await act(async () =>
      stream.options?.onDone("", [{ type: "recipe_results" }]),
    );
    expect(result.current.sentText).toBe("a soup");
    expect(result.current.pendingReply).toBe("");
    await act(async () => arrive());
    expect(result.current.error).toBeNull();
  });

  describe("when the chat can't be read after the answer came", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      vi.useRealTimers();
      vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(true);
    });

    it("lets the chat go for a card on its own, and looks again", async () => {
      vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(false);
      const { result } = setup();
      await act(async () => void (await result.current.send("a soup")));
      await act(async () =>
        stream.options?.onDone("", [{ type: "recipe_results" }]),
      );
      expect(result.current.sentText).toBeNull();
      expect(result.current.error).toBe(
        "Couldn't load the reply. Check your connection.",
      );
      // It was answered: sending it again would spend another message.
      expect(result.current.inputText).toBe("");
      expect(refreshCoachTimeline).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTime(3000));
      expect(refreshCoachTimeline).toHaveBeenCalledTimes(2);
    });

    // The stream gives no list at all for a reply without cards, such as a
    // recipe the Coach wrote.
    it.each([
      ["alone", undefined],
      ["with a card", [{ type: "recipe_results" }]],
    ])("keeps a written answer %s, and looks again", async (_name, cards) => {
      vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(false);
      const { result } = setup();
      await act(async () => void (await result.current.send("a soup")));
      await act(async () => stream.options?.onDone("Try this soup.", cards));
      expect(result.current.pendingReply).toBe("Try this soup.");
      expect(result.current.error).toBeNull();
      await act(async () => vi.advanceTimersByTime(3000));
      expect(refreshCoachTimeline).toHaveBeenCalledTimes(2);
      // Still offline at the last look: the words stay.
      await act(async () => vi.advanceTimersByTime(12000));
      expect(refreshCoachTimeline).toHaveBeenCalledTimes(4);
      expect(result.current.pendingReply).toBe("Try this soup.");
    });

    it("keeps the question when the last look finds the answer", async () => {
      const refresh = vi.mocked(refreshCoachTimeline);
      refresh.mockReset().mockResolvedValue(false);
      const { result, client } = setup();
      await act(async () => void (await result.current.send("a soup")));
      await act(async () => stream.options?.onDone("Try this soup."));
      await act(async () => vi.advanceTimersByTime(14000));
      const before = refresh.mock.calls.length;
      refresh.mockImplementation(async () => {
        client.setQueryData(["/api/chat/timeline"], {
          pages: [
            {
              messages: [
                {
                  id: 12,
                  role: "assistant",
                  content: "Try this soup.",
                  createdAt: "2026-12-22T12:00:00Z",
                },
              ],
            },
          ],
          pageParams: [undefined],
        });
        return true;
      });
      await act(async () => vi.advanceTimersByTime(1000));
      expect(refresh.mock.calls.length).toBe(before + 1);
      expect(result.current.inputText).toBe("");
      expect(result.current.error).toBeNull();
    });

    it("gives the question back when the server never kept the turn", async () => {
      vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(true);
      const { result } = setup();
      await act(async () => void (await result.current.send("a soup")));
      await act(async () => stream.options?.onDone("Try th"));
      expect(result.current.sentText).toBe("a soup");
      await act(async () => vi.advanceTimersByTime(15000));
      expect(result.current.sentText).toBeNull();
      expect(result.current.unsent).toEqual([
        expect.objectContaining({
          text: "a soup",
          reason: "Couldn't load the reply. Check your connection.",
        }),
      ]);
      expect(result.current.error).toBeNull();
    });
  });
});

/** The chat is read again while the Coach answers: a card was saved. */
describe("useCoachHomeTurn: the question saved before the answer", () => {
  const row = (id: number, role: "user" | "assistant") => ({
    id,
    conversationId: 7,
    role,
    content: "words",
    createdAt: "2026-12-22T12:00:00Z",
  });
  const old = row(10, "assistant");
  const asked = [row(11, "user"), old];
  const answered = [row(12, "assistant"), ...asked];

  function open(messages: typeof asked | null = [old]) {
    const client = new QueryClient();
    const store = (messages: typeof asked) =>
      client.setQueryData(["/api/chat/timeline"], {
        pages: [{ messages }],
        pageParams: [undefined],
      });
    const hook = renderHook(
      (props: { messages: typeof asked | null }) =>
        useCoachHomeTurn({
          focused: true,
          covered: false,
          pages: props.messages ? [props.messages] : [],
          openCard: null,
          scrollToEnd: vi.fn(),
          openScanner: vi.fn(),
          onPickFailure: vi.fn(),
        }),
      {
        initialProps: { messages },
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    return { ...hook, store };
  }

  beforeEach(() => {
    main.data = { id: 7 };
  });
  afterEach(() => {
    stream.isStreaming = false;
    vi.useRealTimers();
    vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(true);
  });

  /** Asked, saved early, then answered; the read after that is still out. */
  async function finishWithReadOut() {
    let read: (ok: boolean) => void = () => {};
    vi.mocked(refreshCoachTimeline)
      .mockReset()
      .mockReturnValueOnce(new Promise((r) => (read = r)))
      .mockResolvedValue(false);
    const view = open();
    await act(async () => void (await view.result.current.send("a soup")));
    stream.isStreaming = true;
    view.store(asked);
    view.rerender({ messages: asked });
    expect(view.result.current.sentText).toBe("a soup");
    expect(view.result.current.questionSaved).toBe(true);
    stream.isStreaming = false;
    await act(async () => stream.options?.onDone("Try this soup."));
    return { ...view, read };
  }

  it("holds the answer until its own saved copy is there", async () => {
    const { result, rerender, store, read } = await finishWithReadOut();
    expect(result.current.pendingReply).toBe("Try this soup.");
    expect(result.current.sentText).toBe("a soup");
    store(answered);
    rerender({ messages: answered });
    expect(result.current.sentText).toBeNull();
    expect(result.current.pendingReply).toBeNull();
    await act(async () => read(true));
    expect(result.current.error).toBeNull();
  });

  it("keeps the answer on screen when the chat can't be read", async () => {
    vi.useFakeTimers();
    const { result, read } = await finishWithReadOut();
    await act(async () => read(false));
    await act(async () => vi.advanceTimersByTime(15000));
    expect(result.current.pendingReply).toBe("Try this soup.");
    expect(result.current.inputText).toBe("");
  });

  it("lets go when the server kept the question and not the answer", async () => {
    const { result, read } = await finishWithReadOut();
    await act(async () => read(true));
    expect(result.current.sentText).toBeNull();
    expect(result.current.inputText).toBe("");
  });

  it("keeps a photo's steps up until its answer is there", async () => {
    const { result, rerender } = open();
    act(() => photo.options?.onStart("photo"));
    rerender({ messages: asked });
    expect(result.current.photoKind).toBe("photo");
    expect(result.current.sentText).not.toBeNull();
    rerender({ messages: answered });
    expect(result.current.sentText).toBeNull();
  });

  it("looks again when the question is there and its answer isn't", async () => {
    vi.useFakeTimers();
    const { read } = await finishWithReadOut();
    await act(async () => read(true));
    const before = vi.mocked(refreshCoachTimeline).mock.calls.length;
    await act(async () => vi.advanceTimersByTime(3000));
    expect(refreshCoachTimeline).toHaveBeenCalledTimes(before + 1);
  });

  it("looks for a late photo answer for a minute", async () => {
    vi.useFakeTimers();
    vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(true);
    open();
    act(() => photo.options?.onStart("photo"));
    await act(async () => void (await photo.options?.onSettled(7, null, null)));
    const before = vi.mocked(refreshCoachTimeline).mock.calls.length;
    await act(async () => vi.advanceTimersByTime(15000));
    const early = vi.mocked(refreshCoachTimeline).mock.calls.length;
    expect(early).toBeGreaterThan(before);
    await act(async () => vi.advanceTimersByTime(45000));
    expect(vi.mocked(refreshCoachTimeline).mock.calls.length).toBeGreaterThan(
      early,
    );
  });

  it("lets go when the last look finds the question alone", async () => {
    vi.useFakeTimers();
    const { result, read } = await finishWithReadOut();
    await act(async () => read(false));
    expect(result.current.sentText).toBe("a soup");
    vi.mocked(refreshCoachTimeline).mockResolvedValue(true);
    await act(async () => vi.advanceTimersByTime(15000));
    expect(result.current.sentText).toBeNull();
    expect(result.current.pendingReply).toBeNull();
    expect(result.current.inputText).toBe("");
  });

  it("keeps a question sent before the chat had loaded", async () => {
    const { result, rerender } = open(null);
    await act(async () => void (await result.current.send("a soup")));
    stream.isStreaming = true;
    rerender({ messages: asked });
    expect(result.current.sentText).toBe("a soup");
    expect(result.current.questionSaved).toBe(false);
  });

  it("knows the first question of an empty chat", async () => {
    const { result, rerender } = open([]);
    await act(async () => void (await result.current.send("a soup")));
    stream.isStreaming = true;
    rerender({ messages: [row(1, "user")] });
    expect(result.current.questionSaved).toBe(true);
  });

  it("does not take the last question for the one on its way", async () => {
    const { result, rerender } = open();
    rerender({ messages: asked });
    await act(async () => void (await result.current.send("a soup")));
    expect(result.current.questionSaved).toBe(false);
  });
});

describe("useCoachHomeTurn after the screen is gone", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(true);
  });

  it("starts no later refresh", async () => {
    vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(false);
    main.data = { id: 7 };
    const { result, unmount } = setup();
    await act(async () => void (await result.current.send("a soup")));
    const done = stream.options?.onDone;
    unmount();
    await act(async () => done?.("Try this soup."));
    expect(refreshCoachTimeline).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("useCoachHomeTurn: a photo sent to a deleted chat", () => {
  it.each([
    [true, 1],
    [undefined, 0],
  ])("with chatGone %s looks for the main chat again", async (chatGone, n) => {
    const { client } = setup();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await act(async () => {
      await photo.options?.onSettled(
        7,
        { atDailyLimit: false, chatGone },
        null,
      );
    });
    expect(
      invalidate.mock.calls.filter(
        (c) => JSON.stringify(c[0]?.queryKey) === '["/api/chat/main"]',
      ),
    ).toHaveLength(n);
  });
});

describe("useCoachHomeTurn: words that weren't sent", () => {
  const row = (
    id: number,
    role: "user" | "assistant",
    content = role === "user" ? "a soup" : "Try this.",
  ) => ({
    id,
    conversationId: 7,
    role,
    content,
    createdAt: new Date().toISOString(),
  });
  type Row = ReturnType<typeof row>;
  const old = row(10, "assistant", "Hi");

  /** The chat on the phone, given oldest first; `saved` is the server's. */
  function open() {
    const client = new QueryClient();
    let show: (rows: Row[]) => void = () => {};
    const hook = renderHook(
      () => {
        const [rows, setRows] = React.useState<Row[]>([old]);
        show = setRows;
        return useCoachHomeTurn({
          focused: true,
          covered: false,
          pages: [rows],
          openCard: null,
          scrollToEnd: vi.fn(),
          openScanner: vi.fn(),
          onPickFailure: vi.fn(),
        });
      },
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    const store = (...rows: Row[]) => {
      const newestFirst = [old, ...rows].reverse();
      client.setQueryData(["/api/chat/timeline"], {
        pages: [{ messages: newestFirst }],
        pageParams: [undefined],
      });
      show(newestFirst);
    };
    /** What reading the chat again brings from now on. */
    const saved = (...rows: Row[]) =>
      vi.mocked(refreshCoachTimeline).mockImplementation(async () => {
        store(...rows);
        return true;
      });
    const read = (...rows: Row[]) => act(async () => store(...rows));
    const turn = () => hook.result.current;
    const send = (text: string) =>
      act(async () => void (await turn().send(text)));
    const fail = (code?: string) =>
      act(async () => stream.options?.onError("boom", code));
    const retry = (id = turn().unsent[0].id) =>
      act(async () => void (await turn().retryUnsent(id)));
    store();
    return { ...hook, turn, read, saved, send, fail, retry };
  }

  beforeEach(() => {
    main.data = { id: 7 };
    stream.startStream.mockReset();
  });
  afterEach(() => {
    net.isOffline = false;
    vi.mocked(refreshCoachTimeline).mockReset().mockResolvedValue(true);
  });

  it("stay in the chat with the reason", async () => {
    say.mockClear();
    const { turn, send, fail } = open();
    await send("a soup");
    await fail("INTERNAL_ERROR");
    expect(turn().unsent).toEqual([
      {
        id: expect.any(String),
        text: "a soup",
        reason: "The Coach couldn't answer just now. Try again.",
        canRetry: true,
        // Where it was said.
        after: expect.toSatisfy((v) => v === null || typeof v === "number"),
        loaded: expect.any(Boolean),
        sentAt: expect.any(Number),
      },
    ]);
    expect(turn().inputText).toBe("");
    // Drawn, and said, under the words only.
    expect(turn().error).toBeNull();
    expect(say.mock.calls).toEqual([
      ["The Coach couldn't answer just now. Try again."],
    ]);
  });

  it("say so when there is no signal, unless the server answered", async () => {
    net.isOffline = true;
    const { turn, send, fail } = open();
    await send("a soup");
    await fail();
    expect(turn().unsent[0].reason).toBe("Not sent. No signal.");
    await send("a stew");
    await fail("RATE_LIMITED");
    expect(turn().unsent[1].reason).toMatch(/too fast/);
  });

  it.each([
    ["the connection broke", undefined, 1],
    ["the server said no", "INTERNAL_ERROR", 0],
  ])("look for a late answer when %s: %s", async (_why, code, looks) => {
    vi.useFakeTimers();
    try {
      const { send, fail } = open();
      await send("a soup");
      await fail(code);
      const before = vi.mocked(refreshCoachTimeline).mock.calls.length;
      await act(async () => vi.advanceTimersByTime(3000));
      expect(refreshCoachTimeline).toHaveBeenCalledTimes(before + looks);
    } finally {
      vi.useRealTimers();
    }
  });

  it("go once the answer is in the chat, however late, for good", async () => {
    const { turn, send, fail, read } = open();
    await send("a soup");
    await fail();
    expect(kept(turn())).toEqual(["a soup"]);
    await read(row(11, "user"), row(12, "assistant"));
    expect(kept(turn())).toEqual([]);
    expect(turn().error).toBeNull();
    // The exchange is deleted later: that is no lost message.
    await read();
    expect(kept(turn())).toEqual([]);
  });

  it("hide while their question is there, and come back if it goes", async () => {
    const { turn, send, fail, saved, read, retry } = open();
    await send("a soup");
    saved(row(11, "user"));
    await fail();
    expect(kept(turn())).toEqual([]);
    // The question alone would leave you wondering.
    expect(turn().error).toBe("The Coach couldn't answer just now. Try again.");
    await read();
    expect(kept(turn())).toEqual(["a soup"]);
    expect(turn().error).toBeNull();
    saved();
    await retry();
    expect(stream.startStream).toHaveBeenCalledTimes(2);
  });

  it("don't leave an old reason behind once something else was sent", async () => {
    const { turn, send, fail, saved } = open();
    await send("a soup");
    saved(row(11, "user"));
    await fail();
    await send("a stew");
    expect(turn().error).toBeNull();
  });

  it("nor while a photo is sent after it, or once that is answered", async () => {
    const { turn, send, fail, saved, read } = open();
    await send("a soup");
    const question = row(11, "user");
    saved(question);
    await fail("INTERNAL_ERROR");
    expect(turn().error).toMatch(/couldn't answer/);
    act(() => photo.options?.onStart("photo"));
    expect(turn().error).toBeNull();
    const answered = [
      question,
      row(12, "user", "Sent a photo"),
      row(13, "assistant"),
    ];
    saved(...answered);
    await act(async () => void (await photo.options?.onSettled(7, null, null)));
    await read(...answered);
    expect(turn().sentText).toBeNull();
    expect(turn().error).toBeNull();
  });

  it("leave the reason to the error line when their question was saved", async () => {
    const { turn, send, fail, saved } = open();
    await send("a soup");
    say.mockClear();
    saved(row(11, "user"));
    await fail("INTERNAL_ERROR");
    // InlineError says what it shows.
    expect(turn().error).toMatch(/couldn't answer/);
    expect(say).not.toHaveBeenCalled();
  });

  describe("Try again", () => {
    it.each([
      ["its question", [row(11, "user")]],
      ["its answer", [row(11, "user"), row(12, "assistant")]],
    ])("sends nothing when the chat already has %s", async (_n, rows) => {
      const { turn, send, fail, saved, retry } = open();
      await send("a soup");
      await fail();
      saved(...rows);
      say.mockClear();
      await retry();
      expect(say.mock.calls).toEqual([
        ["Trying again"],
        ["That message was already sent."],
      ]);
      expect(turn().checkingChat).toBe(false);
      expect(stream.startStream).toHaveBeenCalledTimes(1);
      expect(kept(turn())).toEqual([]);
    });

    it("sends nothing when the chat can't be read, and keeps the words", async () => {
      const { turn, send, fail, retry } = open();
      await send("a soup");
      await fail();
      vi.mocked(refreshCoachTimeline).mockResolvedValue(false);
      await retry();
      expect(stream.startStream).toHaveBeenCalledTimes(1);
      expect(turn().unsent).toEqual([
        expect.objectContaining({
          text: "a soup",
          reason: "Couldn't check the chat. Check your connection.",
          canRetry: true,
        }),
      ]);
    });

    it("sends once when it isn't there, also on two quick taps", async () => {
      const { turn, send, fail, retry } = open();
      await send("a soup");
      await fail();
      const tap = turn().retryUnsent;
      const { id } = turn().unsent[0];
      let done: (ok: boolean) => void = () => {};
      vi.mocked(refreshCoachTimeline).mockReturnValueOnce(
        new Promise((r) => (done = r)),
      );
      await act(async () => {
        void tap(id);
        void tap(id);
      });
      expect(turn().unsent[0]).toMatchObject({
        reason: "Trying again",
        canRetry: false,
      });
      expect(turn().checkingChat).toBe(true);
      // Nor does another message go out meanwhile, or the words get moved.
      await send("a stew");
      act(() => turn().editUnsent(id));
      expect(turn().inputText).toBe("");
      await act(async () => done(true));
      expect(stream.startStream).toHaveBeenCalledTimes(2);
      expect(stream.startStream).toHaveBeenLastCalledWith(
        7,
        "a soup",
        expect.not.objectContaining({ regenerateOf: expect.anything() }),
      );
      expect(turn().sentText).toBe("a soup");
      expect(turn().checkingChat).toBe(false);
      expect(kept(turn())).toEqual([]);
      // It fails again: one copy.
      await fail();
      expect(kept(turn())).toEqual(["a soup"]);
      await retry();
      expect(stream.startStream).toHaveBeenCalledTimes(3);
    });

    it("sends the first of two, not taking the second's answer for its own", async () => {
      const { turn, send, fail, saved, retry } = open();
      await send("a soup");
      await fail();
      await send("a stew");
      expect(kept(turn())).toEqual(["a soup"]);
      saved(row(11, "user", "a stew"), row(12, "assistant", "Beef."));
      await act(async () => stream.options?.onDone("Beef."));
      expect(kept(turn())).toEqual(["a soup"]);
      await retry();
      expect(stream.startStream).toHaveBeenCalledTimes(2 + 1);
      // What came since is no sign that this one was answered.
      expect(turn().sentText).toBe("a soup");
    });

    it("isn't fooled by a reply that only now reached the phone", async () => {
      const { turn, send, fail, saved, retry } = open();
      await send("a soup");
      await fail();
      saved(row(11, "user", "a stew"), row(12, "assistant", "Beef."));
      await retry();
      expect(stream.startStream).toHaveBeenCalledTimes(2);
      expect(turn().sentText).toBe("a soup");
    });

    it("keeps both of two that failed, each with its own words", async () => {
      const { turn, send, fail, retry } = open();
      await send("a soup");
      await fail();
      await send("a stew");
      await fail();
      expect(kept(turn())).toEqual(["a soup", "a stew"]);
      await retry(turn().unsent[1].id);
      expect(kept(turn())).toEqual(["a soup"]);
    });

    it("counts one saved question for one of two with the same words", async () => {
      const { turn, send, fail, saved, retry } = open();
      await send("a soup");
      await fail();
      await send("a soup");
      saved(row(11, "user"), row(12, "assistant"));
      await act(async () => stream.options?.onDone("Try this."));
      expect(kept(turn())).toEqual(["a soup"]);
      await retry();
      expect(stream.startStream).toHaveBeenCalledTimes(3);
    });

    it("finds a question whose earlier twin was asked anew", async () => {
      const { turn, send, fail, saved, read, retry } = open();
      await send("a soup");
      saved(row(11, "user"), row(12, "assistant"));
      await act(async () => stream.options?.onDone("Try this."));
      await act(
        async () =>
          void (await turn().sendAgain({ messageId: 11, content: "a soup" })),
      );
      saved(row(13, "user"), row(14, "assistant"));
      await act(async () => stream.options?.onDone("Try this."));
      await send("a soup");
      saved(row(13, "user"), row(14, "assistant"));
      await fail();
      expect(kept(turn())).toEqual(["a soup"]);
      const landed = [row(13, "user"), row(14, "assistant"), row(15, "user")];
      saved(...landed);
      await retry();
      await read(...landed);
      expect(kept(turn())).toEqual([]);
      expect(stream.startStream).toHaveBeenCalledTimes(3);
    });

    it("keeps the words when the send is refused", async () => {
      const { turn, send, fail, retry, rerender } = open();
      await send("a soup");
      await fail("NOT_FOUND");
      main.data = undefined;
      main.refetch.mockResolvedValue({ data: undefined, error: new Error() });
      rerender();
      await retry();
      expect(stream.startStream).toHaveBeenCalledTimes(1);
      expect(turn().unsent).toEqual([
        expect.objectContaining({ text: "a soup", canRetry: true }),
      ]);
    });

    it("does nothing at the daily limit", async () => {
      const { turn, send, fail, retry } = open();
      await send("a soup");
      await fail("DAILY_LIMIT_REACHED");
      expect(turn().unsent[0].reason).toBe(
        "Not sent. You've reached today's limit.",
      );
      await retry();
      expect(stream.startStream).toHaveBeenCalledTimes(1);
    });
  });

  it("go back into the message box to be changed, before a draft", async () => {
    const { turn, send, fail } = open();
    await send("a soup");
    await fail();
    act(() => turn().editUnsent(turn().unsent[0].id));
    expect(turn().inputText).toBe("a soup");
    expect(kept(turn())).toEqual([]);
    await send("a stew");
    await fail();
    act(() => turn().setInputText("and bread"));
    act(() => turn().editUnsent(turn().unsent[0].id));
    expect(turn().inputText).toBe("a stew\nand bread");
  });
});
