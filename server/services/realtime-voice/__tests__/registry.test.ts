import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { get, hangUpAll, register } from "../registry";
import { VoiceSession, type SidebandSocket } from "../voice-session";

vi.mock("../../../lib/logger", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../../lib/logger")>();
  const log = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    trace: vi.fn(),
  };
  return { ...orig, logger: log, rootLogger: log };
});

function fakeSocket(): SidebandSocket {
  return { send: vi.fn(), close: vi.fn(), on: vi.fn() };
}

function makeSession(sessionId: string, userId: string, callId: string) {
  const hangup = vi.fn().mockResolvedValue(undefined);
  const session = new VoiceSession({
    sessionId,
    socket: fakeSocket(),
    callId,
    userId,
    conversationId: 1,
    tz: "UTC",
    toolOpts: {},
    now: () => 0,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h),
    hangup,
    claimMinute: vi.fn().mockResolvedValue(true),
    minutesLeftToday: 19,
  });
  return { session, hangup };
}

describe("voice session registry", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    await hangUpAll();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("finds a session only for its own user", () => {
    const { session } = makeSession("s1", "1", "rtc_1");
    register(session);
    expect(get("s1", "1")).toBe(session);
    expect(get("s1", "2")).toBeUndefined();
    expect(get("nope", "1")).toBeUndefined();
  });

  it("a second register for the same user ends the first", () => {
    const first = makeSession("s1", "1", "rtc_1");
    const second = makeSession("s2", "1", "rtc_2");
    const other = makeSession("s3", "2", "rtc_3");
    register(first.session);
    register(other.session);
    register(second.session);

    expect(first.session.isEnded).toBe(true);
    expect(first.hangup).toHaveBeenCalledWith("rtc_1");
    expect(get("s1", "1")).toBeUndefined();
    expect(get("s2", "1")).toBe(second.session);
    // Another user's call is untouched.
    expect(get("s3", "2")).toBe(other.session);
    expect(other.hangup).not.toHaveBeenCalled();
  });

  it("an ended session removes itself, and an old one cannot evict the new", async () => {
    const first = makeSession("s1", "1", "rtc_1");
    const second = makeSession("s2", "1", "rtc_2");
    register(first.session);
    register(second.session);
    await first.session.end("user");
    expect(get("s2", "1")).toBe(second.session);

    await second.session.end("socket_closed");
    expect(get("s2", "1")).toBeUndefined();
  });

  it("never stores a session that already ended, nor ends the user's live call for it", async () => {
    const live = makeSession("s1", "1", "rtc_1");
    register(live.session);
    const dead = makeSession("s2", "1", "rtc_2");
    await dead.session.end("socket_closed");
    register(dead.session);
    expect(get("s2", "1")).toBeUndefined();
    expect(get("s1", "1")).toBe(live.session);
    expect(live.session.isEnded).toBe(false);
  });

  it("hangUpAll hangs up every live session", async () => {
    const a = makeSession("s1", "1", "rtc_1");
    const b = makeSession("s2", "2", "rtc_2");
    register(a.session);
    register(b.session);
    await hangUpAll();
    expect(a.hangup).toHaveBeenCalledWith("rtc_1");
    expect(b.hangup).toHaveBeenCalledWith("rtc_2");
    expect(a.session.endReason).toBe("shutdown");
    expect(get("s1", "1")).toBeUndefined();
    expect(get("s2", "2")).toBeUndefined();
  });

  it("hangUpAll settles even when a hangup never answers", async () => {
    const a = makeSession("s1", "1", "rtc_1");
    a.hangup.mockReturnValue(new Promise(() => {}));
    register(a.session);
    const done = vi.fn();
    void hangUpAll({ timeoutMs: 3_000 }).then(done);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(done).toHaveBeenCalled();
  });
});
