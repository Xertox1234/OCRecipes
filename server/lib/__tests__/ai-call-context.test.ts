// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  getAiCallContext,
  openTurnAiCallContext,
  runGeneratorInAiCallContext,
  withAiCallContext,
} from "../ai-call-context";
import type { AiCallContext } from "../ai-call-context";

const ctx = (): AiCallContext => ({
  overrides: {},
  fallback: "off",
  calls: [],
});

describe("ai call context", () => {
  it("is undefined outside a context", () => {
    expect(getAiCallContext()).toBeUndefined();
  });

  it("is visible across awaits and inside async generators consumed in the context", async () => {
    const c = ctx();
    async function* gen() {
      await Promise.resolve();
      yield getAiCallContext();
    }
    await withAiCallContext(c, async () => {
      await new Promise((r) => setTimeout(r, 1));
      expect(getAiCallContext()).toBe(c);
      for await (const seen of gen()) expect(seen).toBe(c);
    });
    expect(getAiCallContext()).toBeUndefined();
  });

  it("isolates concurrent contexts", async () => {
    const a = ctx();
    const b = ctx();
    const seen = await Promise.all([
      withAiCallContext(a, async () => {
        await new Promise((r) => setTimeout(r, 5));
        return getAiCallContext();
      }),
      withAiCallContext(b, async () => getAiCallContext()),
    ]);
    expect(seen[0]).toBe(a);
    expect(seen[1]).toBe(b);
  });

  it("a production turn context only records: no overrides, fallback on, no forceBackup", () => {
    const c = openTurnAiCallContext("req-1");
    expect(c).toEqual({
      requestId: "req-1",
      overrides: {},
      fallback: "on",
      calls: [],
    });
    expect(c.forceBackup).toBeUndefined();
  });

  it("runGeneratorInAiCallContext: every step sees the context even when the consumer is outside it", async () => {
    const c = ctx();
    const seen: (AiCallContext | undefined)[] = [];
    async function* turn() {
      seen.push(getAiCallContext());
      yield 1;
      await new Promise((r) => setTimeout(r, 1));
      seen.push(getAiCallContext()); // after the first yield
      yield 2;
      seen.push(getAiCallContext());
    }
    const out: number[] = [];
    for await (const v of runGeneratorInAiCallContext(c, turn())) out.push(v);
    expect(out).toEqual([1, 2]);
    expect(seen).toEqual([c, c, c]);
    expect(getAiCallContext()).toBeUndefined();
  });

  it("runGeneratorInAiCallContext: an early break closes the inner generator inside the context", async () => {
    const c = ctx();
    let cleanupCtx: AiCallContext | undefined | "not run" = "not run";
    async function* turn() {
      try {
        yield 1;
        yield 2;
      } finally {
        cleanupCtx = getAiCallContext();
      }
    }
    for await (const _ of runGeneratorInAiCallContext(c, turn())) break;
    expect(cleanupCtx).toBe(c);
  });

  it("runGeneratorInAiCallContext: an inner error reaches the consumer", async () => {
    async function* turn(): AsyncGenerator<number> {
      yield 1;
      throw new Error("boom");
    }
    const run = async () => {
      for await (const _ of runGeneratorInAiCallContext(ctx(), turn()));
    };
    await expect(run()).rejects.toThrow("boom");
  });
});
