import { describe, it, expect, vi, beforeEach } from "vitest";
import { storage } from "../../../storage";
import { enrichWriteCardBlocks } from "../enrich";
import {
  WRITE_CARD_KINDS,
  writeCardBlockSchema,
  type WriteCardKind,
} from "@shared/schemas/coach-write-cards";
import type { CoachWriteCardSavedRefs } from "@shared/schema";
import {
  createMockChatMessage,
  createMockCoachWriteCard,
} from "../../../__tests__/factories";

vi.mock("../../../storage", () => ({
  storage: { getWriteCardsByIds: vi.fn() },
}));

const CARD_ID = "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const foodPayload = {
  items: [
    {
      name: "large egg",
      unitLabel: "egg",
      perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
      count: 2,
      source: "lookup" as const,
    },
  ],
  mealType: "breakfast" as const,
  day: "today" as const,
};

const messageWithCard = () =>
  createMockChatMessage({
    role: "assistant",
    metadata: {
      blocks: [
        {
          type: "write_card",
          cardId: CARD_ID,
          kind: "food",
          payload: foodPayload,
          status: "saved",
          loggedAtOnce: true,
        },
      ],
    },
  });

const blockOf = (m: Awaited<ReturnType<typeof enrichWriteCardBlocks>>) =>
  (m[0].metadata as { blocks: Record<string, unknown>[] }).blocks[0];

// Coach roadmap T2: a reopened chat offers Undo on a log applied at once
// only while the server would still take it.
describe("enrichWriteCardBlocks and logs applied at once", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the mark while Undo is open", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      createMockCoachWriteCard({
        id: CARD_ID,
        kind: "food",
        payload: foodPayload,
        status: "saved",
        savedAt: new Date(Date.now() - 60_000),
        savedRefs: { scannedItemIds: [9], loggedAtOnce: true },
      }),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks([messageWithCard()], "user-42"),
    );
    expect(block.loggedAtOnce).toBe(true);
    expect(block.status).toBe("saved");
  });

  it("drops it once Undo has closed", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      createMockCoachWriteCard({
        id: CARD_ID,
        kind: "food",
        payload: foodPayload,
        status: "saved",
        savedAt: new Date(Date.now() - 10 * 60_000),
        savedRefs: { scannedItemIds: [9], loggedAtOnce: true },
      }),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks([messageWithCard()], "user-42"),
    );
    expect(block).not.toHaveProperty("loggedAtOnce");
    expect(block.status).toBe("saved");
  });

  it("drops it once the log was undone (the card is live again)", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      createMockCoachWriteCard({
        id: CARD_ID,
        kind: "food",
        payload: foodPayload,
        status: "live",
      }),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks([messageWithCard()], "user-42"),
    );
    expect(block).not.toHaveProperty("loggedAtOnce");
    expect(block.status).toBe("live");
  });
});

describe("enrichWriteCardBlocks and a log that was taken back", () => {
  it.each([
    ["live", { takenBack: true }, true],
    ["expired", { takenBack: true }, true],
    ["replaced", { takenBack: true }, true],
    ["saved", { scannedItemIds: [9], takenBack: false }, false],
    ["live", null, undefined],
    ["saved", { scannedItemIds: [9] }, undefined],
  ] as const)("a %s card with %j says %s", async (status, savedRefs, says) => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      createMockCoachWriteCard({
        id: CARD_ID,
        kind: "food",
        payload: foodPayload,
        status,
        savedAt: status === "saved" ? new Date() : null,
        savedRefs: savedRefs as CoachWriteCardSavedRefs | null,
      }),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks([messageWithCard()], "user-42"),
    );
    expect(block.takenBack).toBe(says);
    // The app reads it through this.
    expect(writeCardBlockSchema.parse(block).takenBack).toBe(says);
  });
});

// Coach voice (V3): a card saved by the user's spoken yes says so.
describe("enrichWriteCardBlocks and a card saved by voice", () => {
  beforeEach(() => vi.clearAllMocks());

  const savedFood = (savedRefs: CoachWriteCardSavedRefs) =>
    createMockCoachWriteCard({
      id: CARD_ID,
      kind: "food",
      payload: foodPayload,
      status: "saved",
      savedAt: new Date(Date.now() - 60_000),
      savedRefs,
    });

  it("marks the block savedBy voice, beside its receipt", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      savedFood({ scannedItemIds: [9], savedBy: "voice" }),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks([messageWithCard()], "user-42"),
    );
    expect(block.savedBy).toBe("voice");
    expect(block.receipt).toEqual(expect.any(String));
    expect(writeCardBlockSchema.safeParse(block).success).toBe(true);
  });

  it("leaves a tapped save unmarked", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      savedFood({ scannedItemIds: [9] }),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks([messageWithCard()], "user-42"),
    );
    expect(block).not.toHaveProperty("savedBy");
  });
});

// Audit 2026-11-24, L107: a food card stops offering Save once the day it
// was shown is over in the user's timezone. The app already locks an
// expired card, so this needs no app update.
describe("enrichWriteCardBlocks and a card from an earlier day", () => {
  beforeEach(() => vi.clearAllMocks());

  const liveCard = (createdAt: Date, kind: WriteCardKind = "food") =>
    createMockCoachWriteCard({
      id: CARD_ID,
      kind,
      payload: foodPayload,
      status: "live",
      createdAt,
    });
  const yesterday = () => new Date(Date.now() - 36 * 3600_000);

  it("serves a live food card from an earlier day as expired", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      liveCard(yesterday()),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks(
        [messageWithCard()],
        "user-42",
        async () => "UTC",
      ),
    );
    expect(block.status).toBe("expired");
  });

  it("leaves a food card shown today live", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      liveCard(new Date()),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks(
        [messageWithCard()],
        "user-42",
        async () => "UTC",
      ),
    );
    expect(block.status).toBe("live");
  });

  it("leaves it live when the user's timezone is not known", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      liveCard(yesterday()),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks(
        [messageWithCard()],
        "user-42",
        async () => null,
      ),
    );
    expect(block.status).toBe("live");
  });

  // Coach v2 Phase 4, step 7: every kind closes, not only food.
  it.each(WRITE_CARD_KINDS)("closes a live %s card too", async (kind) => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      liveCard(yesterday(), kind),
    ]);
    const block = blockOf(
      await enrichWriteCardBlocks(
        [messageWithCard()],
        "user-42",
        async () => "UTC",
      ),
    );
    expect(block.status).toBe("expired");
  });

  it("leaves a saved card saved, and does not look up the timezone", async () => {
    vi.mocked(storage.getWriteCardsByIds).mockResolvedValue([
      { ...liveCard(yesterday()), status: "saved", savedAt: yesterday() },
    ]);
    const resolveTz = vi.fn(async () => "UTC");
    const block = blockOf(
      await enrichWriteCardBlocks([messageWithCard()], "user-42", resolveTz),
    );
    expect(block.status).toBe("saved");
    expect(resolveTz).not.toHaveBeenCalled();
  });
});
