import { transcribeAudio } from "../voice-transcription";

import { logAiSend } from "../../lib/ai-send-log";
import { getOpenAI } from "../../lib/openai";

vi.mock("../../lib/ai-send-log", () => ({ logAiSend: vi.fn() }));
// Mock the openai module
vi.mock("../../lib/openai", () => {
  const client = {
    audio: {
      transcriptions: {
        create: vi.fn(),
      },
    },
  };
  return {
    getOpenAI: () => client,
    OPENAI_TIMEOUT_HEAVY_MS: 60_000,
  };
});

// Mock the openai 'toFile' helper
vi.mock("openai", () => ({
  toFile: vi.fn().mockResolvedValue({ name: "audio.m4a" }),
}));

const mockTranscribe = vi.mocked(getOpenAI().audio.transcriptions.create);

describe("Voice Transcription", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("transcribeAudio", () => {
    it("is logged before the audio leaves, also when it fails", async () => {
      mockTranscribe.mockImplementation(() => {
        expect(logAiSend).toHaveBeenCalledExactlyOnceWith("transcription", [
          "openai",
        ]);
        throw new Error("offline");
      });
      await expect(transcribeAudio(Buffer.from("x"))).rejects.toThrow(
        "offline",
      );
      expect(mockTranscribe).toHaveBeenCalledTimes(1);
    });

    it("returns transcribed text from Whisper API", async () => {
      mockTranscribe.mockResolvedValue({
        text: "I had two eggs and toast for breakfast",
      } as any);

      const buffer = Buffer.from("fake audio data");
      const result = await transcribeAudio(buffer);

      expect(result).toBe("I had two eggs and toast for breakfast");
    });

    it("calls Whisper with correct parameters", async () => {
      mockTranscribe.mockResolvedValue({ text: "some text" } as any);

      const buffer = Buffer.from("fake audio");
      await transcribeAudio(buffer, "recording.m4a");

      expect(mockTranscribe).toHaveBeenCalledWith(
        expect.objectContaining({
          model: "whisper-1",
          language: "en",
        }),
        expect.objectContaining({ timeout: 60_000 }),
      );
    });

    it("uses default filename when not provided", async () => {
      mockTranscribe.mockResolvedValue({ text: "test" } as any);

      const buffer = Buffer.from("fake audio");
      await transcribeAudio(buffer);

      expect(mockTranscribe).toHaveBeenCalled();
    });

    it("propagates API errors", async () => {
      mockTranscribe.mockRejectedValue(new Error("API rate limited"));

      const buffer = Buffer.from("fake audio");
      await expect(transcribeAudio(buffer)).rejects.toThrow(
        "Voice transcription failed: API rate limited",
      );
    });

    it("keeps the original API error as the cause", async () => {
      const apiError = new Error("API rate limited");
      mockTranscribe.mockRejectedValue(apiError);

      const err = await transcribeAudio(Buffer.from("fake audio")).catch(
        (e: unknown) => e,
      );
      expect((err as Error).cause).toBe(apiError);
    });

    it("throws on empty transcription response", async () => {
      mockTranscribe.mockResolvedValue({ text: "" } as any);

      const buffer = Buffer.from("silence");
      await expect(transcribeAudio(buffer)).rejects.toThrow(
        "Voice transcription returned empty result",
      );
    });
  });
});
