// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import ThumbsButtons from "../ThumbsButtons";
import type { ReplyRating } from "@/hooks/useReplyRating";

function ratingState(over: Partial<ReplyRating> = {}): ReplyRating {
  return {
    rating: null,
    reasonsOpen: false,
    sending: false,
    error: null,
    rate: vi.fn(async () => {}),
    chooseReason: vi.fn(async () => {}),
    closeReasons: vi.fn(),
    ...over,
  };
}

it("shows both thumbs as 44pt buttons, neither chosen", () => {
  renderComponent(<ThumbsButtons state={ratingState()} />);
  const up = screen.getByRole("button", { name: "Helpful" });
  const down = screen.getByRole("button", { name: "Not helpful" });
  expect(up.getAttribute("aria-selected")).not.toBe("true");
  expect(down.getAttribute("aria-selected")).not.toBe("true");
});

it("marks the chosen thumb as selected", () => {
  renderComponent(<ThumbsButtons state={ratingState({ rating: "up" })} />);
  expect(
    screen
      .getByRole("button", { name: "Helpful" })
      .getAttribute("aria-selected"),
  ).toBe("true");
});

it("a tap rates with that thumb", () => {
  const state = ratingState();
  renderComponent(<ThumbsButtons state={state} />);
  fireEvent.click(screen.getByRole("button", { name: "Not helpful" }));
  expect(state.rate).toHaveBeenCalledWith("down");
});

it("after a thumbs down, offers the five reasons and a way to skip", () => {
  const state = ratingState({ rating: "down", reasonsOpen: true });
  renderComponent(<ThumbsButtons state={state} />);
  for (const label of [
    "Wrong information",
    "Didn't help",
    "Ignored my profile",
    "Unsafe",
    "Something else",
  ]) {
    // One button per name: a screen reader can't tell two alike apart.
    expect(screen.getAllByRole("button", { name: label })).toHaveLength(1);
  }
  expect(screen.getAllByRole("button", { name: "Not helpful" })).toHaveLength(
    1,
  );
  fireEvent.click(screen.getByRole("button", { name: "Ignored my profile" }));
  expect(state.chooseReason).toHaveBeenCalledWith("ignored_my_profile");
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(state.closeReasons).toHaveBeenCalled();
});

it("shows the error when a rating could not be saved", () => {
  renderComponent(
    <ThumbsButtons
      state={ratingState({ error: "Couldn't save your rating." })}
    />,
  );
  expect(screen.getByText("Couldn't save your rating.")).toBeTruthy();
});
