// server/services/__tests__/day-progress-request.test.ts
import { describe, it, expect } from "vitest";
import { readLayoutRequest } from "../day-progress-request";

describe("readLayoutRequest", () => {
  it("returns the window and pieces, dropping extra keys", () => {
    expect(
      readLayoutRequest({
        type: "layout",
        window: "7d",
        pieces: [{ piece: "headline", figure: "days_logged" }],
        extra: 1,
      }),
    ).toEqual({
      window: "7d",
      pieces: [{ piece: "headline", figure: "days_logged" }],
    });
  });

  it("keeps the title and nested items", () => {
    const request = readLayoutRequest({
      type: "layout",
      title: "My week",
      window: "today",
      pieces: [
        {
          piece: "pair",
          items: [
            { piece: "ring", figure: "calories_vs_goal", label: "Calories" },
            { piece: "note", figure: "best_day" },
          ],
        },
        { piece: "stat_row", figures: ["calories_avg", "protein_avg"] },
      ],
    });
    expect(request?.title).toBe("My week");
    expect(request?.pieces).toHaveLength(2);
    expect(request?.pieces[0].items).toHaveLength(2);
    expect(request?.pieces[1].figures).toEqual(["calories_avg", "protein_avg"]);
  });

  it("drops one malformed piece and keeps the good one", () => {
    expect(
      readLayoutRequest({
        type: "layout",
        window: "7d",
        pieces: [{ piece: 5 }, { piece: "headline", figure: "days_logged" }],
      }),
    ).toEqual({
      window: "7d",
      pieces: [{ piece: "headline", figure: "days_logged" }],
    });
  });

  it("keeps stat_row items written as bare figure and label", () => {
    const request = readLayoutRequest({
      type: "layout",
      window: "7d",
      pieces: [
        {
          piece: "stat_row",
          items: [
            { figure: "calories_avg", label: "Calories" },
            { figure: "protein_avg" },
            { figure: 7 },
          ],
        },
      ],
    });
    expect(request?.pieces).toEqual([
      {
        piece: "stat_row",
        items: [
          { figure: "calories_avg", label: "Calories" },
          { figure: "protein_avg" },
        ],
      },
    ]);
  });

  it("treats a null title or label as missing", () => {
    expect(
      readLayoutRequest({
        type: "layout",
        title: null,
        window: "7d",
        pieces: [
          { piece: "headline", figure: "days_logged", label: null },
          {
            piece: "stat_row",
            items: [{ figure: "calories_avg", label: null }],
          },
        ],
      }),
    ).toEqual({
      window: "7d",
      pieces: [
        { piece: "headline", figure: "days_logged" },
        { piece: "stat_row", items: [{ figure: "calories_avg" }] },
      ],
    });
  });

  it("returns nothing when every piece is malformed", () => {
    expect(
      readLayoutRequest({
        type: "layout",
        window: "7d",
        pieces: [{ piece: 5 }, "headline", null, { figure: "days_logged" }],
      }),
    ).toBeUndefined();
  });

  it("rejects a window outside the four", () => {
    expect(
      readLayoutRequest({
        type: "layout",
        window: "30d",
        pieces: [{ piece: "headline", figure: "days_logged" }],
      }),
    ).toBeUndefined();
  });

  it("rejects empty pieces and other types", () => {
    expect(
      readLayoutRequest({ type: "layout", window: "7d", pieces: [] }),
    ).toBeUndefined();
    expect(
      readLayoutRequest({
        type: "week_progress",
        window: "7d",
        pieces: [{ piece: "headline" }],
      }),
    ).toBeUndefined();
  });
});
