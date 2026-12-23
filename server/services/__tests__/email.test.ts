import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockSend = vi
  .fn()
  .mockResolvedValue({ data: { id: "mock" }, error: null });
// email.ts does `new Resend(key)`, so the mock must be constructable. A
// `vi.fn().mockImplementation(arrow)` is NOT newable under Vitest 4 (arrow
// functions can't be constructors), so we mock with a real class instead. The
// `mock`-prefixed `mockSend` is exempt from vi.mock's hoisting guard.
vi.mock("resend", () => ({
  Resend: class {
    emails = { send: mockSend };
  },
}));

// Spy on the service logger so we can assert the failure path logs the real
// Resend error fields (the `mock`-prefix exempts it from vi.mock's hoist guard).
const mockLoggerError = vi.fn();
const mockLoggerWarn = vi.fn();
vi.mock("../../lib/logger", () => ({
  createServiceLogger: () => ({
    error: mockLoggerError,
    warn: mockLoggerWarn,
    info: vi.fn(),
    debug: vi.fn(),
  }),
}));

describe("email service", () => {
  beforeEach(() => {
    // Reset implementation (not just call history) so a test's `mockResolvedValue`
    // default cannot leak into the next test; re-seed the success baseline.
    mockSend.mockReset();
    mockSend.mockResolvedValue({ data: { id: "mock" }, error: null });
    mockLoggerError.mockClear();
    mockLoggerWarn.mockClear();
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is a no-op when RESEND_API_KEY is absent", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const { sendVerificationEmail } = await import("../email");
    await sendVerificationEmail("a@b.com", "tok", "alice");
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("sends a verification email when configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const { sendVerificationEmail } = await import("../email");
    await sendVerificationEmail("a@b.com", "tok123", "alice");
    expect(mockSend).toHaveBeenCalledTimes(1);
    const arg = mockSend.mock.calls[0][0];
    expect(arg.to).toBe("a@b.com");
    expect(arg.html).toContain("verify-email?token=tok123");
  });

  // Auth audit 2026-10-10 M4: a squatter's sign-up (or resend) mails the victim
  // a working link — naming the account lets the victim see it isn't theirs.
  it("names the account's username, escaped, and says to ignore it if not yours", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const { sendVerificationEmail } = await import("../email");
    await sendVerificationEmail("a@b.com", "tok123", "<b>mallory</b>");
    const arg = mockSend.mock.calls[0][0];
    expect(arg.html).toContain("&lt;b&gt;mallory&lt;/b&gt;");
    expect(arg.html).not.toContain("<b>mallory");
    expect(arg.html).toMatch(/didn.t create this account/i);
  });

  it("defaults the sender and the verify link to ocrecipes.com", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", undefined);
    vi.stubEnv("EMAIL_VERIFY_BASE_URL", undefined);
    const { sendVerificationEmail } = await import("../email");
    await sendVerificationEmail("a@b.com", "tok123", "alice");
    const arg = mockSend.mock.calls[0][0];
    expect(arg.from).toBe("OCRecipes <noreply@ocrecipes.com>");
    expect(arg.html).toContain(
      "https://ocrecipes.com/verify-email?token=tok123",
    );
  });

  it("throttles to at most 5 sends per recipient", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const { sendVerificationEmail } = await import("../email");
    for (let i = 0; i < 7; i++)
      await sendVerificationEmail("c@d.com", "t", "alice");
    expect(mockSend).toHaveBeenCalledTimes(5);
  });

  describe("recipe report email", () => {
    const soup = {
      recipeId: 7,
      title: "Soup",
      reason: "unsafe",
      reviewToken: "tok.en-7",
    } as const;

    it("is a no-op when RESEND_API_KEY is absent", async () => {
      vi.stubEnv("RESEND_API_KEY", "");
      const { sendRecipeReportEmail } = await import("../email");
      expect(await sendRecipeReportEmail(soup)).toBe(false);
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("tells support which recipe and why, with the title escaped", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendRecipeReportEmail } = await import("../email");
      expect(
        await sendRecipeReportEmail({ ...soup, title: "<b>Soup</b>" }),
      ).toBe(true);
      const arg = mockSend.mock.calls[0][0];
      expect(arg.to).toBe("support@ocrecipes.com");
      expect(arg.subject).toBe("Recipe reported: Unsafe to make or eat");
      expect(arg.html).toContain("&lt;b&gt;Soup&lt;/b&gt;");
      expect(arg.html).not.toContain("<b>Soup");
      expect(arg.html).toContain("recipe 7");
      expect(arg.html).toContain("Unsafe to make or eat");
      expect(arg.html).toMatch(
        /<a href="https?:\/\/[^"/]+\/recipe-review\?token=tok\.en-7">Review this recipe<\/a>/,
      );
    });

    // One person can report recipe after recipe: a flood must stop, and must
    // not use up the allowance other mail to the same address has.
    it("stops at 10 an hour, in its own budget", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const email = await import("../email");
      const sent = [];
      for (let i = 0; i < 12; i++) {
        sent.push(await email.sendRecipeReportEmail(soup));
      }
      expect(sent.filter(Boolean)).toHaveLength(10);
      expect(mockSend).toHaveBeenCalledTimes(10);
      expect(mockLoggerWarn).toHaveBeenCalledTimes(2);
      await email.sendVerificationEmail("support@ocrecipes.com", "t", "alice");
      expect(mockSend).toHaveBeenCalledTimes(11);
    });

    it("logs a failed send", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      mockSend.mockResolvedValue({
        data: null,
        error: { name: "validation_error", message: "no", statusCode: 422 },
      });
      const { sendRecipeReportEmail } = await import("../email");
      expect(await sendRecipeReportEmail(soup)).toBe(false);
      expect(mockLoggerError).toHaveBeenCalledTimes(1);
    });
  });

  describe("recipe report summary email", () => {
    const recipes = [
      {
        recipeId: 7,
        title: "<b>Soup</b>",
        reports: [
          { reason: "unsafe", count: 2 },
          { reason: "copied", count: 1 },
        ],
        reviewToken: "tok.en-7",
      },
      {
        recipeId: 9,
        title: "Pie",
        reports: [{ reason: "other", count: 1 }],
        reviewToken: "tok.en-9",
      },
    ] as const;

    it("lists each recipe once with its reasons and its own link", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendRecipeReportSummaryEmail } = await import("../email");
      expect(await sendRecipeReportSummaryEmail(recipes)).toBe(true);
      expect(mockSend).toHaveBeenCalledTimes(1);
      const arg = mockSend.mock.calls[0][0];
      expect(arg.to).toBe("support@ocrecipes.com");
      expect(arg.subject).toBe("Recipe reports: 2 recipes to review");
      expect(arg.html).toContain("&lt;b&gt;Soup&lt;/b&gt;");
      expect(arg.html).not.toContain("<b>Soup");
      expect(arg.html).toContain(
        "Unsafe to make or eat (2), Copied without permission (1)",
      );
      expect(arg.html).toContain("/recipe-review?token=tok.en-7");
      expect(arg.html).toContain("/recipe-review?token=tok.en-9");
    });

    // It is the catch-up for the capped emails, so their cap can't stop it.
    it("still goes out when the single alerts have hit their cap", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const email = await import("../email");
      for (let i = 0; i < 12; i++) {
        await email.sendRecipeReportEmail({
          recipeId: 7,
          title: "Soup",
          reason: "unsafe",
          reviewToken: "t",
        });
      }
      expect(await email.sendRecipeReportSummaryEmail(recipes)).toBe(true);
    });

    it("says so when it could not be sent", async () => {
      vi.stubEnv("RESEND_API_KEY", "");
      const email = await import("../email");
      expect(await email.sendRecipeReportSummaryEmail(recipes)).toBe(false);
      vi.stubEnv("RESEND_API_KEY", "re_test");
      mockSend.mockResolvedValue({
        data: null,
        error: { name: "validation_error", message: "no", statusCode: 422 },
      });
      expect(await email.sendRecipeReportSummaryEmail(recipes)).toBe(false);
      expect(mockLoggerError).toHaveBeenCalledTimes(1);
    });
  });

  // Privacy audit 2026-11-10 M12: the throttle line used to carry the address.
  it("never logs the recipient's address when a send is throttled", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const email = await import("../email");
    const to = "throttled.person@inbox.test";
    // Enough of each to pass every bucket's cap (general 5, the rest 10).
    for (let i = 0; i < 12; i++) {
      await email.sendVerificationEmail(to, "t", "alice");
      await email.sendFinishSignupNotice(to);
      await email.sendSignupAttemptNotice(to, "alice");
      await email.sendPasswordResetCode(to, "123456");
      await email.sendPasswordChangeCode(to, "123456");
      await email.sendSignInCode(to, "123456");
      await email.sendPasswordChangedNotice(to, "alice", []);
      await email.sendTwoFactorNotice(to, "alice", "enabled");
      await email.sendEmailChangeNotice(
        to,
        "alice",
        "new@other.test",
        "changed",
      );
    }
    // All nine throttle lines were reached.
    expect(
      new Set(mockLoggerWarn.mock.calls.map((args) => args.at(-1))).size,
    ).toBe(9);
    const logged = JSON.stringify(mockLoggerWarn.mock.calls);
    expect(logged).not.toContain("throttled.person");
    expect(logged).not.toContain("inbox.test");
  });

  it("evicts fully-expired keys so the recipient map stays bounded", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.useFakeTimers();
    try {
      const { sendVerificationEmail, _testInternals } = await import(
        "../email"
      );
      const { recipientSends, RECIPIENT_WINDOW_MS, RECIPIENT_SWEEP_THRESHOLD } =
        _testInternals;

      // Register more distinct recipients than the sweep threshold, each touched
      // exactly once — the enumeration case the bound must survive.
      const count = RECIPIENT_SWEEP_THRESHOLD + 5;
      for (let i = 0; i < count; i++) {
        await sendVerificationEmail(`enum-${i}@example.com`, "t", "alice");
      }
      expect(recipientSends.size).toBe(count);

      // Advance past the window so every prior entry is fully expired, then make
      // one more send to trigger the size-gated sweep.
      vi.advanceTimersByTime(RECIPIENT_WINDOW_MS + 1);
      await sendVerificationEmail("fresh@example.com", "t", "alice");

      // All expired keys are evicted; only the single fresh recipient remains.
      expect(recipientSends.size).toBe(1);
      expect(recipientSends.has("fresh@example.com")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves the 5/hour cap for an active recipient after a sweep runs", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.useFakeTimers();
    try {
      const { sendVerificationEmail, _testInternals } = await import(
        "../email"
      );
      const { RECIPIENT_SWEEP_THRESHOLD } = _testInternals;

      // An active recipient that has hit the cap.
      for (let i = 0; i < 5; i++) {
        await sendVerificationEmail("active@example.com", "t", "alice");
      }
      // Push the map past the sweep threshold with unrelated recipients so the
      // next call sweeps — the active key is NOT expired and must survive.
      for (let i = 0; i < RECIPIENT_SWEEP_THRESHOLD + 1; i++) {
        await sendVerificationEmail(`other-${i}@example.com`, "t", "alice");
      }
      mockSend.mockClear();

      // The active recipient is still capped (no 6th send) even though a sweep
      // ran in between — the cap behavior is unchanged for active recipients.
      await sendVerificationEmail("active@example.com", "t", "alice");
      expect(mockSend).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("timeout + 429-aware retry/backoff", () => {
    it("times out a hung send, retries, and succeeds on a later attempt", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      vi.useFakeTimers();
      try {
        // First attempt: a send that never resolves — must be cut off by the
        // per-attempt timeout. Second attempt: resolves cleanly.
        mockSend
          .mockReturnValueOnce(new Promise(() => {})) // hangs forever
          .mockResolvedValueOnce({ data: { id: "ok" }, error: null });

        const { sendVerificationEmail } = await import("../email");
        const done = sendVerificationEmail("hung@example.com", "t", "alice");

        // Advance past the 8s per-attempt timeout + the transient backoff so the
        // hung first attempt is abandoned and the retry runs.
        await vi.advanceTimersByTimeAsync(8_000); // timeout fires
        await vi.advanceTimersByTimeAsync(500); // transient backoff
        await done;

        expect(mockSend).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("backs off distinctly for a 429 vs a network failure before retrying", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      vi.useFakeTimers();
      try {
        const { sendVerificationEmail } = await import("../email");

        // --- 429 (rate_limit_exceeded): first attempt rate-limited, then ok ---
        mockSend
          .mockResolvedValueOnce({
            data: null,
            error: {
              message: "Too many requests",
              name: "rate_limit_exceeded",
              statusCode: 429,
            },
          })
          .mockResolvedValueOnce({ data: { id: "ok" }, error: null });

        const rateLimited = sendVerificationEmail(
          "rl@example.com",
          "t",
          "alice",
        );
        // The 429 backoff base is 1000ms. Advancing only 999ms must NOT yet have
        // triggered the retry — distinctly longer than the network path below.
        await vi.advanceTimersByTimeAsync(999);
        expect(mockSend).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1); // cross the 1000ms boundary
        await rateLimited;
        expect(mockSend).toHaveBeenCalledTimes(2);

        mockSend.mockClear();

        // --- Network failure (rejected promise): first attempt throws, then ok ---
        mockSend
          .mockRejectedValueOnce(new Error("ECONNRESET"))
          .mockResolvedValueOnce({ data: { id: "ok" }, error: null });

        const network = sendVerificationEmail("net@example.com", "t", "alice");
        // The transient backoff base is 500ms — the retry fires by 500ms, well
        // before the 429 path's 1000ms, proving the two back off distinctly.
        await vi.advanceTimersByTimeAsync(500);
        await network;
        expect(mockSend).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("gives up after bounded retries and does not throw", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      vi.useFakeTimers();
      try {
        // Every attempt rate-limited — 3 sends total (initial + 2 retries).
        mockSend.mockResolvedValue({
          data: null,
          error: {
            message: "Too many requests",
            name: "rate_limit_exceeded",
            statusCode: 429,
          },
        });

        const { sendVerificationEmail } = await import("../email");
        const done = sendVerificationEmail("exhaust@example.com", "t", "alice");
        // Run all backoffs (1000ms, then 2000ms) to completion.
        await vi.advanceTimersByTimeAsync(5_000);
        await expect(done).resolves.toBeUndefined();

        expect(mockSend).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not retry a terminal validation error", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      mockSend.mockResolvedValueOnce({
        data: null,
        error: {
          message: "Invalid `from` address",
          name: "validation_error",
          statusCode: 422,
        },
      });

      const { sendVerificationEmail } = await import("../email");
      await sendVerificationEmail("bad@example.com", "t", "alice");

      // A terminal error is not retried — exactly one send attempt.
      expect(mockSend).toHaveBeenCalledTimes(1);
    });
  });

  describe("error logging", () => {
    it("logs the structured Resend error fields (not [object Object]) on send failure", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      mockSend.mockResolvedValue({
        data: null,
        error: {
          message: "The ocrecipes.com domain is not verified.",
          name: "validation_error",
          statusCode: 403,
        },
      });

      const { sendVerificationEmail } = await import("../email");
      await sendVerificationEmail("a@b.com", "tok", "alice");

      expect(mockLoggerError).toHaveBeenCalledTimes(1);
      const [logObj, msg] = mockLoggerError.mock.calls[0];
      expect(msg).toBe("verification email failed");
      // The real Resend reason must survive into the log — the old
      // `toError(error)` flattened this object to the string "[object Object]".
      expect(logObj.resendError).toMatchObject({
        name: "validation_error",
        message: "The ocrecipes.com domain is not verified.",
        statusCode: 403,
      });
    });

    it("also attaches a real Error under `err` so the failure becomes a Sentry exception (pinoIntegration)", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      mockSend.mockResolvedValue({
        data: null,
        error: {
          message: "API key is invalid",
          name: "validation_error",
          statusCode: 403,
        },
      });

      const { sendVerificationEmail, sendSignInCode } = await import(
        "../email"
      );
      await sendVerificationEmail("victim@example.com", "tok", "alice");
      await sendSignInCode("victim@example.com", "123456");

      expect(mockLoggerError).toHaveBeenCalledTimes(2);
      for (const [logObj] of mockLoggerError.mock.calls) {
        expect(logObj.err).toBeInstanceOf(Error);
        expect(logObj.err.name).toBe("ResendError");
        // name + statusCode fingerprint the event; the recipient never rides
        // on the Error that leaves the box.
        expect(logObj.err.message).toBe("resend validation_error (403)");
        expect(logObj.err.message).not.toContain("victim@example.com");
      }
    });
  });

  describe("account-security bucket", () => {
    it("change-password code: the code, its lifetime, and a not-you warning", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordChangeCode } = await import("../email");
      await sendPasswordChangeCode("r@x.com", "042917");
      const arg = mockSend.mock.calls[0][0];
      expect(arg.to).toBe("r@x.com");
      expect(arg.subject).toBe("Your OCRecipes code to change your password");
      expect(arg.html).toContain("042917");
      expect(arg.html).toContain("15 minutes");
      expect(arg.html).toContain("mailto:support@ocrecipes.com");
    });

    // Security review: reset codes are attacker-triggered (anyone who knows the
    // address) and a fixed 24 h window allows 11 in minutes across its edge.
    // The signed-in change code must not share their per-recipient budget.
    it("change-password code is still sent after reset codes exhaust the account-security bucket", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordResetCode, sendPasswordChangeCode } = await import(
        "../email"
      );
      for (let i = 0; i < 12; i++)
        await sendPasswordResetCode("v@x.com", "123456");
      expect(mockSend).toHaveBeenCalledTimes(10);
      mockSend.mockClear();
      await sendPasswordChangeCode("v@x.com", "654321");
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("change-password code is not in the general bucket (sent after general is exhausted)", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendSignupAttemptNotice, sendPasswordChangeCode } = await import(
        "../email"
      );
      for (let i = 0; i < 6; i++)
        await sendSignupAttemptNotice("v@x.com", "victim");
      mockSend.mockClear();
      await sendPasswordChangeCode("v@x.com", "123456");
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("sends a two-step sign-in code with a 10-minute note and what to do if it wasn't you", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendSignInCode } = await import("../email");
      await sendSignInCode("r@x.com", "042917");
      const arg = mockSend.mock.calls[0][0];
      expect(arg.to).toBe("r@x.com");
      expect(arg.subject).toBe("Your OCRecipes code is 042917");
      expect(arg.html).toContain("042917");
      expect(arg.html).toContain("10 minutes");
      expect(arg.html).toContain("change your password");
    });

    // Sign-in codes go out only after a correct password (or to a signed-in
    // owner), but Forgot password mail is triggerable by anyone: they must
    // never share a per-recipient budget (2026-10-11 starvation solution).
    it("a sign-in code is still sent after reset codes exhaust the account-security bucket", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordResetCode, sendSignInCode } = await import(
        "../email"
      );
      for (let i = 0; i < 12; i++)
        await sendPasswordResetCode("w@x.com", "123456");
      mockSend.mockClear();
      await sendSignInCode("w@x.com", "654321");
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("a sign-in code is still sent after change-password codes exhaust the signed-in bucket", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordChangeCode, sendSignInCode } = await import(
        "../email"
      );
      for (let i = 0; i < 12; i++)
        await sendPasswordChangeCode("z@x.com", "123456");
      mockSend.mockClear();
      await sendSignInCode("z@x.com", "654321");
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("sends a reset code with the code in the body and a 15-minute note", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordResetCode } = await import("../email");
      await sendPasswordResetCode("r@x.com", "042917");
      const arg = mockSend.mock.calls[0][0];
      expect(arg.to).toBe("r@x.com");
      expect(arg.subject).toBe("Your OCRecipes password reset code");
      expect(arg.html).toContain("042917");
      expect(arg.html).toContain("15 minutes");
    });

    // M4 review: register is limited per IP only, so a register-triggered
    // notice must never spend the account-security bucket the reset code
    // needs — else re-registering a victim's address starves their recovery.
    it("finish-signup notices never starve the reset code (general bucket)", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendFinishSignupNotice, sendPasswordResetCode } = await import(
        "../email"
      );
      for (let i = 0; i < 10; i++) await sendFinishSignupNotice("v@x.com");
      mockSend.mockClear();
      await sendPasswordResetCode("v@x.com", "123456");
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("finish-signup notice points to Forgot password and carries no link or code (audit M4)", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendFinishSignupNotice } = await import("../email");
      await sendFinishSignupNotice("r@x.com");
      const arg = mockSend.mock.calls[0][0];
      expect(arg.to).toBe("r@x.com");
      expect(arg.html).toContain("Forgot password");
      expect(arg.html).not.toMatch(/verify-email|href=/);
    });

    it("password-changed notice names connected Google/Apple sign-ins (audit M1)", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordChangedNotice } = await import("../email");
      await sendPasswordChangedNotice("r@x.com", "alice", ["google", "apple"]);
      const html = mockSend.mock.calls[0][0].html as string;
      expect(html).toContain("still connected");
      expect(html).toContain("Google and Apple");
      expect(html).toContain("Sign-in methods");
    });

    it("password-changed notice says nothing about sign-ins when none are connected", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordChangedNotice } = await import("../email");
      await sendPasswordChangedNotice("r@x.com", "alice");
      const html = mockSend.mock.calls[0][0].html as string;
      expect(html).not.toContain("still connected");
    });

    it("password-changed notice includes the escaped username and support address", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordChangedNotice } = await import("../email");
      await sendPasswordChangedNotice("r@x.com", "<b>alice</b>");
      const arg = mockSend.mock.calls[0][0];
      expect(arg.subject).toBe("Your OCRecipes password was changed");
      expect(arg.html).toContain("&lt;b&gt;alice&lt;/b&gt;");
      expect(arg.html).toContain("mailto:support@ocrecipes.com");
      expect(arg.html).not.toContain("ocrecipes.app");
    });

    it.each([
      ["enabled", "Two-step verification is on"],
      ["disabled", "Two-step verification is off"],
      ["locked", "Several wrong two-step codes"],
    ] as const)(
      "two-step notice %s has its subject, the escaped username and support",
      async (kind, subject) => {
        vi.stubEnv("RESEND_API_KEY", "re_test");
        const { sendTwoFactorNotice } = await import("../email");
        await sendTwoFactorNotice("r@x.com", "<b>alice</b>", kind);
        const arg = mockSend.mock.calls[0][0];
        expect(arg.to).toBe("r@x.com");
        expect(arg.subject).toBe(subject);
        expect(arg.html).toContain("&lt;b&gt;alice&lt;/b&gt;");
        expect(arg.html).not.toContain("<b>alice</b>");
        expect(arg.html).toContain(
          "If this was you, there's nothing else to do.",
        );
        expect(arg.html).toContain("mailto:support@ocrecipes.com");
      },
    );

    // Auth audit 2026-10-10 L4: moving the email moves account recovery, so
    // the previous address hears about it — when staged and when committed.
    it.each([
      ["requested", "Your OCRecipes email is being changed", "was asked"],
      ["changed", "Your OCRecipes email was changed", "was changed"],
    ] as const)(
      "email-change notice %s goes to the old address with the escaped username and new address",
      async (kind, subject, verb) => {
        vi.stubEnv("RESEND_API_KEY", "re_test");
        const { sendEmailChangeNotice } = await import("../email");
        await sendEmailChangeNotice(
          "old@x.com",
          "<b>alice</b>",
          "<i>new</i>@x.com",
          kind,
        );
        const arg = mockSend.mock.calls[0][0];
        expect(arg.to).toBe("old@x.com");
        expect(arg.subject).toBe(subject);
        expect(arg.html).toContain(verb);
        expect(arg.html).toContain("&lt;b&gt;alice&lt;/b&gt;");
        expect(arg.html).toContain("&lt;i&gt;new&lt;/i&gt;@x.com");
        expect(arg.html).not.toMatch(/<b>alice|<i>new/);
        expect(arg.html).toContain("mailto:support@ocrecipes.com");
      },
    );

    it("email-change notice uses the account-security bucket (sent after general is exhausted)", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendSignupAttemptNotice, sendEmailChangeNotice } = await import(
        "../email"
      );
      for (let i = 0; i < 6; i++)
        await sendSignupAttemptNotice("old@x.com", "victim");
      mockSend.mockClear();
      await sendEmailChangeNotice("old@x.com", "alice", "n@x.com", "changed");
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("still sends a reset code and a notice after the general bucket is exhausted", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const {
        sendSignupAttemptNotice,
        sendPasswordResetCode,
        sendPasswordChangedNotice,
      } = await import("../email");
      for (let i = 0; i < 7; i++)
        await sendSignupAttemptNotice("v@x.com", "victim");
      expect(mockSend).toHaveBeenCalledTimes(5);
      mockSend.mockClear();
      await sendPasswordResetCode("v@x.com", "123456");
      await sendPasswordChangedNotice("v@x.com", "victim");
      expect(mockSend).toHaveBeenCalledTimes(2);
    });

    it("caps the account-security bucket at 10 per hour per recipient", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      const { sendPasswordResetCode } = await import("../email");
      for (let i = 0; i < 12; i++)
        await sendPasswordResetCode("s@x.com", "123456");
      expect(mockSend).toHaveBeenCalledTimes(10);
    });

    it("never logs the code when a send fails", async () => {
      vi.stubEnv("RESEND_API_KEY", "re_test");
      mockSend.mockResolvedValue({
        data: null,
        error: { name: "validation_error", message: "bad", statusCode: 422 },
      });
      const { sendPasswordResetCode } = await import("../email");
      await sendPasswordResetCode("f@x.com", "918273");
      expect(mockLoggerError).toHaveBeenCalled();
      expect(JSON.stringify(mockLoggerError.mock.calls)).not.toContain(
        "918273",
      );
    });
  });

  it("signup-attempt notice includes the username and points at Forgot password", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const { sendSignupAttemptNotice } = await import("../email");
    await sendSignupAttemptNotice("n@x.com", "alice_99");
    const arg = mockSend.mock.calls[0][0];
    expect(arg.html).toContain("alice_99");
    expect(arg.html).toContain("Forgot password?");
  });
});
