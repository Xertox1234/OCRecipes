// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import ReplyActions from "../ReplyActions";

vi.mock("@/hooks/useReportChatMessage", () => ({
  useReportChatMessage: () => ({ mutateAsync: vi.fn() }),
}));

const rating = {
  rating: null,
  reasonsOpen: false,
  sending: false,
  error: null,
  rate: vi.fn(async () => {}),
  chooseReason: vi.fn(async () => {}),
  closeReasons: vi.fn(),
};
const draw = (more: object = {}) =>
  renderComponent(
    <ReplyActions
      messageId={7}
      onSpeak={vi.fn()}
      isSpeaking={false}
      menuOpen={false}
      onMenu={vi.fn()}
      reporting={false}
      onReportCancel={vi.fn()}
      onReportSent={vi.fn()}
      {...more}
    />,
  );
const labels = () =>
  [
    ...screen
      .getByTestId("reply-actions-7")
      .querySelectorAll("button[aria-label]"),
  ].map((n) => n.getAttribute("aria-label"));

it("is read aloud and three dots, nothing else", () => {
  draw({ rating });
  expect(labels()).toEqual(["Read aloud", "More"]);
  // Touch-only: the reply itself carries it as an action.
  expect(screen.queryByRole("button", { name: "Read aloud" })).toBeNull();
});

it("is the dots alone where there is nothing to read aloud", () => {
  draw({ onSpeak: undefined });
  expect(labels()).toEqual(["More"]);
});

it("reads aloud, and says Stop while it reads", () => {
  const onSpeak = vi.fn();
  draw({ onSpeak, isSpeaking: true });
  fireEvent.click(screen.getByLabelText("Stop reading aloud"));
  expect(onSpeak).toHaveBeenCalledTimes(1);
});

it("the dots open the menu and say whether it is open", () => {
  const onMenu = vi.fn();
  const { unmount } = draw({ onMenu });
  const dots = () => screen.getByRole("button", { name: "More" });
  expect(dots().getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(dots());
  expect(onMenu).toHaveBeenCalledTimes(1);
  unmount();
  draw({ menuOpen: true });
  expect(dots().getAttribute("aria-expanded")).toBe("true");
});

it("asks why under the row, and shows a rating that didn't save", () => {
  const { unmount } = draw({ rating: { ...rating, reasonsOpen: true } });
  expect(screen.getByText("What went wrong? (optional)")).toBeTruthy();
  unmount();
  draw({ rating: { ...rating, error: "Couldn't save your rating." } });
  expect(screen.getByText("Couldn't save your rating.")).toBeTruthy();
});

it("a cancelled report leaves the row as it was, with no flag", () => {
  const onReportCancel = vi.fn();
  draw({ reporting: true, onReportCancel });
  expect(screen.getByText("What is wrong with this reply?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onReportCancel).toHaveBeenCalledTimes(1);
  expect(
    screen.queryByRole("button", { name: "Report this reply" }),
  ).toBeNull();
});
