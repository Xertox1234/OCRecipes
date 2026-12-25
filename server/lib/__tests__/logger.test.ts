import { describe, it, expect, vi, beforeEach } from "vitest";
import { AsyncLocalStorage } from "node:async_hooks";

describe("logger + AsyncLocalStorage integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("getRequestContext returns undefined outside a request", async () => {
    const { getRequestContext } = await import("../request-context");
    expect(getRequestContext()).toBeUndefined();
  });

  it("ALS context propagates through promise chains (fireAndForget pattern)", async () => {
    const als = new AsyncLocalStorage<{ requestId: string }>();
    const captured: string[] = [];

    const ctx = { requestId: "req-abc-123" };

    await als.run(ctx, async () => {
      const promise = new Promise<void>((resolve) => {
        setTimeout(() => {
          const store = als.getStore();
          if (store) captured.push(store.requestId);
          resolve();
        }, 10);
      });

      promise.catch(() => {
        const store = als.getStore();
        if (store) captured.push(store.requestId);
      });

      await promise;
    });

    expect(captured).toEqual(["req-abc-123"]);
  });

  it("setRequestUserId updates the context in-place", async () => {
    const { requestContextMiddleware, getRequestContext, setRequestUserId } =
      await import("../request-context");

    const req = { id: "test-uuid-from-pino-http" } as any;
    const setHeaderCalls: [string, string][] = [];
    const res = {
      setHeader: (name: string, value: string) => {
        setHeaderCalls.push([name, value]);
      },
    } as any;

    let contextInsideMiddleware: any;

    requestContextMiddleware(req, res, () => {
      setRequestUserId("user-42");
      contextInsideMiddleware = getRequestContext();
    });

    expect(contextInsideMiddleware?.userId).toBe("user-42");
    expect(contextInsideMiddleware?.requestId).toBe("test-uuid-from-pino-http");
    expect(setHeaderCalls).toContainEqual([
      "X-Request-Id",
      "test-uuid-from-pino-http",
    ]);
  });

  it("requestContextMiddleware reads req.id set by pino-http", async () => {
    const { requestContextMiddleware, getRequestContext } = await import(
      "../request-context"
    );

    const pinoGeneratedId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
    const req = { id: pinoGeneratedId } as any;
    const res = { setHeader: vi.fn() } as any;

    let capturedRequestId: string | undefined;

    requestContextMiddleware(req, res, () => {
      capturedRequestId = getRequestContext()?.requestId;
    });

    // ALS should use the same ID that pino-http generated
    expect(capturedRequestId).toBe(pinoGeneratedId);
    // Response header should also match
    expect(res.setHeader).toHaveBeenCalledWith("X-Request-Id", pinoGeneratedId);
  });

  it("toError wraps non-Error values into Error instances", async () => {
    const { toError } = await import("../logger");

    const realError = new Error("real");
    expect(toError(realError)).toBe(realError);

    expect(toError("string error")).toBeInstanceOf(Error);
    expect(toError("string error").message).toBe("string error");

    expect(toError(42)).toBeInstanceOf(Error);
    expect(toError(null)).toBeInstanceOf(Error);
    expect(toError(undefined)).toBeInstanceOf(Error);
  });

  describe("failed Drizzle statements keep bound values out of the log", () => {
    async function serialize(err: unknown): Promise<string> {
      const pino = (await import("pino")).default;
      const { rootLogger } = await import("../logger");
      const serializers = (
        rootLogger as unknown as Record<
          symbol,
          Record<string, (e: unknown) => unknown>
        >
      )[pino.symbols.serializersSym];
      return JSON.stringify(serializers.err(err));
    }

    async function failedQuery() {
      const { DrizzleQueryError } = await import("drizzle-orm");
      const pgError = Object.assign(
        new Error('invalid input syntax for type json: "ZZMARKER-allergy"'),
        { code: "22P02" },
      );
      return new DrizzleQueryError(
        'insert into "user_profiles" ("allergies") values ($1)',
        ["ZZMARKER-allergy"],
        pgError,
      );
    }

    it("control: the default pino serializer exposes the marker", async () => {
      const pino = (await import("pino")).default;
      expect(
        JSON.stringify(pino.stdSerializers.err(await failedQuery())),
      ).toContain("ZZMARKER-allergy");
    });

    it("the logger's err serializer drops the values, keeps statement and pg code", async () => {
      const out = await serialize(await failedQuery());
      expect(out).not.toContain("ZZMARKER-allergy");
      expect(out).not.toContain("params:");
      expect(out).toContain('insert into \\"user_profiles\\"');
      expect(out).toContain("22P02");
    });

    it("a statement containing replacement patterns ($&) does not bring the values back through the stack", async () => {
      const { DrizzleQueryError } = await import("drizzle-orm");
      const err = new DrizzleQueryError("select $& $' from t", [
        "ZZMARKER-allergy",
      ]);
      expect(await serialize(err)).not.toContain("ZZMARKER-allergy");
    });

    it("a wrapper whose cause is a failed statement is redacted through the chain", async () => {
      const wrapper = new Error("saving the profile failed", {
        cause: await failedQuery(),
      });
      const out = await serialize(wrapper);
      expect(out).not.toContain("ZZMARKER-allergy");
      expect(out).toContain("saving the profile failed");
      expect(out).toContain('insert into \\"user_profiles\\"');

      const { toError } = await import("../logger");
      const safe = toError(wrapper);
      const cause = safe.cause as Error;
      expect(
        JSON.stringify([safe.message, safe.stack, cause.message, cause.stack]),
      ).not.toContain("ZZMARKER-allergy");
    });

    it("an AggregateError holding a failed statement is redacted", async () => {
      const out = await serialize(
        new AggregateError([await failedQuery()], "all attempts failed"),
      );
      expect(out).not.toContain("ZZMARKER-allergy");
      expect(out).toContain("all attempts failed");
    });

    it("a bare pg error loses detail and where, keeps its code", async () => {
      const pgError = Object.assign(
        new Error(
          'duplicate key value violates unique constraint "users_email_key"',
        ),
        {
          severity: "ERROR",
          code: "23505",
          detail: "Key (email)=(ZZMARKER-allergy) already exists.",
          where: "COPY users, line 1: ZZMARKER-allergy",
        },
      );
      const out = await serialize(pgError);
      expect(out).not.toContain("ZZMARKER-allergy");
      expect(out).toContain("23505");
      expect(out).toContain("users_email_key");
    });

    it("a wrapper that repeats its cause's message is redacted too", async () => {
      const pgError = Object.assign(
        new Error('invalid input syntax for type json: "ZZMARKER-allergy"'),
        { severity: "ERROR", code: "22P02" },
      );
      const wrapper = new Error(`saving failed: ${pgError.message}`, {
        cause: pgError,
      });
      const out = await serialize(wrapper);
      expect(out).not.toContain("ZZMARKER-allergy");
      expect(out).toContain("saving failed");
    });

    it("redactBoundValues caps the length it works on", async () => {
      const { redactBoundValues } = await import("../logger");
      // Unbounded, the greedy mid-message rules are quadratic on a message
      // that repeats their opening token.
      const out = redactBoundValues('value "'.repeat(20_000));
      expect(out.length).toBeLessThanOrEqual(10_000);
    });

    it("an ordinary wrapper of an ordinary error is returned untouched", async () => {
      const { toError } = await import("../logger");
      const wrapper = new Error("outer", { cause: new Error('inner: "x"') });
      expect(toError(wrapper)).toBe(wrapper);
    });

    describe("the request logger (pino-http installs its own err serializer)", () => {
      async function httpErrSerializer(
        serializers?: import("pino-http").Options["serializers"],
      ) {
        const pino = (await import("pino")).default;
        const pinoHttp = (await import("pino-http")).default;
        const { rootLogger } = await import("../logger");
        const middleware = pinoHttp({ logger: rootLogger, serializers });
        return (
          middleware.logger as unknown as Record<
            symbol,
            Record<string, (e: unknown) => unknown>
          >
        )[pino.symbols.serializersSym].err;
      }

      it("control: without our serializers it exposes the marker", async () => {
        const err = await httpErrSerializer();
        expect(JSON.stringify(err(await failedQuery()))).toContain(
          "ZZMARKER-allergy",
        );
      });

      it("with the app's request-log serializers it does not", async () => {
        const { httpLogSerializers } = await import("../log-url");
        const err = await httpErrSerializer(httpLogSerializers);
        expect(JSON.stringify(err(await failedQuery()))).not.toContain(
          "ZZMARKER-allergy",
        );
      });
    });

    it("toError redacts too, and leaves ordinary errors untouched", async () => {
      const { toError } = await import("../logger");
      const safe = toError(await failedQuery());
      expect(JSON.stringify([safe.message, safe.stack])).not.toContain(
        "ZZMARKER-allergy",
      );
      const plain = new Error('Unexpected token: "x"');
      expect(toError(plain)).toBe(plain);
    });
  });

  describe("request and provider payloads stay out of the log", () => {
    async function viaRootLogger(err: unknown): Promise<string> {
      const pino = (await import("pino")).default;
      const { rootLogger } = await import("../logger");
      const serializers = (
        rootLogger as unknown as Record<
          symbol,
          Record<string, (e: unknown) => unknown>
        >
      )[pino.symbols.serializersSym];
      return JSON.stringify(serializers.err(err));
    }

    async function viaRequestLogger(err: Error): Promise<string> {
      const pino = (await import("pino")).default;
      const { httpLogSerializers } = await import("../log-url");
      // pino-http (wrapSerializers on) hands the custom serializer the
      // stock-serialized error, the thrown one on `raw`.
      return JSON.stringify(
        httpLogSerializers.err(pino.stdSerializers.err(err)),
      );
    }

    /** The error body-parser's JSON parser passes to next() (http-errors). */
    function bodyParseFailure() {
      return Object.assign(
        new SyntaxError(
          `Unexpected token 'Z', "ZZMARKER-p"... is not valid JSON`,
        ),
        {
          status: 400,
          statusCode: 400,
          expose: true,
          body: "ZZMARKER-password and the rest of the chat message",
          type: "entity.parse.failed",
        },
      );
    }

    async function providerError(errorBody: Record<string, unknown>) {
      const OpenAI = (await import("openai")).default;
      return new OpenAI.APIError(
        403,
        errorBody,
        undefined,
        new Headers({ "x-request-id": "req-1", "x-marker": "ZZMARKER-hdr" }),
      );
    }

    const moderationBlock = {
      code: 403,
      message: "openai/gpt-4o requires moderation. Your input was flagged",
      metadata: { flagged_input: "ZZMARKER-input", reasons: ["harassment"] },
    };

    it("control: the stock serializer exposes the body and the snippet", async () => {
      const pino = (await import("pino")).default;
      const out = JSON.stringify(pino.stdSerializers.err(bodyParseFailure()));
      expect(out).toContain("ZZMARKER-password");
      expect(out).toContain("ZZMARKER-p");
      const provider = JSON.stringify(
        pino.stdSerializers.err(await providerError(moderationBlock)),
      );
      expect(provider).toContain("ZZMARKER-input");
    });

    it("a JSON parse failure logs neither the body nor the snippet", async () => {
      for (const out of [
        await viaRootLogger(bodyParseFailure()),
        await viaRequestLogger(bodyParseFailure()),
      ]) {
        expect(out).not.toContain("ZZMARKER");
        const parsed = JSON.parse(out);
        expect(parsed.message).toBe("Request body is not valid JSON");
        expect(parsed.statusCode).toBe(400);
        expect(parsed).not.toHaveProperty("body");
      }
    });

    it("toError returns a parse failure without body or snippet, same class", async () => {
      const { toError } = await import("../logger");
      const safe = toError(bodyParseFailure()) as Error &
        Record<string, unknown>;
      expect(safe).toBeInstanceOf(SyntaxError);
      expect(safe.message).toBe("Request body is not valid JSON");
      expect(safe.stack).not.toContain("ZZMARKER");
      expect(safe.body).toBeUndefined();
      expect(safe.status).toBe(400);
    });

    it("a provider APIError keeps status and code, drops the error body and headers", async () => {
      const OpenAI = (await import("openai")).default;
      const { toError } = await import("../logger");
      const err = await providerError(moderationBlock);
      for (const out of [
        await viaRootLogger(err),
        await viaRequestLogger(err),
      ]) {
        expect(out).not.toContain("ZZMARKER");
        const parsed = JSON.parse(out);
        expect(parsed).not.toHaveProperty("error");
        expect(parsed).not.toHaveProperty("headers");
        expect(parsed.status).toBe(403);
        expect(parsed.code).toBe(403);
        expect(parsed.message).toBe(err.message);
      }
      expect(toError(err)).toBeInstanceOf(OpenAI.APIError);
    });

    it("a provider APIError wrapped as a cause is stripped too (review of 13e4313d4)", async () => {
      const { toError } = await import("../logger");
      const inner = await providerError({
        metadata: { flagged_input: "ZZMARKER-wrapped" },
      });
      const outer = new Error("wrapped", { cause: inner });
      for (const out of [
        await viaRootLogger(outer),
        await viaRequestLogger(outer),
      ]) {
        expect(out).not.toContain("ZZMARKER");
        expect(JSON.parse(out).message).toContain("wrapped");
      }
      const safe = toError(outer) as Error & { cause?: Error };
      expect(safe.cause?.message).toBe("403 provider error (body withheld)");
      expect(safe.cause).not.toHaveProperty("error");
    });

    it("a provider error caused by a timeout is logged with the timeout's words", async () => {
      const { toError } = await import("../logger");
      const failed = Object.assign(await providerError(moderationBlock), {
        cause: new DOMException("aborted due to timeout", "TimeoutError"),
      });
      // The caller's toError, then the serializer: the second pass reads the copy.
      const logged = await viaRootLogger(toError(failed));
      expect(logged).toContain("aborted due to timeout");
      expect(logged).toContain("403");
      expect(logged).not.toContain("ZZMARKER");
      expect(toError(failed).cause).toMatchObject({ name: "TimeoutError" });
    });

    it("an error met twice, or pointing back at itself, is stripped each time", async () => {
      const { toError } = await import("../logger");
      const inner = await providerError(moderationBlock);
      const outer = Object.assign(new Error("both", { cause: inner }), {
        errors: [inner],
      });
      expect(await viaRootLogger(outer)).not.toContain("ZZMARKER");
      const safe = toError(outer) as Error & { errors: Error[] };
      expect(safe.errors[0]).toBe(safe.cause);
      expect(safe.errors[0]).not.toHaveProperty("error");

      const loop = await providerError(moderationBlock);
      Object.assign(loop, { cause: new Error("under", { cause: loop }) });
      const looped = toError(loop) as Error & { cause: Error };
      expect(looped.cause.cause).toBe(looped);
      expect(looped).not.toHaveProperty("error");
    });

    it("an APIError whose message is the JSON body gets a fixed message", async () => {
      const { toError } = await import("../logger");
      const err = await providerError({
        metadata: { flagged_input: "ZZMARKER-input" },
      });
      expect(err.message).toContain("ZZMARKER-input"); // control
      const out = await viaRootLogger(err);
      expect(out).not.toContain("ZZMARKER");
      expect(JSON.parse(out).message).toBe(
        "403 provider error (body withheld)",
      );
      const safe = toError(err);
      expect(JSON.stringify([safe.message, safe.stack])).not.toContain(
        "ZZMARKER",
      );
    });

    it("an InStreamError drops its payload", async () => {
      const { InStreamError } = await import("../ai-failure");
      const err = new InStreamError({
        error: { message: "ZZMARKER-stream", flagged_input: "ZZMARKER-input" },
      });
      const out = await viaRootLogger(err);
      expect(out).not.toContain("ZZMARKER");
      expect(JSON.parse(out).message).toBe("OpenRouter in-stream error");
    });

    it("an ordinary error is unchanged", async () => {
      const { toError } = await import("../logger");
      const plain = Object.assign(new Error("ordinary failure"), {
        code: "E_X",
      });
      expect(toError(plain)).toBe(plain);
      const parsed = JSON.parse(await viaRootLogger(plain));
      expect(parsed.message).toBe("ordinary failure");
      expect(parsed.code).toBe("E_X");
    });
  });

  describe("errorHandlerLogLevel", () => {
    it("logs client errors at warn (no Sentry) and server errors at error", async () => {
      const { errorHandlerLogLevel } = await import("../logger");
      // body-parser's errors are http-errors: a 4xx with expose: true.
      expect(errorHandlerLogLevel(400, { expose: true })).toBe("warn");
      expect(errorHandlerLogLevel(413, { expose: true })).toBe("warn");
      expect(errorHandlerLogLevel(499, { expose: true })).toBe("warn");
      expect(errorHandlerLogLevel(500, { expose: false })).toBe("error");
      expect(errorHandlerLogLevel(503, {})).toBe("error");
    });

    it("keeps an upstream 4xx at error: a provider 401 or 429 is our fault, not the client's", async () => {
      const { errorHandlerLogLevel } = await import("../logger");
      // An SDK APIError carries status but no expose flag.
      expect(errorHandlerLogLevel(401, { status: 401 })).toBe("error");
      expect(errorHandlerLogLevel(429, {})).toBe("error");
      expect(errorHandlerLogLevel(400, null)).toBe("error");
    });
  });
});
