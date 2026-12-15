// @vitest-environment jsdom
// Return's behaviour on the shared coach input: a single-line input sends on
// Return; a multiline one inserts a newline (the Coach overlay) unless the
// caller asks Return to send (Coach Pro, which went multiline so iOS offers
// Paste — user report 2026-09-30). jsdom drops RN's boolean props, so the
// TextInput double records what it receives.
import React from "react";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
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

// Batch 2 (owner 2026-12-14): a gradient is see-through until its far end, so
// a line resting inside it showed as a half-cut line. Each edge fade ends in a
// solid band at its edge; the gradient part stays longer than one 23pt line
// (28 of a 40pt fade), so a line has faded out before the band cuts it.
describe("CoachChatBase — edge fades", () => {
  const fade = (container: HTMLElement, id: string) =>
    (container.querySelector(`[testid="${id}"]`) ??
      container.querySelector(`[data-testid="${id}"]`))!;

  it("holds the top fade solid for its first 30%", () => {
    const { container } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    expect(reactProps(fade(container, "list-top-fade")).locations).toEqual([
      0, 0.3, 1,
    ]);
  });

  it("holds the bottom fade solid for the 30% next to the composer", () => {
    const { container } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    expect(reactProps(fade(container, "list-bottom-fade")).locations).toEqual([
      0, 0.7, 1,
    ]);
  });

  it("defaults the bottom fade to 16pt and takes the height it is given", () => {
    const { container, unmount } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    expect(fade(container, "list-bottom-fade").getAttribute("style")).toContain(
      "height: 16px",
    );
    unmount();
    const second = renderComponent(
      <CoachChatBase {...base} bottomFadeHeight={32}>
        {null}
      </CoachChatBase>,
    );
    expect(
      fade(second.container, "list-bottom-fade").getAttribute("style"),
    ).toContain("height: 32px");
  });
});

// Batch 2 (owner 2026-12-14): the focused composer read heavy.
describe("CoachChatBase — composer focus ring", () => {
  it("draws a 1pt ring, lighter than the shared 1.5pt", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    expect(getByTestId("focus-field-ring").getAttribute("style")).toContain(
      "border-width: 1px",
    );
  });
});

// The send button sits on the bar's bottom edge, level with the capsule's
// bottom, so it stays under the thumb as a long message grows the field.
describe("CoachChatBase — send button alignment", () => {
  it("bottom-aligns the bar's row when asked", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase {...base} inputText="hi" inputBarAlign="flex-end">
        {null}
      </CoachChatBase>,
    );
    const bar = getByTestId("coach-composer-field").parentElement!;
    expect(bar.getAttribute("style")).toContain("align-items: flex-end");
    expect(bar.contains(getByTestId("coach-send-slot"))).toBe(true);
  });
});
