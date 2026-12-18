// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import ReplyActions from "../ReplyActions";

vi.mock("@/hooks/useReportChatMessage", () => ({
  useReportChatMessage: () => ({ mutateAsync: vi.fn() }),
}));

it("puts read aloud, report and regenerate in one row under the reply", () => {
  renderComponent(
    <ReplyActions
      messageId={7}
      onSpeak={vi.fn()}
      isSpeaking={false}
      onRetry={vi.fn()}
    />,
  );
  const row = screen.getByTestId("reply-actions-7");
  expect(row.textContent).toContain("Regenerate");
  // Read aloud stays touch-only: the reply row carries it as an action.
  expect(screen.getByLabelText("Read aloud")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Read aloud" })).toBeNull();
  expect(
    screen.getByRole("button", { name: "Report this reply" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Regenerate response" }),
  ).toBeTruthy();
});

it("offers Regenerate only on the reply that can be retried", () => {
  renderComponent(
    <ReplyActions messageId={7} onSpeak={vi.fn()} isSpeaking={false} />,
  );
  expect(
    screen.queryByRole("button", { name: "Regenerate response" }),
  ).toBeNull();
});

it("draws no read-aloud control where the chat has no speech", () => {
  renderComponent(<ReplyActions messageId={7} isSpeaking={false} />);
  expect(screen.queryByLabelText("Read aloud")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Report this reply" }),
  ).toBeTruthy();
});

it("leaves out the report flag on a held reply", () => {
  renderComponent(
    <ReplyActions
      messageId={7}
      isSpeaking={false}
      onRetry={vi.fn()}
      showReport={false}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Report this reply" }),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: "Regenerate response" }),
  ).toBeTruthy();
});

it("calls back for read aloud and regenerate", () => {
  const onSpeak = vi.fn();
  const onRetry = vi.fn();
  renderComponent(
    <ReplyActions
      messageId={7}
      onSpeak={onSpeak}
      isSpeaking={false}
      onRetry={onRetry}
    />,
  );
  fireEvent.click(screen.getByLabelText("Read aloud"));
  fireEvent.click(screen.getByRole("button", { name: "Regenerate response" }));
  expect(onSpeak).toHaveBeenCalledTimes(1);
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it("shows Stop while the reply is being read", () => {
  renderComponent(<ReplyActions messageId={7} onSpeak={vi.fn()} isSpeaking />);
  expect(screen.getByLabelText("Stop reading aloud")).toBeTruthy();
});

const rating = {
  rating: null,
  reasonsOpen: false,
  sending: false,
  error: null,
  rate: vi.fn(async () => {}),
  chooseReason: vi.fn(async () => {}),
  closeReasons: vi.fn(),
};

it("puts the thumbs between read aloud and report (Coach v2 step 1)", () => {
  renderComponent(
    <ReplyActions
      messageId={7}
      onSpeak={vi.fn()}
      isSpeaking={false}
      rating={rating}
    />,
  );
  const labels = Array.from(
    screen.getByTestId("reply-actions-7").querySelectorAll("[aria-label]"),
  ).map((n) => n.getAttribute("aria-label"));
  expect(labels).toEqual([
    "Read aloud",
    "Helpful",
    "Not helpful",
    "Report this reply",
  ]);
});

it("draws no thumbs on a reply that cannot be rated", () => {
  renderComponent(<ReplyActions messageId={7} isSpeaking={false} showReport />);
  expect(screen.queryByRole("button", { name: "Helpful" })).toBeNull();
});

it("draws the row for the thumbs alone", () => {
  renderComponent(
    <ReplyActions
      messageId={7}
      isSpeaking={false}
      showReport={false}
      rating={rating}
    />,
  );
  expect(screen.getByRole("button", { name: "Helpful" })).toBeTruthy();
});
