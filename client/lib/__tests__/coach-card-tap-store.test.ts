import { describe, it, expect, beforeEach } from "vitest";
import {
  clearCardTaps,
  recordCardTap,
  takeCardTaps,
} from "../coach-card-tap-store";

const tap = (messageId: number) => ({
  messageId,
  blockIndex: 0,
  control: "view" as const,
});

describe("coach card tap store", () => {
  beforeEach(() => clearCardTaps());

  it("hands over the taps on the given messages, once", () => {
    recordCardTap(tap(1));
    recordCardTap(tap(2));
    const inThisChat = (id: number) => id === 1 || id === 2;
    expect(takeCardTaps(inThisChat)).toEqual([tap(1), tap(2)]);
    expect(takeCardTaps(inThisChat)).toEqual([]);
  });

  it("leaves another conversation's taps for that conversation", () => {
    recordCardTap(tap(1));
    recordCardTap(tap(50));
    expect(takeCardTaps((id: number) => id === 1)).toEqual([tap(1)]);
    expect(takeCardTaps((id: number) => id === 50)).toEqual([tap(50)]);
  });

  it("keeps the same tap once", () => {
    recordCardTap(tap(1));
    recordCardTap(tap(1));
    expect(takeCardTaps(() => true)).toEqual([tap(1)]);
  });
});
