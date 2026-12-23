// @vitest-environment jsdom
import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { HandoffSend } from "@/components/coach/coach-voice-utils";
import { useCoachHomeVoice } from "../useCoachHomeVoice";

const { call, voiceStatus, storage, notice } = vi.hoisted(() => ({
  notice: { open: false },
  call: {
    onHandoff: null as null | ((send: HandoffSend) => void),
    start: vi.fn(async () => undefined),
    stop: vi.fn(),
    nativeReady: true,
    state: { status: "idle", minutesLeft: 0 } as {
      status: string;
      minutesLeft: number;
      endReason?: string;
    },
  },
  voiceStatus: vi.fn(async () => ({ available: true, minutesLeftToday: 10 })),
  storage: { seen: "1" as string | null },
}));

vi.mock("@/hooks/useCoachVoiceCall", () => ({
  fetchVoiceStatus: () => voiceStatus(),
  useCoachVoiceCall: (options: { onHandoff: (send: HandoffSend) => void }) => {
    call.onHandoff = options.onHandoff;
    return {
      state: call.state,
      nativeReady: call.nativeReady,
      start: call.start,
      stop: call.stop,
    };
  },
}));
vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({
    screenReaderEnabled: false,
    reducedMotion: false,
  }),
}));
vi.mock("@/hooks/useCoachTimeline", () => ({
  refreshCoachTimeline: vi.fn(async () => undefined),
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async () => storage.seen),
    setItem: vi.fn(async () => undefined),
  },
}));
vi.mock("@/components/ConfirmationModal", () => ({
  useConfirmationModal: () => ({
    confirm: vi.fn(),
    ConfirmationModal: () => null,
    isOpen: notice.open,
  }),
}));

function setup(props: { isCoachPro?: boolean; turnBusy?: boolean } = {}) {
  const client = new QueryClient();
  const sendHandoff = vi.fn(async () => true);
  const hook = renderHook(
    ({ turnBusy }: { turnBusy: boolean }) =>
      useCoachHomeVoice({
        conversationId: 7,
        isCoachPro: props.isCoachPro ?? true,
        focused: true,
        turnBusy,
        sendHandoff,
        onEndLine: vi.fn(),
      }),
    {
      initialProps: { turnBusy: props.turnBusy ?? false },
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { ...hook, sendHandoff };
}

describe("useCoachHomeVoice", () => {
  beforeEach(() => {
    call.start.mockClear();
    call.stop.mockClear();
    call.nativeReady = true;
    call.state = { status: "idle", minutesLeft: 0 };
    voiceStatus.mockClear();
    storage.seen = "1";
  });

  it("offers the call once the server says voice is available", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.canCall).toBe(true));
  });

  it("does not offer the call without Coach Pro, and does not ask the server", async () => {
    const { result } = setup({ isCoachPro: false });
    await act(async () => undefined);
    expect(result.current.canCall).toBe(false);
    expect(voiceStatus).not.toHaveBeenCalled();
  });

  it("does not offer the call in a build without the voice modules", async () => {
    call.nativeReady = false;
    const { result } = setup();
    await act(async () => undefined);
    expect(result.current.canCall).toBe(false);
  });

  it("sends the Coach's written answer once the turn is free", async () => {
    const { rerender, sendHandoff } = setup({ turnBusy: true });

    act(() => call.onHandoff?.({ content: "Log two eggs" }));
    expect(sendHandoff).not.toHaveBeenCalled();

    rerender({ turnBusy: false });
    await waitFor(() =>
      expect(sendHandoff).toHaveBeenCalledWith({ content: "Log two eggs" }),
    );
  });

  it("starts the call at once when the notice was already accepted", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.canCall).toBe(true));
    act(() => result.current.begin());
    await waitFor(() => expect(call.start).toHaveBeenCalled());
  });

  it("says while the first call's notice is open", () => {
    expect(setup().result.current.noticeOpen).toBe(false);
    notice.open = true;
    try {
      expect(setup().result.current.noticeOpen).toBe(true);
    } finally {
      notice.open = false;
    }
  });

  it("does not start a call while a turn is in flight", async () => {
    const { result } = setup({ turnBusy: true });
    act(() => result.current.begin());
    await act(async () => undefined);
    expect(call.start).not.toHaveBeenCalled();
  });
});
