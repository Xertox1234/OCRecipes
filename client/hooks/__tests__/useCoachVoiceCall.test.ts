// @vitest-environment jsdom
/**
 * useCoachVoiceCall's end paths (Coach realtime voice, V3): every end
 * releases the call once and hangs it up at the server once.
 *
 * The hook loads react-native-webrtc and react-native-incall-manager with
 * `require` at first render (an older binary has neither). vite-node runs
 * `require` through Node's own loader, which `vi.mock` does not reach, so
 * the fakes go into Node's require cache under the paths the hook resolves.
 */
import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  request: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api.request(...args),
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
    removeItem: vi.fn(async () => {}),
  },
}));

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  NativeModules: { WebRTCModule: {}, InCallManager: {} },
  AppState: {
    currentState: "active",
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
  DeviceEventEmitter: {
    addListener: vi.fn(() => ({ remove: vi.fn() })),
  },
  PermissionsAndroid: {
    request: vi.fn(async () => "granted"),
    PERMISSIONS: { RECORD_AUDIO: "android.permission.RECORD_AUDIO" },
    RESULTS: { GRANTED: "granted" },
  },
}));

// ── Fake native modules ─────────────────────────────────────────────────────

type Listener = (event?: unknown) => void;

class FakeChannel {
  readyState = "open";
  listeners = new Map<string, Listener[]>();
  send = vi.fn();
  close = vi.fn(() => {
    this.readyState = "closed";
  });
  addEventListener(type: string, cb: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), cb]);
  }
  fire(type: string, event?: unknown) {
    for (const cb of this.listeners.get(type) ?? []) cb(event);
  }
}

const native = vi.hoisted(() => ({
  pcs: [] as unknown[],
  tracks: [] as { stop: ReturnType<typeof vi.fn> }[],
  inCall: {
    start: vi.fn(),
    stop: vi.fn(),
    setForceSpeakerphoneOn: vi.fn(),
  },
}));

class FakePeerConnection {
  connectionState = "new";
  channel = new FakeChannel();
  close = vi.fn();
  addTrack = vi.fn();
  setLocalDescription = vi.fn(async () => {});
  setRemoteDescription = vi.fn(async () => {});
  constructor() {
    native.pcs.push(this);
  }
  addEventListener() {}
  createDataChannel() {
    return this.channel;
  }
  async createOffer() {
    return { type: "offer", sdp: "v=0 offer" };
  }
}

const fakeWebrtc = {
  RTCPeerConnection: FakePeerConnection,
  mediaDevices: {
    getUserMedia: vi.fn(async () => {
      const track = { stop: vi.fn() };
      native.tracks.push(track);
      return { getTracks: () => [track] };
    }),
  },
};

const { createRequire } = process.getBuiltinModule("node:module");
// An absolute path from the project root (vitest's cwd): under jsdom,
// import.meta.url reads as an http:// URL, which Node refuses.
const hookRequire = createRequire(
  `${process.cwd()}/client/hooks/useCoachVoiceCall.ts`,
);
const injected = [
  [hookRequire.resolve("react-native-webrtc"), fakeWebrtc],
  [
    hookRequire.resolve("react-native-incall-manager"),
    { default: native.inCall },
  ],
] as const;
for (const [file, exports] of injected) {
  hookRequire.cache[file] = {
    id: file,
    filename: file,
    loaded: true,
    exports,
  } as NodeJS.Module;
}
afterAll(() => {
  for (const [file] of injected) delete hookRequire.cache[file];
});

// Imported after the cache is primed (the hook requires at first render).
const { useCoachVoiceCall } = await import("../useCoachVoiceCall");

// ── Server ──────────────────────────────────────────────────────────────────

const SESSION_PATH = "/api/coach/voice/session";
const END_PATH = "/api/coach/voice/session/s1/end";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

let session = deferred<{ json: () => Promise<unknown> }>();

const json = (body: unknown) => ({ json: async () => body });

function callsTo(method: string, path: string) {
  return api.request.mock.calls.filter(([m, p]) => m === method && p === path);
}

function render() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, queryFn: async () => [] },
    },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return renderHook(
    () =>
      useCoachVoiceCall({
        conversationId: 7,
        cardCapability: { writeCards: true },
        onHandoff: vi.fn(),
      }),
    { wrapper },
  );
}

/** Starts a call and waits for the session POST to be on its way. */
async function placeCall(view: ReturnType<typeof render>) {
  act(() => {
    void view.result.current.start();
  });
  await waitFor(() => expect(callsTo("POST", SESSION_PATH)).toHaveLength(1));
}

/** Answers the session POST and waits for the call to be live. */
async function goLive(view: ReturnType<typeof render>) {
  await placeCall(view);
  await act(async () => {
    session.resolve(json({ sdp: "v=0 answer", sessionId: "s1" }));
  });
  await waitFor(() => expect(view.result.current.state.status).toBe("live"));
}

beforeEach(() => {
  vi.clearAllMocks();
  native.pcs = [];
  native.tracks = [];
  session = deferred();
  api.request.mockImplementation((method: string, path: string) => {
    if (method === "GET") {
      return Promise.resolve(json({ available: true, minutesLeftToday: 20 }));
    }
    if (path === SESSION_PATH) return session.promise;
    return Promise.resolve(json({}));
  });
});

describe("useCoachVoiceCall end paths", () => {
  it("loads the native modules", () => {
    const view = render();
    expect(view.result.current.nativeReady).toBe(true);
  });

  it("a Stop while the session POST is pending hangs up once it answers", async () => {
    const view = render();
    await placeCall(view);

    act(() => view.result.current.stop());
    expect(view.result.current.state).toMatchObject({
      status: "ended",
      endReason: "user",
    });
    expect(native.tracks[0].stop).toHaveBeenCalled();
    // No session id yet: nothing to hang up.
    expect(callsTo("POST", END_PATH)).toHaveLength(0);

    await act(async () => {
      session.resolve(json({ sdp: "v=0 answer", sessionId: "s1" }));
    });
    await waitFor(() => expect(callsTo("POST", END_PATH)).toHaveLength(1));
    // The call never goes live, and is hung up only once.
    await act(async () => {});
    expect(callsTo("POST", END_PATH)).toHaveLength(1);
    expect(view.result.current.state.status).toBe("ended");
  });

  it("a closed data channel ends the call as a drop and hangs up once", async () => {
    const view = render();
    await goLive(view);
    const pc = native.pcs[0] as FakePeerConnection;

    act(() => pc.channel.fire("close"));

    expect(view.result.current.state).toMatchObject({
      status: "ended",
      endReason: "channel_closed",
    });
    expect(callsTo("POST", END_PATH)).toHaveLength(1);
    // A second close (the release closing it again) changes nothing.
    act(() => pc.channel.fire("close"));
    expect(callsTo("POST", END_PATH)).toHaveLength(1);
    expect(native.tracks[0].stop).toHaveBeenCalled();
    expect(pc.close).toHaveBeenCalled();
  });

  it("leaving the chat mid-call hangs up and releases the call", async () => {
    const view = render();
    await goLive(view);
    const pc = native.pcs[0] as FakePeerConnection;

    view.unmount();

    expect(callsTo("POST", END_PATH)).toHaveLength(1);
    expect(native.tracks[0].stop).toHaveBeenCalled();
    expect(pc.close).toHaveBeenCalled();
    expect(pc.channel.close).toHaveBeenCalled();
    expect(native.inCall.stop).toHaveBeenCalled();
  });
});
