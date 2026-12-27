// @vitest-environment jsdom
// Return's behaviour on the shared coach input: a single-line input sends on
// Return; a multiline one inserts a newline (the Coach overlay) unless the
// caller asks Return to send (Coach Pro, which went multiline so iOS offers
// Paste — user report 2026-09-30). jsdom drops RN's boolean props, so the
// TextInput double records what it receives.
import React from "react";
import { act, screen } from "@testing-library/react";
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

describe("CoachChatBase — a bar of the caller's own", () => {
  it("takes the place of the shared one, with the room it is given", () => {
    renderComponent(
      <CoachChatBase
        {...base}
        inputBar={<span>OWN-BAR</span>}
        inputBarStyle={{ paddingBottom: 34 }}
      >
        {null}
      </CoachChatBase>,
    );
    expect(screen.getByText("OWN-BAR").parentElement!.style.paddingBottom).toBe(
      "34px",
    );
    expect(screen.queryByTestId("coach-composer-field")).toBeNull();
    expect(textInputProps).toHaveLength(0);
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

// Owner 2026-12-15: no edge fades. Messages scroll straight under the header
// and down to the composer; a fade always left a half-hidden line or an
// orphaned action row at some scroll position.
describe("CoachChatBase — list edges", () => {
  it("draws no fade at either edge of the list", () => {
    const { container } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    expect(container.querySelector('[testid="list-top-fade"]')).toBeNull();
    expect(container.querySelector('[testid="list-bottom-fade"]')).toBeNull();
  });
});

// Batch 2 (owner 2026-12-14): the focused composer read heavy.
describe("CoachChatBase — composer focus ring", () => {
  it("draws a 1pt ring, lighter than the shared one", () => {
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

// The capsule is lifted off the page (owner 2026-12-15, composer lift): the
// card surface with a hairline edge, not a recessed beige well that read as
// a form field (cook r20 critics).
describe("CoachChatBase — composer lift", () => {
  it("draws the capsule on the card surface with a hairline border", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase {...base}>{null}</CoachChatBase>,
    );
    const style = getByTestId("coach-composer-field").getAttribute("style");
    expect(style).toContain("background-color: rgb(255, 255, 255)");
    expect(style).toContain("border-color: rgb(220, 221, 224)");
  });

  // Owner's Samsung, 2026-12-15: a fully round capsule grew rounder ends as
  // a message wrapped, and its curve cut across the "+" and Send at the
  // bottom corners. A one-line pill's radius keeps one line a pill and a
  // taller box a rounded rectangle whose corners follow the round buttons.
  it("keeps a one-line pill's corners however tall the message grows", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase {...base} sendInField>
        {null}
      </CoachChatBase>,
    );
    const style = getByTestId("coach-composer-field").getAttribute("style");
    // The 44pt round buttons sit 4pt in: 22 + 4.
    expect(style).toContain("border-radius: 26px");
  });
});

describe("CoachChatBase — the Coach's field slots (coach sheet slice 3)", () => {
  it("draws the leading adornment and the send slot inside the capsule", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase
        {...base}
        inputText="hi"
        sendInField
        leadingAdornment={<span data-testid="plus" />}
      >
        {null}
      </CoachChatBase>,
    );
    const field = getByTestId("coach-composer-field");
    expect(field.contains(getByTestId("plus"))).toBe(true);
    expect(field.contains(getByTestId("coach-send-slot"))).toBe(true);
  });

  it("keeps the send slot beside the capsule by default", () => {
    const { getByTestId } = renderComponent(
      <CoachChatBase {...base} inputText="hi">
        {null}
      </CoachChatBase>,
    );
    expect(
      getByTestId("coach-composer-field").contains(
        getByTestId("coach-send-slot"),
      ),
    ).toBe(false);
  });

  it("shows Send with an empty field when asked (the orange button is Send)", () => {
    const { getByTestId, queryByTestId } = renderComponent(
      <CoachChatBase
        {...base}
        showSend
        inputAdornment={<span data-testid="hands-free" />}
      >
        {null}
      </CoachChatBase>,
    );
    expect(getByTestId("coach-send-slot")).toBeTruthy();
    expect(queryByTestId("hands-free")).toBeNull();
  });

  it("reports the field's focus", () => {
    const onFieldFocusChange = vi.fn();
    renderComponent(
      <CoachChatBase {...base} onFieldFocusChange={onFieldFocusChange}>
        {null}
      </CoachChatBase>,
    );
    act(() => (lastInput().onFocus as () => void)());
    expect(onFieldFocusChange).toHaveBeenLastCalledWith(true);
    act(() => (lastInput().onBlur as () => void)());
    expect(onFieldFocusChange).toHaveBeenLastCalledWith(false);
  });
});
