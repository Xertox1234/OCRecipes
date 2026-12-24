import { describe, it, expect } from "vitest";
import { WRITE_CARD_KINDS } from "@shared/schemas/coach-write-cards";
import { createMockCoachWriteCard } from "../../../__tests__/factories";
import type { WriteCardTx } from "../../../storage/coach-write-cards";
import { closeIfDayOver } from "../day-over";
import { performWriteCardSave } from "../index";

const CREATED = new Date("2026-12-23T23:50:00Z");
const NEXT_DAY = new Date("2026-12-24T00:05:00Z");

describe("a write card once its day is over", () => {
  it.each(WRITE_CARD_KINDS)("a %s card can't be saved", async (kind) => {
    const card = createMockCoachWriteCard({
      kind,
      status: "live",
      createdAt: CREATED,
    });
    // No database: the refusal comes before the kind's own save.
    await expect(
      performWriteCardSave(
        {} as WriteCardTx,
        card,
        {},
        { userId: card.userId, tz: "UTC", now: NEXT_DAY },
      ),
    ).rejects.toThrow(/earlier day/);
  });

  it("closes a live card, by the user's own midnight", () => {
    const card = createMockCoachWriteCard({
      kind: "goals",
      status: "live",
      createdAt: CREATED,
    });
    expect(closeIfDayOver(card, "UTC", NEXT_DAY).status).toBe("expired");
    // Still the afternoon of the 23rd there.
    expect(closeIfDayOver(card, "America/Los_Angeles", NEXT_DAY)).toBe(card);
  });

  it.each(["saved", "replaced", "expired"] as const)(
    "leaves a %s card as it is",
    (status) => {
      const card = createMockCoachWriteCard({ status, createdAt: CREATED });
      expect(closeIfDayOver(card, "UTC", NEXT_DAY)).toBe(card);
    },
  );
});
