import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { dayNotesResponseSchema } from "@shared/schemas/day-notes";
import { AI_SHARING_VERSION } from "@shared/lib/ai-sharing";
import { expectResponseToMatch } from "../../../test/utils/expect-response-schema";
import { storage } from "../../storage";
import { register } from "../coach-day-notes";

vi.mock("../../storage", () => ({
  storage: {
    getDayNotes: vi.fn(),
    areCoachNotesPaused: vi.fn(),
    getAiSharingStatus: vi.fn(),
    setDayNotesEnabled: vi.fn(),
    forgetDayNote: vi.fn(),
    forgetDayNotes: vi.fn(),
  },
}));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

const app = express();
app.use(express.json());
register(app);
const PATH = "/api/coach/day-notes";
const NOTES = [{ day: "2026-12-23", text: "You liked the lemon soup." }];
const allowed = {
  allowed: true,
  answered: true,
  version: AI_SHARING_VERSION,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(storage.getDayNotes).mockResolvedValue({
    enabled: true,
    notes: NOTES,
  });
  vi.mocked(storage.areCoachNotesPaused).mockResolvedValue(false);
  vi.mocked(storage.getAiSharingStatus).mockResolvedValue(allowed);
});

describe("GET /api/coach/day-notes", () => {
  it("returns the caller's switch and notes", async () => {
    const res = await request(app).get(PATH);
    expect(res.status).toBe(200);
    expect(expectResponseToMatch(res.body, dayNotesResponseSchema)).toEqual({
      enabled: true,
      waitingFor: null,
      notes: NOTES,
    });
    expect(storage.getDayNotes).toHaveBeenCalledWith("1");
  });

  it("still shows the notes without the health-data consent", async () => {
    vi.mocked(storage.areCoachNotesPaused).mockResolvedValue(true);
    const res = await request(app).get(PATH);
    expect(res.body).toMatchObject({ waitingFor: "health", notes: NOTES });
  });

  it("still shows the notes without the AI permission", async () => {
    vi.mocked(storage.getAiSharingStatus).mockResolvedValue({
      ...allowed,
      allowed: false,
    });
    const res = await request(app).get(PATH);
    expect(res.body).toMatchObject({ waitingFor: "ai", notes: NOTES });
  });
});

describe("PUT /api/coach/day-notes", () => {
  it.each([true, false])("sets the switch to %s", async (enabled) => {
    vi.mocked(storage.setDayNotesEnabled).mockResolvedValue(true);
    const res = await request(app)
      .put(PATH)
      .set("X-Timezone", "America/Phoenix")
      .send({ enabled });
    expect(res.status).toBe(204);
    expect(storage.setDayNotesEnabled).toHaveBeenCalledWith("1", enabled, {
      tz: "America/Phoenix",
      now: expect.any(Date),
    });
  });

  it("answers 404 for a user without a profile", async () => {
    vi.mocked(storage.setDayNotesEnabled).mockResolvedValue(false);
    const res = await request(app).put(PATH).send({ enabled: false });
    expect(res.status).toBe(404);
  });

  it.each([{}, { enabled: "yes" }, { enabled: true, userId: "2" }])(
    "refuses %j",
    async (body) => {
      const res = await request(app).put(PATH).send(body);
      expect(res.status).toBe(400);
      expect(storage.setDayNotesEnabled).not.toHaveBeenCalled();
    },
  );
});

describe("DELETE /api/coach/day-notes", () => {
  it("forgets all of the caller's days", async () => {
    const res = await request(app).delete(PATH);
    expect(res.status).toBe(204);
    expect(storage.forgetDayNotes).toHaveBeenCalledWith("1");
  });

  it("forgets one day", async () => {
    vi.mocked(storage.forgetDayNote).mockResolvedValue(true);
    const res = await request(app).delete(`${PATH}/2026-12-23`);
    expect(res.status).toBe(204);
    expect(storage.forgetDayNote).toHaveBeenCalledWith("1", "2026-12-23");
    expect(storage.forgetDayNotes).not.toHaveBeenCalled();
  });

  it("answers 404 for a day without a note", async () => {
    vi.mocked(storage.forgetDayNote).mockResolvedValue(false);
    const res = await request(app).delete(`${PATH}/2026-12-23`);
    expect(res.status).toBe(404);
  });

  it.each(["2026-13-01", "yesterday", "2026-02-30"])(
    "refuses the day %s",
    async (day) => {
      const res = await request(app).delete(`${PATH}/${day}`);
      expect(res.status).toBe(400);
      expect(storage.forgetDayNote).not.toHaveBeenCalled();
    },
  );
});
