// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { renderComponent } from "../../../../../test/utils/render-component";
import { reactProps } from "../../../../../test/utils/react-props";
import LayoutPanel from "../LayoutPanel";
import { pieceSummary } from "../layout-panel-utils";
import type { LayoutPanelBlock } from "@shared/schemas/coach-blocks";

// The spec's week example: "How did my week go?"
const weekBlock: LayoutPanelBlock = {
  type: "layout_panel",
  title: "Your week",
  window: "7d",
  endDate: "2026-12-07",
  pieces: [
    {
      piece: "headline",
      figure: "days_logged",
      label: "Days logged",
      value: { kind: "count", value: 5, of: 7 },
    },
    {
      piece: "pair",
      items: [
        {
          piece: "ring",
          figure: "protein_vs_goal",
          label: "Protein",
          value: { kind: "ratio", value: 82, goal: 100, unit: "g" },
        },
        {
          piece: "ring",
          figure: "calories_vs_goal",
          label: "Calories",
          value: { kind: "ratio", value: 1920, goal: 2000, unit: "kcal" },
        },
      ],
    },
    {
      piece: "trend",
      figure: "protein_by_day",
      label: "Protein by day",
      value: {
        kind: "series",
        startDate: "2026-12-01",
        points: [100, 120, 160, 140, 130, null, null],
      },
    },
    {
      piece: "trend",
      figure: "calories_by_day",
      label: "Calories by day",
      value: {
        kind: "series",
        startDate: "2026-12-01",
        points: [1800, 2000, 2100, 2400, 1900, null, null],
      },
    },
    {
      piece: "note",
      figure: "best_day",
      label: "Best day",
      value: { kind: "days", dates: ["2026-12-03"], basis: "protein_met" },
    },
    {
      piece: "note",
      figure: "missed_days",
      label: "Not logged",
      value: { kind: "days", dates: ["2026-12-05", "2026-12-06"] },
    },
  ],
};

describe("LayoutPanel", () => {
  it("shows the title, the headline and the snapshot caption", () => {
    renderComponent(<LayoutPanel block={weekBlock} />);
    expect(screen.getByText("Your week")).toBeTruthy();
    expect(screen.getByText("5 of 7 days logged")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    expect(screen.getByText("Best day: Thursday")).toBeTruthy();
    expect(screen.getByText("Not logged: Saturday, Sunday")).toBeTruthy();
  });

  it("is one screen-reader stop per piece, labelled with its summary", () => {
    renderComponent(<LayoutPanel block={weekBlock} />);
    const pieces = screen.getAllByTestId("layout-panel-piece");
    expect(pieces).toHaveLength(weekBlock.pieces.length);
    pieces.forEach((el, i) => {
      expect(reactProps(el).accessible).toBe(true);
      expect(el.getAttribute("aria-label")).toBe(
        pieceSummary(weekBlock.pieces[i], weekBlock.window),
      );
    });
    // The panel itself is not one stop, or it would swallow the pieces.
    const panel = screen.getByTestId("layout-panel");
    expect(reactProps(panel).accessible).toBeUndefined();
    expect(panel.getAttribute("aria-label")).toBeNull();
  });

  it("hides no text under an aria-hidden ancestor", () => {
    const { container } = renderComponent(<LayoutPanel block={weekBlock} />);
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
    for (const text of [
      "Your week",
      "5 of 7 days logged",
      "As of the Coach's reply",
    ]) {
      expect(screen.getByText(text).closest('[aria-hidden="true"]')).toBeNull();
    }
  });

  it("draws both halves of a pair, side by side", () => {
    renderComponent(<LayoutPanel block={weekBlock} />);
    expect(screen.getByText("82%")).toBeTruthy();
    expect(screen.getByText("96%")).toBeTruthy();
    expect(screen.getByText("Protein")).toBeTruthy();
    expect(screen.getByText("Calories")).toBeTruthy();
    expect(screen.getAllByTestId("layout-panel-half")).toHaveLength(2);
  });

  it("draws a pair that arrived as a single piece", () => {
    const pair = weekBlock.pieces[1];
    if (pair.piece !== "pair") throw new Error("fixture");
    renderComponent(
      <LayoutPanel block={{ ...weekBlock, pieces: [pair.items[0]] }} />,
    );
    expect(screen.getByText("82%")).toBeTruthy();
    expect(screen.queryAllByTestId("layout-panel-half")).toHaveLength(0);
  });

  it("draws a stat row's numbers with their labels", () => {
    renderComponent(
      <LayoutPanel
        block={{
          ...weekBlock,
          pieces: [
            {
              piece: "stat_row",
              items: [
                {
                  figure: "calories_avg",
                  label: "Average calories",
                  value: { kind: "scalar", value: 1850, unit: "kcal" },
                },
                {
                  figure: "protein_days_met",
                  label: "Protein goal met",
                  value: { kind: "count", value: 4, of: 6 },
                },
                {
                  figure: "fat_vs_goal",
                  label: "Fat",
                  value: { kind: "ratio", value: 60, goal: 80, unit: "g" },
                },
              ],
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("1,850 kcal")).toBeTruthy();
    expect(screen.getByText("4 of 6")).toBeTruthy();
    expect(screen.getByText("75%")).toBeTruthy();
    expect(screen.getByText("Average calories")).toBeTruthy();
  });

  it("never shows best day's basis", () => {
    const { container } = renderComponent(<LayoutPanel block={weekBlock} />);
    expect(container.textContent).not.toMatch(/protein_met|protein met/i);
  });

  it("leaves out a piece with nothing to say, so no stop is empty", () => {
    renderComponent(
      <LayoutPanel
        block={{
          ...weekBlock,
          pieces: [
            weekBlock.pieces[0],
            {
              piece: "ring",
              figure: "days_logged",
              label: "Days logged",
              value: { kind: "count", value: 5, of: 7 },
            },
          ],
        }}
      />,
    );
    const pieces = screen.getAllByTestId("layout-panel-piece");
    expect(pieces).toHaveLength(1);
    expect(pieces[0].getAttribute("aria-label")).toBe("5 of 7 days logged");
  });

  it("counts the missed days on a two-week panel", () => {
    renderComponent(
      <LayoutPanel
        block={{
          ...weekBlock,
          window: "14d",
          pieces: [
            {
              piece: "note",
              figure: "missed_days",
              label: "Not logged",
              value: {
                kind: "days",
                dates: ["2026-11-24", "2026-12-01", "2026-12-05"],
              },
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("Not logged on 3 days")).toBeTruthy();
  });

  it("draws a pair's one good half at full width, and speaks only it", () => {
    const pair = weekBlock.pieces[1];
    if (pair.piece !== "pair") throw new Error("fixture");
    renderComponent(
      <LayoutPanel
        block={{
          ...weekBlock,
          pieces: [
            {
              piece: "pair",
              items: [
                pair.items[0],
                {
                  piece: "ring",
                  figure: "days_logged",
                  label: "Days logged",
                  value: { kind: "count", value: 5, of: 7 },
                },
              ],
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("82%")).toBeTruthy();
    expect(screen.queryAllByTestId("layout-panel-half")).toHaveLength(0);
    const pieces = screen.getAllByTestId("layout-panel-piece");
    expect(pieces).toHaveLength(1);
    expect(pieces[0].getAttribute("aria-label")).toBe(
      "Protein, 82 percent of goal",
    );
  });

  it("leaves out a trend with nothing logged", () => {
    renderComponent(
      <LayoutPanel
        block={{
          ...weekBlock,
          pieces: [
            weekBlock.pieces[0],
            {
              piece: "trend",
              figure: "protein_by_day",
              label: "Protein by day",
              value: {
                kind: "series",
                startDate: "2026-12-01",
                points: Array<null>(7).fill(null),
              },
            },
          ],
        }}
      />,
    );
    expect(screen.getAllByTestId("layout-panel-piece")).toHaveLength(1);
    expect(screen.queryByText("Protein by day")).toBeNull();
  });
});
