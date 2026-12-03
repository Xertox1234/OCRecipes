// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderComponent } from "../../../test/utils/render-component";
import { LabelServingsCard } from "@/components/LabelServingsCard";

describe("LabelServingsCard", () => {
  it("labels the count as servings without exposing it as a heading", () => {
    const { getByLabelText, queryAllByRole } = renderComponent(
      <LabelServingsCard
        servingSize="30 g"
        servings={1.5}
        onAdjust={vi.fn()}
      />,
    );
    expect(getByLabelText("1.5 servings")).toBeTruthy();
    // "header" is RN's role name; ThemedText h1-h4 sets it.
    expect(queryAllByRole("header")).toHaveLength(0);
  });
});
