import { describe, it, expect, vi, beforeEach } from "vitest";

import { recordUserLine } from "../voice-record";
import type { VoiceSession } from "../voice-session";

const mockStorage = vi.hoisted(() => ({ createChatMessage: vi.fn() }));
vi.mock("../../../storage", () => ({ storage: mockStorage }));

const session = { userId: "u1", conversationId: 5 } as VoiceSession;

describe("recordUserLine", () => {
  beforeEach(() => vi.clearAllMocks());

  it("stores the spoken line as a user message marked voice", async () => {
    mockStorage.createChatMessage.mockResolvedValue({ id: 1 });
    await recordUserLine(session, "What's a good snack?");
    expect(mockStorage.createChatMessage).toHaveBeenCalledWith(
      5,
      "u1",
      "user",
      "What's a good snack?",
      { voice: true },
    );
  });
});
