// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";

import { renderComponent } from "../../../../test/utils/render-component";
import type { Job } from "@/lib/jobs";
import { JobPill } from "../JobPill";

const job = (more: Partial<Job> = {}): Job => ({
  id: "recipe-1",
  kind: "recipe",
  state: "ready",
  words: "Your recipe is ready",
  target: { kind: "recipe", recipeId: 7 },
  ...more,
});

function show(shown: Job, more = 0) {
  const onOpen = vi.fn();
  const onPutAway = vi.fn();
  renderComponent(
    <JobPill job={shown} more={more} onOpen={onOpen} onPutAway={onPutAway} />,
  );
  return { onOpen, onPutAway };
}

describe("JobPill", () => {
  it("opens what is ready", () => {
    const { onOpen } = show(job());
    fireEvent.click(
      screen.getByRole("button", { name: "Your recipe is ready" }),
    );
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("says how many more are waiting", () => {
    show(job(), 1);
    screen.getByText("and 1 more");
    screen.getByRole("button", { name: "Your recipe is ready, and 1 more" });
  });

  it("is no button while there is nothing to open", () => {
    show(
      job({ state: "running", words: "Making your recipe", target: undefined }),
    );
    screen.getByText("Making your recipe");
    expect(screen.getByLabelText("Making your recipe")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("goes with a tap when it failed and leads nowhere", () => {
    const { onOpen, onPutAway } = show(
      job({ state: "failed", words: "Too many requests", target: undefined }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Too many requests" }));
    expect(onPutAway).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
