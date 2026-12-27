// @vitest-environment jsdom
import { ApiError } from "@/lib/api-error";
import { renderHook, act, waitFor } from "@testing-library/react";
import { AppState, type AppStateStatus } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { AUTH_STORAGE_KEY } from "@/lib/durable-owner";
import { setPendingAudience, takePendingAudience } from "@/lib/plan-audience";
import { recordCardTap, takeCardTaps } from "@/lib/coach-card-tap-store";
import {
  getFormAnswers,
  setFormAnswers,
} from "@/components/coach/blocks/write-cards/write-card-session";
import type { User } from "@shared/types/auth";

import { useAuth, AUTH_ME_TIMEOUT_MS } from "../useAuth";
import {
  registerPushToken,
  subscribePushTokenRotation,
  unregisterPushToken,
} from "@/lib/push-token-registration";

// Create mock storage and functions that survive vi.mock hoisting
const {
  mockAsyncStorage,
  mockTokenStorage,
  mockApiRequest,
  mockGetApiUrl,
  mockFetch,
  mockQueryClient,
  mockNotifySessionExpired,
  mockClearOfflineQueue,
  mockClearHomeActionsState,
  mockClearFeatureTipsState,
  mockClearBriefSeen,
  mockClearChatCook,
  mockClearAiNotices,
  mockClearCookRingAnswer,
  mockClearChatSearches,
  mockClearScheduledCoachReminders,
  mockClearImportBrowserData,
  mockClearDeviceImageLeftovers,
  mockWhenQueryCacheRestored,
} = vi.hoisted(() => {
  const mockAsyncStorage: Record<string, string> = {};
  return {
    mockAsyncStorage,
    mockTokenStorage: {
      get: vi.fn(),
      // Defaults to get()'s answer (set in beforeEach) so every test that
      // stubs get() drives checkAuth's first, strict read too.
      getOrThrow: vi.fn(),
      set: vi.fn(),
      clear: vi.fn(),
      invalidateCache: vi.fn(),
    },
    mockApiRequest: vi.fn(),
    mockGetApiUrl: vi.fn(() => "http://localhost:3000"),
    mockFetch: vi.fn(),
    mockQueryClient: { clear: vi.fn() },
    mockNotifySessionExpired: vi.fn(),
    // Resolve `true` (a confirmed wipe): clearDurableLocalState ANDs these into
    // the boolean reconcileDurableOwner reads to decide whether to advance the
    // durable-owner marker. A default of `undefined` would poison that accounting
    // to falsy and the marker would never advance.
    mockClearOfflineQueue: vi.fn().mockResolvedValue(true),
    mockClearHomeActionsState: vi.fn().mockResolvedValue(true),
    mockClearFeatureTipsState: vi.fn().mockResolvedValue(true),
    mockClearBriefSeen: vi.fn().mockResolvedValue(true),
    mockClearChatCook: vi.fn().mockResolvedValue(true),
    mockClearAiNotices: vi.fn().mockResolvedValue(true),
    mockClearCookRingAnswer: vi.fn().mockResolvedValue(true),
    mockClearChatSearches: vi.fn().mockResolvedValue(true),
    mockClearScheduledCoachReminders: vi.fn().mockResolvedValue(true),
    mockClearImportBrowserData: vi.fn().mockResolvedValue(true),
    mockClearDeviceImageLeftovers: vi.fn().mockResolvedValue(undefined),
    // Default: the persisted-cache restore gate is already settled, so the sweep
    // proceeds immediately. Individual tests override with a deferred promise to
    // assert the sweep waits for restoration before clearing.
    mockWhenQueryCacheRestored: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn((key: string) =>
      Promise.resolve(mockAsyncStorage[key] ?? null),
    ),
    setItem: vi.fn((key: string, value: string) => {
      mockAsyncStorage[key] = value;
      return Promise.resolve();
    }),
    removeItem: vi.fn((key: string) => {
      delete mockAsyncStorage[key];
      return Promise.resolve();
    }),
  },
}));

const { mockTrustKeyStorage } = vi.hoisted(() => ({
  mockTrustKeyStorage: {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
  },
}));

const { mockPendingRevokeStorage } = vi.hoisted(() => ({
  mockPendingRevokeStorage: {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@/lib/token-storage", () => ({
  tokenStorage: mockTokenStorage,
  trustKeyStorage: mockTrustKeyStorage,
  pendingRevokeStorage: mockPendingRevokeStorage,
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
  getApiUrl: () => mockGetApiUrl(),
  queryClient: mockQueryClient,
  notifySessionExpired: () => mockNotifySessionExpired(),
  whenQueryCacheRestored: () => mockWhenQueryCacheRestored(),
}));

const { mockUnsubscribeRotation } = vi.hoisted(() => ({
  mockUnsubscribeRotation: vi.fn(),
}));
vi.mock("@/lib/push-token-registration", () => ({
  registerPushToken: vi.fn().mockResolvedValue(null),
  unregisterPushToken: vi.fn().mockResolvedValue(undefined),
  subscribePushTokenRotation: vi.fn(() => mockUnsubscribeRotation),
}));

vi.mock("@/lib/offline-queue", () => ({
  clearOfflineQueue: () => mockClearOfflineQueue(),
}));

vi.mock("@/lib/feature-tips-storage", () => ({
  clearFeatureTipsState: () => mockClearFeatureTipsState(),
}));
vi.mock("@/lib/coach-brief-seen", () => ({
  clearBriefSeen: () => mockClearBriefSeen(),
}));
vi.mock("@/lib/ai-notice-log", () => ({
  clearAiNotices: () => mockClearAiNotices(),
}));
vi.mock("@/lib/cook-ring-answer", () => ({
  clearCookRingAnswer: () => mockClearCookRingAnswer(),
}));
vi.mock("@/lib/recent-chat-searches", () => ({
  clearChatSearches: () => mockClearChatSearches(),
}));
vi.mock("@/lib/chat-cook-session", () => ({
  clearChatCook: () => mockClearChatCook(),
}));

vi.mock("@/lib/home-actions-storage", () => ({
  clearHomeActionsState: () => mockClearHomeActionsState(),
}));

vi.mock("@/hooks/useNotebookNotifications", () => ({
  clearScheduledCoachReminders: () => mockClearScheduledCoachReminders(),
}));

vi.mock("../../../modules/webview-site-data", () => ({
  clearImportBrowserData: () => mockClearImportBrowserData(),
}));

vi.mock("@/lib/device-leftovers", () => ({
  clearDeviceImageLeftovers: () => mockClearDeviceImageLeftovers(),
}));

const { mockLoggerError } = vi.hoisted(() => ({ mockLoggerError: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { error: mockLoggerError, warn: vi.fn(), info: vi.fn() },
}));

const { mockGetProviderToken } = vi.hoisted(() => ({
  mockGetProviderToken: vi.fn(),
}));
vi.mock("@/lib/social-sign-in", () => ({
  getProviderToken: (...args: unknown[]) => mockGetProviderToken(...args),
}));

// The send-once behaviour is covered in lib/__tests__/timezone.test.ts; mocked
// here so its profile PUT does not interleave with these apiRequest assertions.
const { mockSendDeviceTimezoneOnce } = vi.hoisted(() => ({
  mockSendDeviceTimezoneOnce: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/timezone", () => ({
  sendDeviceTimezoneOnce: (...args: unknown[]) =>
    mockSendDeviceTimezoneOnce(...args),
}));

const originalFetch = globalThis.fetch;
globalThis.fetch = mockFetch;

afterAll(() => {
  globalThis.fetch = originalFetch;
});

// `users.id` is a varchar (UUID in prod) — a string, as `isUser` requires.
const fakeUser = { id: "1", username: "testuser", createdAt: "2024-01-01" };

describe("useAuth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(mockAsyncStorage).forEach((k) => delete mockAsyncStorage[k]);
    mockTokenStorage.getOrThrow.mockReset();
    mockTokenStorage.getOrThrow.mockImplementation(() =>
      mockTokenStorage.get(),
    );
    mockPendingRevokeStorage.get.mockReset();
    mockPendingRevokeStorage.get.mockResolvedValue(null);
  });

  describe("checkAuth", () => {
    it("sets unauthenticated state when no token exists", async () => {
      mockTokenStorage.get.mockResolvedValue(null);

      const { result } = renderHook(() => useAuth());

      expect(result.current.isLoading).toBe(true);

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    // R47: a failed privacy wipe must leave an off-device signal, not just
    // ok=false (which only gates the owner-marker advance).
    describe("reports a failed durable-state wipe (R47)", () => {
      it("reports a wipe step that returned false", async () => {
        const { logger } = await import("@/lib/logger");
        const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
        try {
          mockTokenStorage.get.mockResolvedValue(null);
          mockClearOfflineQueue.mockResolvedValueOnce(false);

          const { result } = renderHook(() => useAuth());
          await waitFor(() => expect(result.current.isLoading).toBe(false));

          expect(errorSpy).toHaveBeenCalledWith(
            "Durable local state wipe incomplete",
            expect.anything(),
          );
        } finally {
          errorSpy.mockRestore();
        }
      });

      it("reports a throwing query-cache clear", async () => {
        const { logger } = await import("@/lib/logger");
        const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});
        try {
          mockTokenStorage.get.mockResolvedValue(null);
          const boom = new Error("clear failed");
          mockQueryClient.clear.mockImplementationOnce(() => {
            throw boom;
          });

          const { result } = renderHook(() => useAuth());
          await waitFor(() => expect(result.current.isLoading).toBe(false));

          expect(errorSpy).toHaveBeenCalledWith(
            "Durable local state wipe: query cache clear failed",
            boom,
          );
        } finally {
          errorSpy.mockRestore();
        }
      });
    });

    it("sweeps the durable offline queue + persisted query cache on the cold-start no-token path (extends the sweep to the 5th teardown path, consistent with logout/expireSession/deleteAccount/dead-token)", async () => {
      // The `if (!token)` cold-start branch is the one teardown-shaped path that
      // did not run the durable sweep. A force-quit can interrupt a session
      // teardown in the gap between tokenStorage.clear() and
      // clearDurableLocalState(), leaving the durable offline queue / persisted
      // query cache on disk with NO token; the next cold launch takes this branch.
      // Extending the sweep here makes all five teardown paths consistent and
      // clears the prior session's residual durable state. The startup-sequencing
      // race this branch once lost is now closed: clearOfflineQueue serializes
      // against the in-flight initOfflineQueue() re-persist (see offline-queue.ts)
      // and the query-cache clear awaits the persister restore (whenQueryCacheRestored),
      // so neither can resurrect the swept state — covering this AND the dead-token
      // path. (Those serialization/gating behaviors are unit-tested directly in
      // offline-queue.test.ts and the restore-gate test below; this test asserts
      // the no-token branch invokes the sweep.) The sweep is a verified no-op on
      // the common "fresh install, never logged in" cold start (empty queue /
      // absent cache key / empty cache).
      mockTokenStorage.get.mockResolvedValue(null);

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(mockClearOfflineQueue).toHaveBeenCalled();
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        "@ocrecipes_query_cache",
      );
      expect(mockQueryClient.clear).toHaveBeenCalled();
      // Still reaches unauthenticated state, and never hits the network.
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("waits for the persisted query cache to finish restoring before clearing it (no cross-user rehydrate)", async () => {
      // The durable sweep's queryClient.clear() must not run BEFORE the
      // PersistQueryClientProvider has finished restoring the prior session's
      // cache — otherwise the in-flight restore rehydrates user A's data into
      // memory AFTER the clear (and the persister re-writes it to disk),
      // re-exposing it under user B on a shared device. The sweep gates on the
      // restore-complete signal (whenQueryCacheRestored).
      mockTokenStorage.get.mockResolvedValue(null); // no-token teardown-shaped path
      let resolveRestore: () => void = () => {};
      mockWhenQueryCacheRestored.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveRestore = resolve;
        }),
      );

      const { result } = renderHook(() => useAuth());

      // The sweep has reached the durable-queue clear (we're inside the gated
      // block) but the cache restore is still in flight, so the cache clear must
      // NOT have fired yet.
      await waitFor(() => expect(mockClearOfflineQueue).toHaveBeenCalled());
      expect(mockQueryClient.clear).not.toHaveBeenCalled();

      // Restoration completes → the sweep proceeds and clears the in-memory cache.
      resolveRestore();
      await waitFor(() => expect(mockQueryClient.clear).toHaveBeenCalled());
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        "@ocrecipes_query_cache",
      );
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.isAuthenticated).toBe(false);
    });

    it("authenticates with valid token and caches user", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.isAuthenticated).toBe(true);
      expect(result.current.user).toEqual(fakeUser);
      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:3000/api/auth/me",
        expect.objectContaining({
          headers: { Authorization: "Bearer valid-token" },
          // R16: the check is bounded by a deadline signal.
          signal: expect.any(AbortSignal),
        }),
      );
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBe(
        JSON.stringify(fakeUser),
      );
    });

    it("hands the signed-in user to the timezone sender, and a failing sender never blocks sign-in", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });
      mockSendDeviceTimezoneOnce.mockRejectedValueOnce(new Error("offline"));

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });
      expect(mockSendDeviceTimezoneOnce).toHaveBeenCalledTimes(1);
      expect(mockSendDeviceTimezoneOnce).toHaveBeenCalledWith("1");
    });

    // Auth audit 2026-10-10 L7: a /me started under token A that finishes after
    // the token changed (sign-out + new sign-in, 2FA token swap) must neither
    // clear the NEW token nor write A's profile over the new session.
    it("drops a /me 401 that finishes after the token changed (keeps the new token)", async () => {
      mockTokenStorage.get
        .mockResolvedValueOnce("token-A")
        .mockResolvedValue("token-B");
      mockFetch.mockResolvedValue({ ok: false, status: 401 });

      renderHook(() => useAuth());

      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      await act(async () => {});
      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
    });

    it("drops a /me success that finishes after the token changed (no stale profile write)", async () => {
      mockTokenStorage.get
        .mockResolvedValueOnce("token-A")
        .mockResolvedValue("token-B");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      renderHook(() => useAuth());

      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      await act(async () => {});
      expect(vi.mocked(AsyncStorage.setItem)).not.toHaveBeenCalledWith(
        "@ocrecipes_auth",
        expect.anything(),
      );
    });

    it("clears token on invalid/expired token (non-ok response)", async () => {
      mockTokenStorage.get.mockResolvedValue("expired-token");
      mockFetch.mockResolvedValue({ ok: false, status: 401 });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
      expect(mockTokenStorage.clear).toHaveBeenCalled();
    });

    it("clears the offline queue AND persisted query cache on a dead-token check (4th teardown path — cross-user leak)", async () => {
      // The dead-token branch of checkAuth is a session teardown: a token that
      // expired/was revoked server-side is detected on cold launch / foreground
      // resume. It must run the SAME privacy cleanup as logout/expireSession/
      // deleteAccount, or user A's persisted food-log/dietary cache rehydrates
      // into user B's next sign-in (deterministic, no race — login() does not
      // clear it and query keys are not user-namespaced). The SessionExpiryBridge
      // can't cover this: its isAuthenticated gate is false on cold launch.
      mockTokenStorage.get.mockResolvedValue("expired-token");
      mockFetch.mockResolvedValue({ ok: false, status: 401 });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(mockClearOfflineQueue).toHaveBeenCalled();
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        "@ocrecipes_query_cache",
      );
      expect(mockQueryClient.clear).toHaveBeenCalled();
    });

    it("fires the session-expiry emitter on a 401 from /me (so foreground-resume expiry is not silent)", async () => {
      // The proactive /me check uses raw fetch (not the interceptor). Routing a
      // 401 through the same emitter lets the SessionExpiryBridge show the
      // 'session expired' toast on foreground resume; its isAuthenticated gate
      // keeps a cold-launch expired token silent.
      mockTokenStorage.get.mockResolvedValue("expired-token");
      mockFetch.mockResolvedValue({ ok: false, status: 401 });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(mockNotifySessionExpired).toHaveBeenCalled();
      // Still clears locally too (covers cold-launch, where the bridge ignores).
      expect(mockTokenStorage.clear).toHaveBeenCalled();
    });

    it("does NOT fire the session-expiry emitter on a non-401 /me failure", async () => {
      // A 500 from /me is not session death — don't trigger the logout path.
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({ ok: false, status: 500 });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(mockNotifySessionExpired).not.toHaveBeenCalled();
    });

    // A 429 or a 5xx during a deploy is not session death. It used to clear
    // the token AND the offline queue, signing the user out and dropping
    // queued food logs (pre-launch audit 2026-10-29).
    it.each([403, 404, 408, 429, 500, 502, 503, 504])(
      "keeps the session and the offline queue on a %i from /me",
      async (status) => {
        mockTokenStorage.get.mockResolvedValue("valid-token");
        mockFetch.mockResolvedValue({ ok: false, status });
        mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);
        // The common resume: this device's stores already belong to this user.
        mockAsyncStorage["@ocrecipes_durable_owner"] = String(fakeUser.id);

        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        expect(result.current.isAuthenticated).toBe(true);
        expect(result.current.user).toEqual(fakeUser);
        expect(mockTokenStorage.clear).not.toHaveBeenCalled();
        expect(mockClearOfflineQueue).not.toHaveBeenCalled();
        expect(mockQueryClient.clear).not.toHaveBeenCalled();
        expect(mockAsyncStorage["@ocrecipes_auth"]).toBe(
          JSON.stringify(fakeUser),
        );
        expect(mockNotifySessionExpired).not.toHaveBeenCalled();
      },
    );

    it("keeps the token on a 503 from /me even with no cached profile", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({ ok: false, status: 503 });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
      expect(mockClearOfflineQueue).not.toHaveBeenCalled();
      expect(result.current.isAuthenticated).toBe(false);
    });

    // A captive portal or a proxy can answer 200 with JSON that is not a
    // user. It used to be cached as the profile and set as the signed-in user
    // (reliability audit 2026-11-19, L-crel-3).
    it.each([
      ["an object with no user fields", { status: "ok" }],
      ["a user with a non-string id", { id: 1, username: "testuser" }],
      ["null", null],
      ["an array", [fakeUser]],
    ])(
      "treats a 200 from /me carrying %s like a network failure",
      async (_name, body) => {
        mockTokenStorage.get.mockResolvedValue("valid-token");
        mockFetch.mockResolvedValue({
          ok: true,
          status: 200,
          json: () => Promise.resolve(body),
        });
        mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);
        mockAsyncStorage["@ocrecipes_durable_owner"] = String(fakeUser.id);

        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        // Resumed from the cached profile; nothing cached, nothing wiped.
        expect(result.current.isAuthenticated).toBe(true);
        expect(result.current.user).toEqual(fakeUser);
        expect(mockAsyncStorage["@ocrecipes_auth"]).toBe(
          JSON.stringify(fakeUser),
        );
        expect(mockTokenStorage.clear).not.toHaveBeenCalled();
        expect(mockClearOfflineQueue).not.toHaveBeenCalled();
        expect(mockQueryClient.clear).not.toHaveBeenCalled();
        expect(mockNotifySessionExpired).not.toHaveBeenCalled();
      },
    );

    it("treats a 200 from /me that is not JSON (a portal's HTML page) like a network failure", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.reject(new SyntaxError("Unexpected token <")),
      });
      mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);
      mockAsyncStorage["@ocrecipes_durable_owner"] = String(fakeUser.id);

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.isAuthenticated).toBe(true);
      expect(result.current.user).toEqual(fakeUser);
      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
      expect(mockClearOfflineQueue).not.toHaveBeenCalled();
    });

    it("keeps the token on a wrong-shaped 200 from /me even with no cached profile", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ status: "ok" }),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBeUndefined();
      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
      expect(mockClearOfflineQueue).not.toHaveBeenCalled();
    });

    it("retries a failed token read once and proceeds when the retry succeeds", async () => {
      mockTokenStorage.getOrThrow.mockRejectedValueOnce(new Error("locked"));
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockAsyncStorage["@ocrecipes_durable_owner"] = String(fakeUser.id);
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
      expect(mockTokenStorage.getOrThrow).toHaveBeenCalledTimes(2);
      expect(mockClearOfflineQueue).not.toHaveBeenCalled();
    });

    it("does NOT sweep durable state or clear the token when the token read keeps failing", async () => {
      mockTokenStorage.getOrThrow.mockRejectedValue(new Error("locked"));
      mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);
      mockAsyncStorage["@ocrecipes_durable_owner"] = String(fakeUser.id);

      const { result } = renderHook(() => useAuth());

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(mockClearOfflineQueue).not.toHaveBeenCalled();
      expect(mockQueryClient.clear).not.toHaveBeenCalled();
      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
      expect(mockFetch).not.toHaveBeenCalled();
      // Resumes from the cached user, like an offline start.
      expect(result.current.isAuthenticated).toBe(true);
      expect(result.current.user).toEqual(fakeUser);
    });

    it("falls back to cached user on network error", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockRejectedValue(new Error("Network error"));
      mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.isAuthenticated).toBe(true);
      expect(result.current.user).toEqual(fakeUser);
    });

    it("falls back to the cached user when /me hangs (R16: bounded, not an endless spinner)", async () => {
      vi.useFakeTimers();
      try {
        mockTokenStorage.get.mockResolvedValue("valid-token");
        // A hung connection: settles only if its signal aborts.
        mockFetch.mockImplementation(
          (_url: unknown, init?: RequestInit) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => {
                const err = new Error("Aborted");
                err.name = "AbortError";
                reject(err);
              });
            }),
        );
        mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);

        const { result } = renderHook(() => useAuth());
        await act(async () => {
          await vi.advanceTimersByTimeAsync(AUTH_ME_TIMEOUT_MS);
        });

        expect(result.current.isLoading).toBe(false);
        expect(result.current.isAuthenticated).toBe(true);
        expect(result.current.user).toEqual(fakeUser);
      } finally {
        vi.useRealTimers();
      }
    });

    it("sets unauthenticated on network error with no cache", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockRejectedValue(new Error("Network error"));

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
    });

    it("handles a corrupt cached blob WITHOUT a silent logout (token preserved, poison key dropped)", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockRejectedValue(new Error("Network error"));
      // Unparseable JSON — today this throws out of the network-error catch and
      // silently logs the user out.
      mockAsyncStorage["@ocrecipes_auth"] = "{ corrupt-not-json";

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // The session token MUST survive — the corrupt cache is the problem, not
      // the token. This is what makes it not a "logout": the next foreground
      // re-check / relaunch re-validates and restores the session.
      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
      // The poison blob is removed so it stops re-throwing on later reads.
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBeUndefined();
      // Offline + no usable cache → unauthenticated, but recoverable.
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
    });

    it("treats a parseable but wrong-shaped cached blob like a corrupt one", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockRejectedValue(new Error("Network error"));
      // Valid JSON, but not a user: must not resume as an authenticated session.
      mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify({ username: 42 });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBeUndefined();
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
    });
  });

  describe("push token upkeep (R20)", () => {
    const signedInViaMe = () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });
    };

    it("re-registers the push token without prompting when /me restores a session", async () => {
      signedInViaMe();

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      expect(vi.mocked(registerPushToken)).toHaveBeenCalledWith({
        prompt: false,
      });
    });

    it("does not register on a cold start with no token, or a dead token", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      const first = renderHook(() => useAuth());
      await waitFor(() => expect(first.result.current.isLoading).toBe(false));
      first.unmount();

      mockTokenStorage.get.mockResolvedValue("expired-token");
      mockFetch.mockResolvedValue({ ok: false, status: 401 });
      const second = renderHook(() => useAuth());
      await waitFor(() => expect(second.result.current.isLoading).toBe(false));

      expect(vi.mocked(registerPushToken)).not.toHaveBeenCalled();
      expect(vi.mocked(subscribePushTokenRotation)).not.toHaveBeenCalled();
    });

    it("listens for token rotation while signed in and stops before logout unregisters", async () => {
      signedInViaMe();

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
      await waitFor(() =>
        expect(vi.mocked(subscribePushTokenRotation)).toHaveBeenCalledTimes(1),
      );
      expect(mockUnsubscribeRotation).not.toHaveBeenCalled();

      mockApiRequest.mockResolvedValue({});
      await act(async () => {
        await result.current.logout();
      });

      expect(mockUnsubscribeRotation).toHaveBeenCalled();
      expect(mockUnsubscribeRotation.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(unregisterPushToken).mock.invocationCallOrder[0],
      );
    });

    it("stops listening on unmount", async () => {
      signedInViaMe();

      const { result, unmount } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
      await waitFor(() =>
        expect(vi.mocked(subscribePushTokenRotation)).toHaveBeenCalled(),
      );
      unmount();

      expect(mockUnsubscribeRotation).toHaveBeenCalled();
    });
  });

  describe("foreground re-check (AppState)", () => {
    let appStateHandler: ((state: AppStateStatus) => void) | undefined;

    beforeEach(() => {
      appStateHandler = undefined;
      // Capture the handler the hook registers so tests can drive lifecycle
      // transitions. (The shared RN mock's addEventListener does not store it.)
      vi.mocked(AppState.addEventListener).mockImplementation(
        (_event, listener) => {
          appStateHandler = listener;
          return { remove: vi.fn() };
        },
      );
    });

    afterEach(() => {
      // Restore default behavior so the captured-handler impl does not leak into
      // other describe blocks (clearAllMocks resets call history, not impls).
      vi.mocked(AppState.addEventListener).mockImplementation(() => ({
        remove: vi.fn(),
      }));
    });

    async function mountAuthenticated() {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });
      const view = renderHook(() => useAuth());
      await waitFor(() => expect(view.result.current.isLoading).toBe(false));
      expect(mockFetch).toHaveBeenCalledTimes(1); // mount check
      return view;
    }

    it("re-validates auth when the app returns to the foreground (background → active)", async () => {
      await mountAuthenticated();

      await act(async () => {
        appStateHandler?.("background");
        appStateHandler?.("active");
      });

      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    });

    it("re-checks across the iOS background → inactive → active resume sequence", async () => {
      await mountAuthenticated();

      await act(async () => {
        appStateHandler?.("background");
        appStateHandler?.("inactive");
        appStateHandler?.("active");
      });

      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    });

    it("does NOT re-check on the spurious mount-time 'active' (no prior background)", async () => {
      await mountAuthenticated();

      await act(async () => {
        appStateHandler?.("active");
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("does NOT re-check on iOS inactive → active churn (control center, no real background)", async () => {
      await mountAuthenticated();

      await act(async () => {
        appStateHandler?.("inactive");
        appStateHandler?.("active");
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("collapses rapid foreground cycles while a re-check is already in flight", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      let resolveSecond: (value: unknown) => void = () => {};
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(fakeUser),
        }) // mount
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveSecond = resolve;
            }), // first foreground re-check hangs
        );

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(mockFetch).toHaveBeenCalledTimes(1);

      await act(async () => {
        appStateHandler?.("background");
        appStateHandler?.("active"); // fires re-check #1 (hangs)
        appStateHandler?.("background");
        appStateHandler?.("active"); // suppressed — #1 still in flight
      });

      // Only the first foreground re-check fired; the second was collapsed.
      expect(mockFetch).toHaveBeenCalledTimes(2);

      // Resolve the hung fetch so the test leaves no pending work.
      await act(async () => {
        resolveSecond({ ok: true, json: () => Promise.resolve(fakeUser) });
      });
    });

    it("removes the AppState listener on unmount", async () => {
      const remove = vi.fn();
      vi.mocked(AppState.addEventListener).mockImplementation(
        (_e, listener) => {
          appStateHandler = listener;
          return { remove };
        },
      );
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result, unmount } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      unmount();
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });

  describe("login", () => {
    it("stores token, caches user, and sets authenticated state", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(mockApiRequest).toHaveBeenCalledWith("POST", "/api/auth/login", {
        username: "testuser",
        password: "password123",
      });
      expect(mockTokenStorage.set).toHaveBeenCalledWith("new-token");
      expect(result.current.isAuthenticated).toBe(true);
      expect(result.current.user).toEqual(fakeUser);
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBe(
        JSON.stringify(fakeUser),
      );
    });
  });

  describe("two-step verification", () => {
    async function ready() {
      mockTokenStorage.get.mockResolvedValue(null);
      const hook = renderHook(() => useAuth());
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      return hook;
    }
    const jsonOnce = (body: unknown) =>
      mockApiRequest.mockResolvedValueOnce({
        json: () => Promise.resolve(body),
      });

    const user: User = { id: "u1", username: "testuser" };
    beforeEach(() => {
      mockTrustKeyStorage.get.mockResolvedValue(null);
    });

    it("login returns the challenge and does NOT sign in", async () => {
      const { result } = await ready();
      jsonOnce({ status: "mfa_required", challenge: "c-1" });
      let out: unknown;
      await act(async () => {
        out = await result.current.login("testuser", "password123");
      });
      expect(out).toEqual({ status: "mfa_required", challenge: "c-1" });
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
      expect(result.current.isAuthenticated).toBe(false);
    });

    it("register sends no twoStep field (owner ruling 2026-10-12)", async () => {
      const { result } = await ready();
      jsonOnce({ status: "verification_pending" });
      await act(async () => {
        await result.current.register(
          "newuser",
          "ten-chars!",
          "new@example.com",
          true,
        );
      });
      expect(mockApiRequest).toHaveBeenLastCalledWith(
        "POST",
        "/api/auth/register",
        {
          username: "newuser",
          password: "ten-chars!",
          email: "new@example.com",
          ageConfirmed: true,
        },
      );
    });

    it("login sends this phone's trust key when it has one", async () => {
      const { result } = await ready();
      mockTrustKeyStorage.get.mockResolvedValue("trust-1");
      jsonOnce({ user: fakeUser, token: "t" });
      await act(async () => {
        await result.current.login("testuser", "password123");
      });
      expect(mockApiRequest).toHaveBeenCalledWith("POST", "/api/auth/login", {
        username: "testuser",
        password: "password123",
        trustKey: "trust-1",
      });
      expect(result.current.isAuthenticated).toBe(true);
    });

    it("verifySecondFactor posts the proof, keeps a returned trust key, and does not sign in by itself", async () => {
      const { result } = await ready();
      jsonOnce({
        status: "signed_in",
        user,
        token: "t2",
        trustKey: "trust-2",
      });
      let out: { token: string } | undefined;
      await act(async () => {
        out = await result.current.verifySecondFactor(
          "c-1",
          { code: "123456" },
          true,
        );
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/mfa/verify",
        {
          challenge: "c-1",
          secondFactor: { code: "123456" },
          trustDevice: true,
        },
      );
      expect(mockTrustKeyStorage.set).toHaveBeenCalledWith("trust-2");
      expect(out?.token).toBe("t2");
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
      await act(async () => {
        await result.current.finishSignIn(user, "t2");
      });
      expect(mockTokenStorage.set).toHaveBeenCalledWith("t2");
      expect(result.current.isAuthenticated).toBe(true);
    });

    it("connectProvider sends the code inside the password proof", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-c", nonceHash: "hash-c" });
      mockGetProviderToken.mockResolvedValue({ idToken: "id-c" });
      const methods = { password: true, google: null, apple: null };
      jsonOnce({ signInMethods: methods });
      let out: unknown;
      await act(async () => {
        out = await result.current.connectProvider("google", "pw-1", {
          code: "123456",
        });
      });
      expect(mockApiRequest).toHaveBeenLastCalledWith(
        "POST",
        "/api/auth/identities",
        expect.objectContaining({
          proof: { password: "pw-1", secondFactor: { code: "123456" } },
        }),
      );
      expect(out).toEqual({ signInMethods: methods });
    });

    it("changeEmail sends the code", async () => {
      const { result } = await ready();
      jsonOnce({ id: "u1", username: "testuser", email: "new@x.com" });
      let out: { status: string } | undefined;
      await act(async () => {
        out = await result.current.changeEmail("new@x.com", "pw-1", {
          code: "123456",
        });
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/change-email",
        {
          newEmail: "new@x.com",
          password: "pw-1",
          secondFactor: { code: "123456" },
        },
      );
      expect(out?.status).toBe("updated");
    });

    it("deleteAccount sends the code with a password proof only", async () => {
      const { result } = await ready();
      mockApiRequest.mockResolvedValue({ json: () => Promise.resolve({}) });
      await act(async () => {
        await result.current.deleteAccount(
          { password: "pw-1" },
          { code: "123456" },
        );
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "DELETE",
        "/api/auth/account",
        { password: "pw-1", secondFactor: { code: "123456" } },
      );
    });

    it("disableTwoStep keeps the new session", async () => {
      const { result } = await ready();
      jsonOnce({ status: "signed_in", user, token: "t-off" });
      await act(async () => {
        await result.current.disableTwoStep("pw-1", { code: "123456" });
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/mfa/disable",
        { password: "pw-1", secondFactor: { code: "123456" } },
      );
      expect(mockTokenStorage.set).toHaveBeenCalledWith("t-off");
    });

    it("disableTwoStep sends the password and factor", async () => {
      const { result } = await ready();
      jsonOnce({ status: "signed_in", user, token: "t-off" });
      await act(async () => {
        await result.current.disableTwoStep("short-pass-1", { code: "123456" });
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/mfa/disable",
        {
          password: "short-pass-1",
          secondFactor: { code: "123456" },
        },
      );
    });

    it("forgetTrustedPhones asks the server, then forgets this phone's key", async () => {
      const { result } = await ready();
      mockApiRequest.mockResolvedValueOnce({});
      await act(async () => {
        await result.current.forgetTrustedPhones();
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "DELETE",
        "/api/auth/mfa/trusted-devices",
      );
      expect(mockTrustKeyStorage.clear).toHaveBeenCalled();
    });

    it("signing out keeps the trusted-phone key (trust survives sign-out)", async () => {
      const { result } = await ready();
      mockApiRequest.mockResolvedValue({ json: () => Promise.resolve({}) });
      await act(async () => {
        await result.current.logout();
      });
      expect(mockTrustKeyStorage.clear).not.toHaveBeenCalled();
    });

    it("linkWithPassword on a 2FA account returns the challenge without signing in", async () => {
      const { result } = await ready();
      jsonOnce({ status: "mfa_required", challenge: "c-link" });
      let out: unknown;
      await act(async () => {
        out = await result.current.linkWithPassword("t2", "pw-123456");
      });
      expect(out).toEqual({ status: "mfa_required", challenge: "c-link" });
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
    });
  });

  describe("durable-owner reconciliation", () => {
    // The marker key is the discriminating signal: ONLY reconcileDurableOwner
    // writes "@ocrecipes_durable_owner" (after a confirmed wipe). A teardown
    // sweep never sets it, so asserting on it proves reconcile ran + advanced.

    // Some tests below override AsyncStorage.removeItem to inject a wipe failure.
    // clearAllMocks() (top-level beforeEach) clears call history, not the
    // implementation, so restore the factory default here to stop the override
    // leaking into later suites.
    afterEach(() => {
      vi.mocked(AsyncStorage.removeItem).mockImplementation((key: string) => {
        delete mockAsyncStorage[key];
        return Promise.resolve();
      });
    });

    it("advances the durable-owner marker on login (root-cause fix: login used to clear nothing)", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    it("advances the durable-owner marker on a valid-token cold start (checkAuth /me)", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    it("does NOT re-wipe when the durable owner already matches the resolved user (common resume)", async () => {
      mockAsyncStorage["@ocrecipes_durable_owner"] = String(fakeUser.id);
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      // Marker matched → reconcile short-circuits → no durable wipe on resume.
      expect(mockClearOfflineQueue).not.toHaveBeenCalled();
      expect(mockClearHomeActionsState).not.toHaveBeenCalled();
    });

    it("does NOT advance the marker when a wipe step fails (so the next auth resolution retries)", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });
      // The persisted-query-cache removal fails → clearDurableLocalState reports
      // an unconfirmed wipe (false) → reconcile must NOT advance the owner marker.
      vi.mocked(AsyncStorage.removeItem).mockImplementation((key: string) => {
        if (key === "@ocrecipes_query_cache") {
          return Promise.reject(new Error("disk full"));
        }
        delete mockAsyncStorage[key];
        return Promise.resolve();
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      // Marker stays unset (will retry next auth) — but login still succeeds
      // (clearDurableLocalState is non-throwing). The afterEach restores the
      // default removeItem impl so the rejection can't leak into later suites.
      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBeUndefined();
      expect(result.current.isAuthenticated).toBe(true);
    });

    it("clearDurableLocalState calls clearImportBrowserData", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      mockClearImportBrowserData.mockClear();

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(mockClearImportBrowserData).toHaveBeenCalledTimes(1);
      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    // The add menu's "Who's it for?" choice lives in a module variable, which
    // queryClient.clear() does not reach. It holds a family profile id.
    it("clearDurableLocalState forgets the pending Who's-it-for choice", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });
      const slot = { plannedDate: "2026-11-17", mealType: "dinner" };

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      setPendingAudience(slot, { audience: "profile", familyProfileId: 7 });

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(takePendingAudience(slot)).toBeNull();
    });

    // Coach chat audit 2026-11-24: the AI disclaimer's dismissal is one global
    // key, so without this the next account on the phone never sees it.
    it("clearDurableLocalState clears the Coach disclaimer dismissal", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });
      mockAsyncStorage["@ocrecipes/coach_disclaimer_dismissed"] = "true";

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(
        mockAsyncStorage["@ocrecipes/coach_disclaimer_dismissed"],
      ).toBeUndefined();
      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    // Coach voice (V3): the first-call notice says who hears the user's
    // voice. One global flag, so the next account must see it again.
    it("clearDurableLocalState clears the voice call notice flag", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });
      mockAsyncStorage["coachVoiceNoticeSeen"] = "1";

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(mockAsyncStorage["coachVoiceNoticeSeen"]).toBeUndefined();
      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    // A Coach form's answers in progress live in a module map; an identical
    // form for the next account would otherwise be pre-filled with them.
    it("clearDurableLocalState forgets Coach form answers in progress", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      setFormAnswers("form", ["Peanuts"]);

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(getFormAnswers("form")).toBeUndefined();
    });

    // Card taps waiting for the next Coach message live in a module list; they
    // point at the previous account's messages.
    it("clearDurableLocalState forgets Coach card taps not yet sent", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      recordCardTap({ messageId: 7, blockIndex: 0, control: "view" });

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(takeCardTaps(() => true)).toEqual([]);
    });

    // After an Android process kill the camera mark would offer the next
    // account the previous user's pending Coach photo.
    it("clearDurableLocalState clears the Coach camera mark", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });
      mockAsyncStorage["@ocrecipes/coach_camera_open"] = String(Date.now());

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(mockAsyncStorage["@ocrecipes/coach_camera_open"]).toBeUndefined();
      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    // Privacy audit 2026-11-10, L4.
    it("clearDurableLocalState clears the image cache and pasted-picture temp files", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      mockClearDeviceImageLeftovers.mockClear();

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      // Best-effort: it reports nothing, so the marker still advances.
      expect(mockClearDeviceImageLeftovers).toHaveBeenCalledTimes(1);
      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    it("returns false when clearImportBrowserData returns false (marker not advanced, other steps still run)", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });
      mockClearImportBrowserData.mockResolvedValue(false);
      try {
        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        mockQueryClient.clear.mockClear();

        await act(async () => {
          await result.current.login("testuser", "password123");
        });

        // An unconfirmed site-data wipe → false → the marker stays unset (the
        // next auth resolution retries); the later steps still ran and login
        // still succeeds.
        expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBeUndefined();
        expect(mockQueryClient.clear).toHaveBeenCalled();
        expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
          "@ocrecipes_query_cache",
        );
        expect(result.current.isAuthenticated).toBe(true);
      } finally {
        mockClearImportBrowserData.mockResolvedValue(true);
      }
    });

    it("reconciles on the cached-user OFFLINE resume path — wipes + advances when the marker mismatches", async () => {
      // Network error → /me unavailable → fall back to the cached user. A stale
      // marker (prior failed wipe) means the restored query cache isn't this
      // user's; reconcile must wipe and adopt the cached user.
      mockAsyncStorage["@ocrecipes_durable_owner"] = "stale-other-user";
      mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockRejectedValue(new Error("Network error"));

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      expect(result.current.user).toEqual(fakeUser);
      // Mismatch → durable wipe ran AND the marker advanced to the cached user.
      expect(mockClearOfflineQueue).toHaveBeenCalled();
      expect(mockQueryClient.clear).toHaveBeenCalled();
      expect(mockAsyncStorage["@ocrecipes_durable_owner"]).toBe(
        String(fakeUser.id),
      );
    });

    it("does NOT wipe on the cached-user OFFLINE resume path when the marker already matches (preserves offline cache)", async () => {
      // The common offline resume: same user, marker matches → reconcile is a
      // no-op, so the offline query cache the user depends on is NOT cleared.
      mockAsyncStorage["@ocrecipes_durable_owner"] = String(fakeUser.id);
      mockAsyncStorage["@ocrecipes_auth"] = JSON.stringify(fakeUser);
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockRejectedValue(new Error("Network error"));

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      expect(result.current.user).toEqual(fakeUser);
      expect(mockClearOfflineQueue).not.toHaveBeenCalled();
      expect(mockQueryClient.clear).not.toHaveBeenCalled();
    });
  });

  describe("register", () => {
    it("stores token, caches user, and sets authenticated state", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "reg-token" }),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.register(
          "newuser",
          "password456",
          "new@example.com",
          true,
        );
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/register",
        {
          username: "newuser",
          password: "password456",
          email: "new@example.com",
          ageConfirmed: true,
        },
      );
      expect(mockTokenStorage.set).toHaveBeenCalledWith("reg-token");
      expect(result.current.isAuthenticated).toBe(true);
      expect(result.current.user).toEqual(fakeUser);
    });

    it("does NOT authenticate when the server returns verification_pending (no token)", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ status: "verification_pending" }),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      let res: { status: string } | undefined;
      await act(async () => {
        res = await result.current.register(
          "newuser",
          "password456",
          "new@example.com",
          true,
        );
      });

      expect(res).toEqual({ status: "verification_pending" });
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
      expect(result.current.isAuthenticated).toBe(false);
    });
  });

  describe("logout", () => {
    // One test below overrides AsyncStorage.removeItem to inject a failure.
    // clearAllMocks() clears call history, not the implementation, so restore
    // the factory default here.
    afterEach(() => {
      vi.mocked(AsyncStorage.removeItem).mockImplementation((key: string) => {
        delete mockAsyncStorage[key];
        return Promise.resolve();
      });
    });

    it("clears token, AsyncStorage, and resets state", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });

      mockApiRequest.mockResolvedValue({});

      await act(async () => {
        await result.current.logout();
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/logout",
        {},
      );
      expect(mockTokenStorage.clear).toHaveBeenCalled();
      // Unregisters this device's push token while the session token is still
      // valid (auth audit H2) — otherwise the previous user's reminders keep
      // reaching a signed-out phone. It must run BEFORE the logout POST, which
      // revokes the token the DELETE needs.
      const unregister = vi.mocked(unregisterPushToken);
      expect(unregister).toHaveBeenCalledTimes(1);
      const logoutCall = mockApiRequest.mock.calls.findIndex(
        (c) => c[1] === "/api/auth/logout",
      );
      expect(unregister.mock.invocationCallOrder[0]).toBeLessThan(
        mockApiRequest.mock.invocationCallOrder[logoutCall],
      );
      // Clears the TanStack Query cache so a subsequent sign-in can't read the
      // previous session's stale data (cross-session privacy).
      expect(mockQueryClient.clear).toHaveBeenCalled();
      // Clears the durable offline mutation queue too, so the previous session's
      // queued writes can't replay under the next user (the queue key is global
      // and the drain attaches the current bearer token).
      expect(mockClearOfflineQueue).toHaveBeenCalled();
      // ...and the per-user home-action history (recent actions + usage counts) —
      // global non-namespaced keys that would otherwise seed the next user's Home
      // UI on a shared device (cross-user behavioral bleed). Asserted on the logout
      // path only: clearHomeActionsState runs solely via the shared
      // clearDurableLocalState chokepoint, so one path proves wiring for all five.
      expect(mockClearHomeActionsState).toHaveBeenCalled();
      // ...and which teaching tips were seen / features used (same chokepoint).
      expect(mockClearFeatureTipsState).toHaveBeenCalled();
      expect(mockClearBriefSeen).toHaveBeenCalled();
      // ...and the recipe being cooked in the chat, with its timers.
      expect(mockClearChatCook).toHaveBeenCalled();
      expect(mockClearAiNotices).toHaveBeenCalled();
      expect(mockClearCookRingAnswer).toHaveBeenCalled();
      expect(mockClearChatSearches).toHaveBeenCalled();
      // ...and the OS-scheduled coach reminders (journal text) plus their global
      // id map (auth audit M2) — same chokepoint, so one path proves all five.
      expect(mockClearScheduledCoachReminders).toHaveBeenCalled();
      // ...and the import browser's saved site data (recipe-site sign-ins) —
      // same chokepoint.
      expect(mockClearImportBrowserData).toHaveBeenCalled();
      // ...and the persisted query cache (regression guard: this exact call was
      // previously unasserted, the gap that let the checkAuth 4th-path leak ship).
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        "@ocrecipes_query_cache",
      );
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
    });

    it("still clears local state even if server logout fails", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });

      const serverError = new Error("Server error");
      mockApiRequest.mockRejectedValue(serverError);

      await act(async () => {
        await result.current.logout();
      });

      expect(mockTokenStorage.clear).toHaveBeenCalled();
      expect(result.current.isAuthenticated).toBe(false);
      // The token was NOT revoked server-side: that must be visible (R25).
      expect(mockLoggerError).toHaveBeenCalledWith(
        expect.stringContaining("logout"),
        serverError,
      );
    });

    it("does not log when the server logout succeeds", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });
      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
      mockApiRequest.mockResolvedValue({});

      await act(async () => {
        await result.current.logout();
      });

      expect(mockLoggerError).not.toHaveBeenCalled();
    });

    it("still clears auth state if queryClient.clear() throws during logout", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      mockApiRequest.mockResolvedValue({});
      mockQueryClient.clear.mockImplementationOnce(() => {
        throw new Error("clear boom");
      });

      await act(async () => {
        await result.current.logout();
      });

      // The guarded clear must not skip the logout setState.
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
      expect(mockTokenStorage.clear).toHaveBeenCalled();
    });

    it("still sweeps local state and signs out if removing the auth blob rejects", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      // The valid-token mount already ran the durable sweep (owner reconcile),
      // so clear call history here or the sweep assertions below would pass
      // from the mount alone.
      mockClearOfflineQueue.mockClear();
      mockClearHomeActionsState.mockClear();
      mockQueryClient.clear.mockClear();
      vi.mocked(AsyncStorage.removeItem).mockClear();

      mockApiRequest.mockResolvedValue({});
      // Reject for the auth blob only, so the sweep's own removals still succeed.
      vi.mocked(AsyncStorage.removeItem).mockImplementation((key: string) => {
        if (key === AUTH_STORAGE_KEY) {
          return Promise.reject(new Error("disk full"));
        }
        delete mockAsyncStorage[key];
        return Promise.resolve();
      });

      await act(async () => {
        await result.current.logout();
      });

      // Positive control: the injected failure actually fired.
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        AUTH_STORAGE_KEY,
      );
      expect(mockClearOfflineQueue).toHaveBeenCalled();
      expect(mockQueryClient.clear).toHaveBeenCalled();
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        "@ocrecipes_query_cache",
      );
      // Order: the auth blob goes before the sweep's own removals.
      const removeCalls = vi.mocked(AsyncStorage.removeItem).mock.calls;
      expect(removeCalls[0][0]).toBe(AUTH_STORAGE_KEY);
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
    });
  });

  describe("deleteAccount", () => {
    it("clears the query cache so the next user can't read the deleted account's data", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      mockApiRequest.mockResolvedValue({});

      await act(async () => {
        await result.current.deleteAccount({ password: "correct-password" });
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "DELETE",
        "/api/auth/account",
        {
          password: "correct-password",
        },
      );
      // Permanent deletion → the previous user's cached data must not survive
      // for whoever signs in next on this device — neither the query cache nor
      // the offline write queue (a queued write would resurrect "erased" data
      // under the new user).
      expect(mockQueryClient.clear).toHaveBeenCalled();
      expect(mockClearOfflineQueue).toHaveBeenCalled();
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        "@ocrecipes_query_cache",
      );
      expect(mockTokenStorage.clear).toHaveBeenCalled();
      expect(result.current.isAuthenticated).toBe(false);
    });
  });

  describe("expireSession", () => {
    it("clears local auth state WITHOUT calling the server logout endpoint", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      mockApiRequest.mockClear();

      await act(async () => {
        await result.current.expireSession();
      });

      // Local teardown happened...
      expect(mockTokenStorage.clear).toHaveBeenCalled();
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBeUndefined();
      expect(mockQueryClient.clear).toHaveBeenCalled();
      expect(vi.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
        "@ocrecipes_query_cache",
      );
      // ...including the offline write queue, so an expired session's queued
      // mutations can't replay under whoever signs in next.
      expect(mockClearOfflineQueue).toHaveBeenCalled();
      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
      // ...but NO server round-trip. The token is already dead — POSTing logout
      // with it would 401 and re-trigger the interceptor (an expiry loop).
      expect(mockApiRequest).not.toHaveBeenCalled();
    });

    it("still clears auth state (and never throws) if queryClient.clear() throws", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

      mockQueryClient.clear.mockImplementationOnce(() => {
        throw new Error("clear boom");
      });

      // Runs from the SessionExpiryBridge event handler → must never throw, and
      // the logout setState must still run even if cache-clear blows up.
      await act(async () => {
        await expect(result.current.expireSession()).resolves.toBeUndefined();
      });

      expect(result.current.isAuthenticated).toBe(false);
      expect(result.current.user).toBeNull();
      expect(mockTokenStorage.clear).toHaveBeenCalled();
    });
  });

  describe("updateUser", () => {
    it("calls API and updates state with response", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });

      const updatedUser = { ...fakeUser, username: "updatedname" };
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve(updatedUser),
      });

      await act(async () => {
        await result.current.updateUser({ username: "updatedname" });
      });

      expect(mockApiRequest).toHaveBeenCalledWith("PUT", "/api/auth/profile", {
        username: "updatedname",
      });
      expect(result.current.user).toEqual(updatedUser);
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBe(
        JSON.stringify(updatedUser),
      );
    });

    it("does nothing when not authenticated", async () => {
      mockTokenStorage.get.mockResolvedValue(null);

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.updateUser({ username: "nope" });
      });

      expect(mockApiRequest).not.toHaveBeenCalled();
    });
  });

  describe("changeEmail", () => {
    it("gate OFF: updates state + cache from the returned user", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });

      const updatedUser = {
        ...fakeUser,
        email: "new@example.com",
        emailVerified: false,
      };
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve(updatedUser),
      });

      let outcome;
      await act(async () => {
        outcome = await result.current.changeEmail("new@example.com", "pw");
      });

      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/change-email",
        { newEmail: "new@example.com", password: "pw" },
      );
      expect(outcome).toEqual({ status: "updated", user: updatedUser });
      expect(result.current.user).toEqual(updatedUser);
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBe(
        JSON.stringify(updatedUser),
      );
    });

    it("gate ON: returns verification_pending and refreshes the user from /me", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      const refreshedUser = {
        ...fakeUser,
        email: "new@example.com",
        emailVerified: false,
      };
      // Mount checkAuth → old user; post-change refresh → new unverified address.
      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(fakeUser),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(refreshedUser),
        });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });

      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ status: "verification_pending" }),
      });

      let outcome;
      await act(async () => {
        outcome = await result.current.changeEmail("new@example.com", "pw");
      });

      expect(outcome).toEqual({ status: "verification_pending" });
      expect(result.current.user).toEqual(refreshedUser);
    });

    it("never persists a response that only looks like a user (id but no username)", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });
      const cachedBefore = mockAsyncStorage["@ocrecipes_auth"];

      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ id: 7 }),
      });

      let outcome;
      await act(async () => {
        outcome = await result.current.changeEmail("new@example.com", "pw");
      });

      // Not a user → the server's truth is re-read from /me instead.
      expect(outcome).toEqual({ status: "verification_pending" });
      expect(result.current.user).toEqual(fakeUser);
      expect(mockAsyncStorage["@ocrecipes_auth"]).toBe(cachedBefore);
    });

    it("propagates a wrong-password error to the caller without changing state", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());
      await waitFor(() => {
        expect(result.current.isAuthenticated).toBe(true);
      });

      mockApiRequest.mockRejectedValue(new Error("401: Invalid credentials"));

      await expect(
        act(async () => {
          await result.current.changeEmail("new@example.com", "wrong");
        }),
      ).rejects.toThrow("Invalid credentials");
      expect(result.current.user).toEqual(fakeUser);
    });
  });

  describe("login error handling", () => {
    it("propagates API errors to the caller", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockRejectedValue(new Error("Invalid credentials"));

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await expect(
        act(async () => {
          await result.current.login("bad", "creds");
        }),
      ).rejects.toThrow("Invalid credentials");

      expect(result.current.isAuthenticated).toBe(false);
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
    });
  });

  describe("register error handling", () => {
    it("propagates API errors to the caller", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockApiRequest.mockRejectedValue(new Error("Username already exists"));

      const { result } = renderHook(() => useAuth());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await expect(
        act(async () => {
          await result.current.register(
            "taken",
            "password",
            "taken@example.com",
            true,
          );
        }),
      ).rejects.toThrow("Username already exists");

      expect(result.current.isAuthenticated).toBe(false);
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
    });
  });

  describe("Sign in with Apple", () => {
    function jsonOnce(body: unknown) {
      mockApiRequest.mockResolvedValueOnce({
        json: () => Promise.resolve(body),
      });
    }
    async function ready() {
      mockTokenStorage.get.mockResolvedValue(null);
      const hook = renderHook(() => useAuth());
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      return hook;
    }

    it("signInWithProvider: fetches a sign_in nonce, hands Apple the HASH, posts the raw nonce, establishes the session", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-n", nonceHash: "hash-n" });
      mockGetProviderToken.mockResolvedValue({
        idToken: "id-tok",
        authorizationCode: "code-1",
      });
      jsonOnce({ status: "signed_in", user: fakeUser, token: "sess-1" });

      let out: unknown;
      await act(async () => {
        out = await result.current.signInWithProvider("apple");
      });

      expect(mockApiRequest).toHaveBeenNthCalledWith(
        1,
        "POST",
        "/api/auth/social/nonce",
        { purpose: "sign_in" },
      );
      expect(mockGetProviderToken).toHaveBeenCalledWith("apple", "hash-n");
      expect(mockApiRequest).toHaveBeenNthCalledWith(
        2,
        "POST",
        "/api/auth/social",
        {
          provider: "apple",
          nonce: "raw-n",
          idToken: "id-tok",
          authorizationCode: "code-1",
        },
      );
      expect(out).toMatchObject({ status: "signed_in" });
      expect(mockTokenStorage.set).toHaveBeenCalledWith("sess-1");
      expect(result.current.isAuthenticated).toBe(true);
    });

    it("signInWithProvider: a cancelled sheet returns null and posts nothing", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-n", nonceHash: "hash-n" });
      mockGetProviderToken.mockResolvedValue(null);
      let out: unknown = "unset";
      await act(async () => {
        out = await result.current.signInWithProvider("apple");
      });
      expect(out).toBeNull();
      expect(mockApiRequest).toHaveBeenCalledTimes(1);
      expect(result.current.isAuthenticated).toBe(false);
    });

    it("signInWithProvider: choose_username does NOT authenticate", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-n", nonceHash: "hash-n" });
      mockGetProviderToken.mockResolvedValue({ idToken: "id-tok" });
      jsonOnce({
        status: "choose_username",
        ticket: "t1",
        suggestedUsername: "ann",
      });
      let out: unknown;
      await act(async () => {
        out = await result.current.signInWithProvider("apple");
      });
      expect(out).toEqual({
        status: "choose_username",
        ticket: "t1",
        suggestedUsername: "ann",
      });
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
      expect(result.current.isAuthenticated).toBe(false);
    });

    it("completeSocialSignUp forwards the person's age attestation and signs in", async () => {
      const { result } = await ready();
      jsonOnce({ status: "signed_in", user: fakeUser, token: "sess-2" });
      await act(async () => {
        await result.current.completeSocialSignUp("t1", "ann", true);
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/social/complete-sign-up",
        { ticket: "t1", username: "ann", ageConfirmed: true },
      );
      expect(result.current.isAuthenticated).toBe(true);
    });

    it("linkWithPassword posts the ticket and password and signs in", async () => {
      const { result } = await ready();
      jsonOnce({ status: "signed_in", user: fakeUser, token: "sess-3" });
      await act(async () => {
        await result.current.linkWithPassword("t2", "pw-123456");
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/social/link",
        {
          ticket: "t2",
          password: "pw-123456",
        },
      );
      expect(mockTokenStorage.set).toHaveBeenCalledWith("sess-3");
    });

    it("linkWithProvider uses a link nonce and posts provider proof", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-l", nonceHash: "hash-l" });
      mockGetProviderToken.mockResolvedValue({ idToken: "id-2" });
      jsonOnce({ status: "signed_in", user: fakeUser, token: "sess-4" });
      await act(async () => {
        await result.current.linkWithProvider("t3", "apple");
      });
      expect(mockApiRequest).toHaveBeenNthCalledWith(
        1,
        "POST",
        "/api/auth/social/nonce",
        { purpose: "link" },
      );
      expect(mockApiRequest).toHaveBeenNthCalledWith(
        2,
        "POST",
        "/api/auth/social/link",
        {
          ticket: "t3",
          provider: "apple",
          nonce: "raw-l",
          idToken: "id-2",
        },
      );
      expect(mockTokenStorage.set).toHaveBeenCalledWith("sess-4");
    });

    it("connectProvider: bound link nonce, Apple code included, password as proof", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-c", nonceHash: "hash-c" });
      mockGetProviderToken.mockResolvedValue({
        idToken: "id-c",
        authorizationCode: "code-c",
        fullName: { givenName: "A", familyName: "B" },
      });
      const methods = {
        password: true,
        google: null,
        apple: { email: null, isPrivateRelay: true },
      };
      jsonOnce({ signInMethods: methods });
      let out: unknown;
      await act(async () => {
        out = await result.current.connectProvider("apple", "pw-1");
      });
      expect(mockGetProviderToken).toHaveBeenCalledWith("apple", "hash-c");
      expect(mockApiRequest).toHaveBeenNthCalledWith(
        1,
        "POST",
        "/api/auth/social/nonce",
        { purpose: "link" },
      );
      expect(mockApiRequest).toHaveBeenNthCalledWith(
        2,
        "POST",
        "/api/auth/identities",
        {
          provider: "apple",
          nonce: "raw-c",
          idToken: "id-c",
          authorizationCode: "code-c",
          proof: { password: "pw-1" },
        },
      );
      expect(out).toEqual({ signInMethods: methods });
    });

    it("connectProvider: a cancelled sheet posts nothing and returns null", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-c", nonceHash: "hash-c" });
      mockGetProviderToken.mockResolvedValue(null);
      let out: unknown = "unset";
      await act(async () => {
        out = await result.current.connectProvider("apple", "pw-1");
      });
      expect(out).toBeNull();
      expect(mockApiRequest).toHaveBeenCalledTimes(1);
    });

    it("disconnectProvider: deletes that identity and returns the new methods", async () => {
      const { result } = await ready();
      const methods = { password: true, google: null, apple: null };
      jsonOnce({ signInMethods: methods });
      let out: unknown;
      await act(async () => {
        out = await result.current.disconnectProvider("apple");
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "DELETE",
        "/api/auth/identities/apple",
      );
      expect(out).toEqual(methods);
    });

    it("deleteAccount({ provider }): reauth nonce, fresh Apple token, then deletes", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-r", nonceHash: "hash-r" });
      mockGetProviderToken.mockResolvedValue({ idToken: "id-r" });
      mockApiRequest.mockResolvedValueOnce({});
      let out: unknown;
      await act(async () => {
        out = await result.current.deleteAccount({ provider: "apple" });
      });
      expect(mockApiRequest).toHaveBeenNthCalledWith(
        1,
        "POST",
        "/api/auth/social/nonce",
        { purpose: "reauth" },
      );
      expect(mockGetProviderToken).toHaveBeenCalledWith("apple", "hash-r");
      expect(mockApiRequest).toHaveBeenNthCalledWith(
        2,
        "DELETE",
        "/api/auth/account",
        { provider: "apple", nonce: "raw-r", idToken: "id-r" },
      );
      expect(out).toBe(true);
      expect(mockTokenStorage.clear).toHaveBeenCalled();
    });

    it("deleteAccount({ provider }): a cancelled sheet deletes nothing and returns false", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "raw-r", nonceHash: "hash-r" });
      mockGetProviderToken.mockResolvedValue(null);
      let out: unknown;
      await act(async () => {
        out = await result.current.deleteAccount({ provider: "apple" });
      });
      expect(out).toBe(false);
      expect(mockApiRequest).toHaveBeenCalledTimes(1);
      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
    });
  });

  describe("change password (signed in)", () => {
    async function ready() {
      mockTokenStorage.get.mockResolvedValue(null);
      const hook = renderHook(() => useAuth());
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      return hook;
    }
    const jsonOnce = (body: unknown) =>
      mockApiRequest.mockResolvedValueOnce({
        json: () => Promise.resolve(body),
      });
    const user: User = { id: "u1", username: "testuser" };
    const NEW = "a-long-new-passphrase-1";

    it("current password: posts the proof with its second factor, stores the new session", async () => {
      const { result } = await ready();
      jsonOnce({ status: "signed_in", user, token: "t-new" });
      let out: { done: boolean } | undefined;
      await act(async () => {
        out = await result.current.changePassword({ password: "old" }, NEW, {
          code: "123456",
        });
      });
      expect(mockApiRequest).toHaveBeenLastCalledWith(
        "POST",
        "/api/auth/change-password",
        {
          proof: { password: "old", secondFactor: { code: "123456" } },
          newPassword: NEW,
        },
      );
      expect(mockTokenStorage.set).toHaveBeenCalledWith("t-new");
      expect(out).toEqual({ done: true });
    });

    it("emailed code: posts { emailCode } with no second factor", async () => {
      const { result } = await ready();
      jsonOnce({ status: "signed_in", user, token: "t-new" });
      await act(async () => {
        await result.current.changePassword({ emailCode: "654321" }, NEW);
      });
      expect(mockApiRequest).toHaveBeenLastCalledWith(
        "POST",
        "/api/auth/change-password",
        { proof: { emailCode: "654321" }, newPassword: NEW },
      );
    });

    it("Google: a reauth nonce, the provider token, no second factor", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "n1", nonceHash: "h1" });
      mockGetProviderToken.mockResolvedValueOnce({ idToken: "id-1" });
      jsonOnce({ status: "signed_in", user, token: "t-new" });
      await act(async () => {
        await result.current.changePassword({ provider: "google" }, NEW);
      });
      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/social/nonce",
        { purpose: "reauth" },
      );
      expect(mockGetProviderToken).toHaveBeenCalledWith("google", "h1");
      expect(mockApiRequest).toHaveBeenLastCalledWith(
        "POST",
        "/api/auth/change-password",
        {
          proof: { provider: "google", nonce: "n1", idToken: "id-1" },
          newPassword: NEW,
        },
      );
    });

    it("Google sheet cancelled → { done: false } and no change request", async () => {
      const { result } = await ready();
      jsonOnce({ nonce: "n1", nonceHash: "h1" });
      mockGetProviderToken.mockResolvedValueOnce(null);
      let out: { done: boolean } | undefined;
      await act(async () => {
        out = await result.current.changePassword({ provider: "google" }, NEW);
      });
      expect(out).toEqual({ done: false });
      expect(mockApiRequest).not.toHaveBeenCalledWith(
        "POST",
        "/api/auth/change-password",
        expect.anything(),
      );
    });

    // Review Focus 5 (auth audit L7 rule).
    it("someone else signed in while it was in flight → the late reply does NOT sign in", async () => {
      const { result } = await ready();
      mockApiRequest.mockImplementationOnce(async () => {
        mockTokenStorage.get.mockResolvedValue("t-other");
        return {
          json: () =>
            Promise.resolve({ status: "signed_in", user, token: "t-new" }),
        };
      });
      await act(async () => {
        await result.current.changePassword({ password: "old" }, NEW);
      });
      expect(mockTokenStorage.set).not.toHaveBeenCalledWith("t-new");
    });

    it("TOKEN_REVOKED rejects", async () => {
      const { result } = await ready();
      mockApiRequest.mockRejectedValueOnce(
        new ApiError(
          `401: ${JSON.stringify({ error: "x", code: "TOKEN_REVOKED" })}`,
          "TOKEN_REVOKED",
          401,
        ),
      );
      await expect(
        act(() => result.current.changePassword({ password: "old" }, NEW)),
      ).rejects.toThrow(/^401:/);
    });

    it("requestPasswordChangeCode posts to the code route", async () => {
      const { result } = await ready();
      jsonOnce({ status: "code_sent" });
      await act(async () => {
        await result.current.requestPasswordChangeCode();
      });
      expect(mockApiRequest).toHaveBeenLastCalledWith(
        "POST",
        "/api/auth/change-password/code",
        {},
      );
    });
  });

  // A failed server logout leaves the token valid until it expires. The old
  // token is kept (pendingRevokeStorage) and revoked later. The server logout
  // bumps tokenVersion — it revokes EVERY token of that user — so a retry must
  // never run while that same user is signed in again, or it would end their
  // new session.
  describe("pending server revoke after a failed logout", () => {
    const revokeCalls = () =>
      mockFetch.mock.calls.filter((c) =>
        String(c[0]).endsWith("/api/auth/logout"),
      );

    it("records the old token and user when the server logout fails", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });
      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
      mockApiRequest.mockRejectedValue(new Error("Network request failed"));

      await act(async () => {
        await result.current.logout();
      });

      expect(mockPendingRevokeStorage.set).toHaveBeenCalledWith({
        token: "valid-token",
        userId: "1",
      });
      expect(result.current.isAuthenticated).toBe(false);
    });

    it("records nothing when the server logout succeeds", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token");
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(fakeUser),
      });
      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
      mockApiRequest.mockResolvedValue({});

      await act(async () => {
        await result.current.logout();
      });

      expect(mockPendingRevokeStorage.set).not.toHaveBeenCalled();
    });

    it("retries at app start with the OLD token, and forgets it once revoked", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockPendingRevokeStorage.get.mockResolvedValue({
        token: "old-token",
        userId: "9",
      });
      mockFetch.mockResolvedValue({ ok: true, status: 200 });

      renderHook(() => useAuth());

      await waitFor(() =>
        expect(mockPendingRevokeStorage.clear).toHaveBeenCalled(),
      );
      const calls = revokeCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toMatchObject({
        method: "POST",
        headers: { Authorization: "Bearer old-token" },
      });
      // Never through apiRequest: its 401 handling would act on the CURRENT session.
      expect(mockApiRequest).not.toHaveBeenCalled();
    });

    it.each([
      ["a 5xx", () => mockFetch.mockResolvedValue({ ok: false, status: 503 })],
      [
        "no network",
        () =>
          mockFetch.mockRejectedValue(new TypeError("Network request failed")),
      ],
    ])(
      "keeps the record when the retry fails (%s)",
      async (_label, arrange) => {
        mockTokenStorage.get.mockResolvedValue(null);
        mockPendingRevokeStorage.get.mockResolvedValue({
          token: "old-token",
          userId: "9",
        });
        arrange();

        renderHook(() => useAuth());
        await waitFor(() => expect(revokeCalls()).toHaveLength(1));
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });

        expect(mockPendingRevokeStorage.clear).not.toHaveBeenCalled();
        expect(mockNotifySessionExpired).not.toHaveBeenCalled();
      },
    );

    it("forgets the record when the old token is already dead (401)", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockPendingRevokeStorage.get.mockResolvedValue({
        token: "old-token",
        userId: "9",
      });
      mockFetch.mockResolvedValue({ ok: false, status: 401 });

      renderHook(() => useAuth());

      await waitFor(() =>
        expect(mockPendingRevokeStorage.clear).toHaveBeenCalled(),
      );
      // A dead OLD token must not expire whoever is signed in now.
      expect(mockNotifySessionExpired).not.toHaveBeenCalled();
    });

    it("still revokes another user's old token while a different user is signed in, without touching the new session", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token"); // user 1
      mockPendingRevokeStorage.get.mockResolvedValue({
        token: "old-token",
        userId: "9",
      });
      mockFetch.mockImplementation((url: string) =>
        Promise.resolve(
          String(url).endsWith("/api/auth/me")
            ? { ok: true, status: 200, json: () => Promise.resolve(fakeUser) }
            : { ok: true, status: 200 },
        ),
      );

      const { result } = renderHook(() => useAuth());

      await waitFor(() =>
        expect(mockPendingRevokeStorage.clear).toHaveBeenCalled(),
      );
      const calls = revokeCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toMatchObject({
        headers: { Authorization: "Bearer old-token" },
      });
      expect(result.current.isAuthenticated).toBe(true);
      expect(mockTokenStorage.clear).not.toHaveBeenCalled();
    });

    it("drops the record, without revoking, when the SAME user is signed in again", async () => {
      mockTokenStorage.get.mockResolvedValue("valid-token"); // user 1
      mockPendingRevokeStorage.get.mockResolvedValue({
        token: "old-token",
        userId: "1",
      });
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve(fakeUser),
      });

      const { result } = renderHook(() => useAuth());

      await waitFor(() =>
        expect(mockPendingRevokeStorage.clear).toHaveBeenCalled(),
      );
      expect(revokeCalls()).toHaveLength(0);
      expect(result.current.isAuthenticated).toBe(true);
    });

    it("signing the same user back in drops their record before it can be retried", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      // Offline at launch: the startup retry fails and the record stays.
      mockPendingRevokeStorage.get.mockResolvedValue({
        token: "old-token",
        userId: "1",
      });
      mockFetch.mockResolvedValue({ ok: false, status: 503 });
      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(revokeCalls()).toHaveLength(1));
      mockPendingRevokeStorage.clear.mockClear();
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });

      await act(async () => {
        await result.current.login("testuser", "password123");
      });

      expect(mockPendingRevokeStorage.clear).toHaveBeenCalled();
      const clearOrder =
        mockPendingRevokeStorage.clear.mock.invocationCallOrder[0];
      const setOrder = mockTokenStorage.set.mock.invocationCallOrder[0];
      expect(clearOrder).toBeLessThan(setOrder);
      expect(result.current.isAuthenticated).toBe(true);
    });

    // The server issues the new token BEFORE establishSession drops the record,
    // so a revoke still on the wire when the same user signs in would land
    // after the login and end the new session. The two must never overlap.
    it("a sign-in waits for a revoke already on the wire, so the server sees the revoke first", async () => {
      mockTokenStorage.get.mockResolvedValue(null);
      mockPendingRevokeStorage.get.mockResolvedValue({
        token: "old-token",
        userId: "1",
      });
      let finishRevoke: (value: unknown) => void = () => {};
      mockFetch.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishRevoke = resolve;
          }),
      );
      mockApiRequest.mockResolvedValue({
        json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
      });
      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(revokeCalls()).toHaveLength(1));

      let loginDone: Promise<unknown> = Promise.resolve();
      try {
        act(() => {
          loginDone = result.current.login("testuser", "password123");
        });
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
        expect(mockApiRequest).not.toHaveBeenCalled();
      } finally {
        finishRevoke({ ok: true, status: 200 });
        await act(async () => {
          await loginDone;
        });
      }

      expect(mockApiRequest).toHaveBeenCalledWith(
        "POST",
        "/api/auth/login",
        expect.anything(),
      );
      expect(result.current.isAuthenticated).toBe(true);
    });

    it("a two-step sign-in drops the same user's record as soon as the code passes", async () => {
      // finishSignIn runs after verifySecondFactor returns, outside the
      // sign-in exclusion: the record must already be gone by then.
      mockTokenStorage.get.mockResolvedValue(null);
      mockPendingRevokeStorage.get.mockResolvedValue({
        token: "old-token",
        userId: "1",
      });
      mockFetch.mockResolvedValue({ ok: false, status: 503 });
      const { result } = renderHook(() => useAuth());
      await waitFor(() => expect(revokeCalls()).toHaveLength(1));
      mockPendingRevokeStorage.clear.mockClear();
      mockApiRequest.mockResolvedValue({
        json: () =>
          Promise.resolve({ status: "signed_in", user: fakeUser, token: "t2" }),
      });

      await act(async () => {
        await result.current.verifySecondFactor(
          "c-1",
          { code: "123456" },
          false,
        );
      });

      expect(mockPendingRevokeStorage.clear).toHaveBeenCalled();
      expect(mockTokenStorage.set).not.toHaveBeenCalled();
    });

    it("never starts a retry while a sign-in is in flight", async () => {
      let appStateHandler: ((state: AppStateStatus) => void) | undefined;
      vi.mocked(AppState.addEventListener).mockImplementation(
        (_event, listener) => {
          appStateHandler = listener;
          return { remove: vi.fn() };
        },
      );
      let finishLogin: (value: unknown) => void = () => {};
      let loginDone: Promise<unknown> = Promise.resolve();
      try {
        mockTokenStorage.get.mockResolvedValue(null);
        mockPendingRevokeStorage.get.mockResolvedValue({
          token: "old-token",
          userId: "1",
        });
        // Offline at launch: the startup retry fails and the record stays.
        mockFetch.mockResolvedValue({ ok: false, status: 503 });
        const { result } = renderHook(() => useAuth());
        await waitFor(() => expect(revokeCalls()).toHaveLength(1));
        mockApiRequest.mockImplementation(
          () =>
            new Promise((resolve) => {
              finishLogin = resolve;
            }),
        );

        act(() => {
          loginDone = result.current.login("testuser", "password123");
        });
        await waitFor(() => expect(mockApiRequest).toHaveBeenCalled());
        // Back from the background mid-login: the foreground retry must wait.
        await act(async () => {
          appStateHandler?.("background");
          appStateHandler?.("active");
          await new Promise((r) => setTimeout(r, 0));
        });

        expect(revokeCalls()).toHaveLength(1);
      } finally {
        finishLogin({
          json: () => Promise.resolve({ user: fakeUser, token: "new-token" }),
        });
        await act(async () => {
          await loginDone;
        });
        vi.mocked(AppState.addEventListener).mockImplementation(() => ({
          remove: vi.fn(),
        }));
      }
      // Signed in as the same user now: the record is dropped, never sent.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(revokeCalls()).toHaveLength(1);
    });

    it("retries again when the app comes back from the background", async () => {
      let appStateHandler: ((state: AppStateStatus) => void) | undefined;
      vi.mocked(AppState.addEventListener).mockImplementation(
        (_event, listener) => {
          appStateHandler = listener;
          return { remove: vi.fn() };
        },
      );
      try {
        mockTokenStorage.get.mockResolvedValue(null);
        mockPendingRevokeStorage.get.mockResolvedValue({
          token: "old-token",
          userId: "9",
        });
        mockFetch.mockResolvedValue({ ok: false, status: 503 });
        renderHook(() => useAuth());
        await waitFor(() => expect(revokeCalls()).toHaveLength(1));

        mockFetch.mockResolvedValue({ ok: true, status: 200 });
        await act(async () => {
          appStateHandler?.("background");
          appStateHandler?.("active");
        });

        await waitFor(() => expect(revokeCalls()).toHaveLength(2));
        await waitFor(() =>
          expect(mockPendingRevokeStorage.clear).toHaveBeenCalled(),
        );
      } finally {
        vi.mocked(AppState.addEventListener).mockImplementation(() => ({
          remove: vi.fn(),
        }));
      }
    });
  });
});
