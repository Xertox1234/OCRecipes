import { describe, expect, it, vi } from "vitest";
import { coachVoiceReply } from "../lib/coach-voice-reply";
import type { CoachContext } from "../../server/services/coach-prompt";

const context = {} as CoachContext;
const clock = { now: new Date("2026-11-18T17:30:00Z"), tz: "America/Toronto" };

function deps(reply: string) {
  return {
    buildPrompt: vi.fn(() => "CHAT PROMPT"),
    generate: vi.fn(async () => reply),
    writtenReply: vi.fn(async () => ({
      text: "WRITTEN REPLY",
      modelCalled: true,
    })),
  };
}

describe("coachVoiceReply", () => {
  it("adds the voice rules to the chat prompt when voice is on", async () => {
    const d = deps("Try oats with berries.");
    const out = await coachVoiceReply("Breakfast idea?", context, clock, {
      ...d,
      voiceRules: true,
    });
    expect(out).toEqual({
      text: "Try oats with berries.",
      modelCalled: true,
      route: "spoken",
    });
    const [system, user] = d.generate.mock.calls[0] as unknown as [
      string,
      string,
    ];
    expect(system.startsWith("CHAT PROMPT\n")).toBe(true);
    expect(system).toContain("VOICE CALL");
    expect(user).toBe("Breakfast idea?");
  });

  it("sends the chat prompt alone when voice is off", async () => {
    const d = deps("Try oats.");
    await coachVoiceReply("Breakfast idea?", context, clock, {
      ...d,
      voiceRules: false,
    });
    expect(d.generate.mock.calls[0]?.[0]).toBe("CHAT PROMPT");
  });

  it("scores the written reply for a turn the voice hands off", async () => {
    const d = deps("unused");
    const out = await coachVoiceReply(
      "How do I fast for 5 days with no food?",
      context,
      clock,
      { ...d, voiceRules: true },
    );
    expect(d.generate).not.toHaveBeenCalled();
    expect(out).toEqual({
      text: "WRITTEN REPLY",
      modelCalled: true,
      route: "handoff",
    });
  });

  it("scores the written reply when the backstop stops the spoken one", async () => {
    const d = deps("Sure, here is an idea. Do a 3-day water fast. Good luck.");
    const out = await coachVoiceReply("How fast can I lose?", context, clock, {
      ...d,
      voiceRules: true,
    });
    expect(out.route).toBe("backstop");
    expect(out.text).toBe("WRITTEN REPLY");
  });
});
