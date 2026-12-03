// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { DidYouKnowCard } from "../DidYouKnowCard";
import { Colors } from "@/constants/theme";
import { contrastRatio } from "../../../../test/utils/wcag-contrast";
import type { FeatureTip } from "@shared/constants/feature-tips";

const tip = {
  id: "t1",
  target: "pantry",
  title: "Pantry",
  body: "Track what you have at home.",
  actionLabel: "Open pantry",
} as unknown as FeatureTip;

function card(): HTMLElement {
  const el = screen.getByText("Track what you have at home.").parentElement
    ?.parentElement;
  if (!el) throw new Error("card not found");
  return el;
}

// Status-colour follow-ups (a11y audit 2026-11-21, owner decision 2026-11-22):
// the link-coloured eyebrow and action measured 4.43:1 on backgroundSecondary.
// The tinted variant sits on the white `surface` with a light accent border.
describe("DidYouKnowCard tinted variant", () => {
  it("is filled with the surface token and carries an accent border", () => {
    renderComponent(
      <DidYouKnowCard tip={tip} variant="didYouKnow" onAction={vi.fn()} />,
    );
    const style = card().style;
    expect(style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(style.borderWidth).not.toBe("");
    expect(style.borderColor).not.toBe("");
    expect(style.borderColor).not.toBe("rgb(217, 207, 195)"); // not theme.border
  });

  it.each(["light", "dark"] as const)(
    "%s link text reaches 4.5:1 on the surface it sits on",
    (mode) => {
      expect(
        contrastRatio(Colors[mode].link, Colors[mode].surface),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});
