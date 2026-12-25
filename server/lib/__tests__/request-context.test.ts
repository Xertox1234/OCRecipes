// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import {
  getRequestContext,
  requestContextMiddleware,
  setAiTurn,
  type RequestContext,
} from "../request-context";

/** The context a request with this id runs in. */
function contextOf(id: string): RequestContext | undefined {
  let seen: RequestContext | undefined;
  requestContextMiddleware(
    { id } as unknown as Request,
    { setHeader: vi.fn() } as unknown as Response,
    () => {
      seen = getRequestContext();
    },
  );
  return seen;
}

describe("the id the AI-send log groups by", () => {
  it("is the server's own, because the caller can choose the request id", () => {
    const first = contextOf("same-id");
    const second = contextOf("same-id");
    expect(first?.requestId).toBe("same-id");
    expect(first?.aiEventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(second?.aiEventId).not.toBe(first?.aiEventId);
  });
});

it("setAiTurn does nothing outside a request", () => {
  expect(() => setAiTurn("coach")).not.toThrow();
});
