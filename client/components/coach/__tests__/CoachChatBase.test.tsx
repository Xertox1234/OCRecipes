// @vitest-environment jsdom
// Return's behaviour on the shared coach input: a single-line input sends on
// Return; a multiline one inserts a newline (the Coach overlay) unless the
// caller asks Return to send (Coach Pro, which went multiline so iOS offers
// Paste — user report 2026-09-30). jsdom drops RN's boolean props, so the
// TextInput double records what it receives.
import React from "react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachChatBase } from "../CoachChatBase";

const { textInputProps } = vi.hoisted(() => ({
  textInputProps: [] as Record<string, unknown>[],
}));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
    TextInput: (props: Record<string, unknown>) => {
      textInputProps.push(props);
      return null;
    },
  };
});

beforeEach(() => {
  textInputProps.length = 0;
});

const base = {
  inputText: "",
  onChangeText: vi.fn(),
  onSend: vi.fn(),
  isStreaming: false,
};

const lastInput = () => textInputProps[textInputProps.length - 1];

describe("CoachChatBase — input Return behaviour", () => {
  it("single-line (default): Return sends", () => {
    renderComponent(<CoachChatBase {...base}>{null}</CoachChatBase>);
    expect(lastInput().multiline).toBe(false);
    expect(lastInput().blurOnSubmit).toBe(true);
  });

  it("multiline: Return inserts a newline", () => {
    renderComponent(
      <CoachChatBase {...base} multilineInput>
        {null}
      </CoachChatBase>,
    );
    expect(lastInput().multiline).toBe(true);
    expect(lastInput().blurOnSubmit).toBe(false);
  });

  it("multiline with submitOnReturn: Return sends", () => {
    renderComponent(
      <CoachChatBase {...base} multilineInput submitOnReturn>
        {null}
      </CoachChatBase>,
    );
    expect(lastInput().multiline).toBe(true);
    expect(lastInput().blurOnSubmit).toBe(true);
  });
});

// On the Coach tab the input bar is padded by the tab bar's height, so
// anything rendered after it sits under the tab bar: the daily-limit notice
// and the send error were invisible there (simulator check 2026-11-30).
describe("CoachChatBase — notices sit above the input bar", () => {
  it("renders the inline banner and the streaming error before the input bar", () => {
    const { container } = renderComponent(
      <CoachChatBase
        {...base}
        streamingError="SEND-ERROR"
        inlineBanner={<span>LIMIT-NOTICE</span>}
        persistentAdornment={<span>INPUT-BAR</span>}
      >
        {null}
      </CoachChatBase>,
    );
    const text = container.textContent ?? "";
    const bar = text.indexOf("INPUT-BAR");
    expect(bar).toBeGreaterThan(-1);
    expect(text.indexOf("LIMIT-NOTICE")).toBeGreaterThan(-1);
    expect(text.indexOf("SEND-ERROR")).toBeGreaterThan(-1);
    expect(text.indexOf("LIMIT-NOTICE")).toBeLessThan(bar);
    expect(text.indexOf("SEND-ERROR")).toBeLessThan(bar);
  });
});

// One capsule (owner 2026-12-14): the camera and voice buttons sit inside the
// composer field with the text, and the field draws the focus ring, not the
// bare input. The mic/send button stays outside, on the right.
describe("CoachChatBase — composer capsule", () => {
  it("draws the field adornment inside the composer field", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase
        {...base}
        fieldAdornment={<span data-testid="cam">CAM</span>}
        inputAdornment={<span data-testid="mic">MIC</span>}
      >
        {null}
      </CoachChatBase>,
    );
    const field = getByTestId("coach-composer-field");
    expect(field.contains(getByTestId("cam"))).toBe(true);
    expect(field.contains(getByTestId("mic"))).toBe(false);
  });

  it("keeps the field adornment while the person types", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase
        {...base}
        inputText="hi"
        fieldAdornment={<span data-testid="cam">CAM</span>}
      >
        {null}
      </CoachChatBase>,
    );
    expect(
      getByTestId("coach-composer-field").contains(getByTestId("cam")),
    ).toBe(true);
  });

  it("draws one focus ring, on the capsule", () => {
    const { getAllByTestId, getByTestId } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    const rings = getAllByTestId("focus-field-ring");
    expect(rings).toHaveLength(1);
    expect(getByTestId("coach-composer-field").contains(rings[0])).toBe(true);
  });
});

// Owner 2026-12-14: messages showed sliced under the Coach tab's header. A
// fade shorter than one 23pt line cannot hide a line, so the tab passes a
// taller one; the overlay keeps the 20pt default its padding was set for.
describe("CoachChatBase — top fade", () => {
  const fadeHeight = (container: HTMLElement) =>
    (container.querySelector('[testid="list-top-fade"]') ??
      container.querySelector('[data-testid="list-top-fade"]'))!.getAttribute(
      "style",
    );

  it("defaults to 20pt", () => {
    const { container } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    expect(fadeHeight(container)).toContain("height: 20px");
  });

  it("takes the height it is given", () => {
    const { container } = renderComponent(
      <CoachChatBase {...base} topFadeHeight={40}>
        {null}
      </CoachChatBase>,
    );
    expect(fadeHeight(container)).toContain("height: 40px");
  });
});
