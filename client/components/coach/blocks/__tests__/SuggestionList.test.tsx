// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../../../test/utils/render-component";
import SuggestionList from "../SuggestionList";
import type { SuggestionList as SuggestionListType } from "@shared/schemas/coach-blocks";

const block: SuggestionListType = {
  type: "suggestion_list",
  items: [
    {
      title: "Open scanner",
      subtitle: "Log a meal by photo",
      action: { type: "navigate", screen: "Scan" },
    },
    {
      title: "Just a tip",
      subtitle: "No action attached",
      action: null,
    },
  ],
};

describe("SuggestionList", () => {
  it("renders all items with title and subtitle", () => {
    renderComponent(<SuggestionList block={block} />);
    expect(screen.getByText("Open scanner")).toBeTruthy();
    expect(screen.getByText("Just a tip")).toBeTruthy();
  });

  it("fires onAction when an actionable item is pressed", () => {
    const onAction = vi.fn();
    renderComponent(<SuggestionList block={block} onAction={onAction} />);
    fireEvent.click(screen.getByLabelText(/open scanner/i));
    expect(onAction).toHaveBeenCalledWith({ type: "navigate", screen: "Scan" });
  });

  // Audit 2026-11-24 L5: an information row was announced "dimmed", as if it
  // were an unavailable control.
  it("an item without an action is plain text, not a disabled control", () => {
    renderComponent(<SuggestionList block={block} />);
    const info = screen.getByLabelText(/just a tip/i);
    expect(info.getAttribute("aria-disabled")).toBeNull();
    expect(info.getAttribute("role")).toBeNull();
    expect(screen.getByRole("button", { name: /open scanner/i })).toBeTruthy();
  });

  it("does not fire onAction for an item without an action (disabled branch)", () => {
    const onAction = vi.fn();
    renderComponent(<SuggestionList block={block} onAction={onAction} />);
    fireEvent.click(screen.getByLabelText(/just a tip/i));
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe("SuggestionList taps (Coach roadmap C2)", () => {
  it("reports the item's position, and nothing for an item without an action", () => {
    const onTap = vi.fn();
    renderComponent(<SuggestionList block={block} onTap={onTap} />);
    fireEvent.click(screen.getByLabelText(/just a tip/i));
    expect(onTap).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /open scanner/i }));
    expect(onTap).toHaveBeenCalledExactlyOnceWith("item", 0);
  });
});
