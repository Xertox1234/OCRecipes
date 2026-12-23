import { describe, it, expect, vi, beforeEach } from "vitest";
import { storage } from "../../storage";
import { sendRecipeReportEmail, sendRecipeReportSummaryEmail } from "../email";
import { verifyRecipeReviewToken } from "../../lib/recipe-review-token";
import {
  alertRecipeReport,
  sendRecipeReportSummary,
} from "../recipe-report-alerts";

vi.mock("../../storage", () => ({
  storage: {
    getUnalertedRecipeReports: vi.fn(),
    markRecipeReportsAlerted: vi.fn(),
  },
}));
vi.mock("../email", () => ({
  sendRecipeReportEmail: vi.fn(),
  sendRecipeReportSummaryEmail: vi.fn(),
}));

const soup = { id: 41, recipeId: 7, title: "Soup", reason: "unsafe" } as const;

describe("recipe report alerts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sendRecipeReportEmail).mockResolvedValue(true);
    vi.mocked(sendRecipeReportSummaryEmail).mockResolvedValue(true);
    vi.mocked(storage.markRecipeReportsAlerted).mockResolvedValue(undefined);
  });

  describe("a new report", () => {
    it("is emailed with a link for that recipe, then marked", async () => {
      await alertRecipeReport(soup);
      const sent = vi.mocked(sendRecipeReportEmail).mock.calls[0][0];
      expect(sent).toMatchObject({
        recipeId: 7,
        title: "Soup",
        reason: "unsafe",
      });
      expect(verifyRecipeReviewToken(sent.reviewToken)).toBe(7);
      expect(storage.markRecipeReportsAlerted).toHaveBeenCalledWith([41]);
    });

    it("stays unmarked when no email went out, so the summary has it", async () => {
      vi.mocked(sendRecipeReportEmail).mockResolvedValue(false);
      await alertRecipeReport(soup);
      expect(storage.markRecipeReportsAlerted).not.toHaveBeenCalled();
    });
  });

  describe("the hourly summary", () => {
    const pending = [
      soup,
      { id: 42, recipeId: 9, title: "Pie", reason: "other" },
      { id: 43, recipeId: 7, title: "Soup", reason: "unsafe" },
      { id: 44, recipeId: 7, title: "Soup", reason: "copied" },
    ] as const;

    it("covers each waiting report once, one entry per recipe, then marks them", async () => {
      vi.mocked(storage.getUnalertedRecipeReports).mockResolvedValue([
        ...pending,
      ]);
      await sendRecipeReportSummary();

      expect(sendRecipeReportSummaryEmail).toHaveBeenCalledTimes(1);
      const recipes = vi.mocked(sendRecipeReportSummaryEmail).mock.calls[0][0];
      expect(recipes).toEqual([
        {
          recipeId: 7,
          title: "Soup",
          reports: [
            { reason: "unsafe", count: 2 },
            { reason: "copied", count: 1 },
          ],
          reviewToken: expect.any(String),
        },
        {
          recipeId: 9,
          title: "Pie",
          reports: [{ reason: "other", count: 1 }],
          reviewToken: expect.any(String),
        },
      ]);
      expect(
        recipes.map((r) => verifyRecipeReviewToken(r.reviewToken)),
      ).toEqual([7, 9]);
      expect(storage.markRecipeReportsAlerted).toHaveBeenCalledWith([
        41, 42, 43, 44,
      ]);
    });

    it("leaves the last 10 minutes to the single alerts", async () => {
      vi.mocked(storage.getUnalertedRecipeReports).mockResolvedValue([]);
      const before = Date.now();
      await sendRecipeReportSummary();
      const cutoff = vi.mocked(storage.getUnalertedRecipeReports).mock
        .calls[0][0];
      const age = before - cutoff.getTime();
      expect(age).toBeGreaterThan(10 * 60_000 - 5_000);
      expect(age).toBeLessThanOrEqual(10 * 60_000);
    });

    it("sends nothing when nothing is waiting", async () => {
      vi.mocked(storage.getUnalertedRecipeReports).mockResolvedValue([]);
      await sendRecipeReportSummary();
      expect(sendRecipeReportSummaryEmail).not.toHaveBeenCalled();
    });

    it("keeps them waiting after a failed send, and the next run retries", async () => {
      vi.mocked(storage.getUnalertedRecipeReports).mockResolvedValue([
        ...pending,
      ]);
      vi.mocked(sendRecipeReportSummaryEmail).mockResolvedValueOnce(false);
      await sendRecipeReportSummary();
      expect(storage.markRecipeReportsAlerted).not.toHaveBeenCalled();
      await sendRecipeReportSummary();
      expect(storage.markRecipeReportsAlerted).toHaveBeenCalledTimes(1);
    });
  });
});
