// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { StyleSheet } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { FontFamily } from "@/constants/theme";
import { MessageLine } from "../MessageLine";

const { input } = vi.hoisted(() => ({
  input: { props: {} as Record<string, unknown> },
}));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
    TextInput: (props: Record<string, unknown>) => {
      input.props = props;
      return <p>{String(props.value)}</p>;
    },
  };
});

const onSend = vi.fn();
const onFocusChange = vi.fn();
const line = (more: Partial<React.ComponentProps<typeof MessageLine>> = {}) => (
  <MessageLine
    value=""
    onChangeText={vi.fn()}
    onSend={onSend}
    busy={false}
    button="mic"
    placeholder="Say or type anything"
    onFocusChange={onFocusChange}
    scan={<button>scan</button>}
    mic={<button>mic</button>}
    {...more}
  />
);
const role = (name: string) => screen.queryByRole("button", { name });
const look = (): Record<string, unknown> =>
  StyleSheet.flatten(input.props.style as object) as Record<string, unknown>;

describe("MessageLine", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is words on the page, with no box, and keeps its name", () => {
    renderComponent(line());
    expect(input.props).toMatchObject({
      placeholder: "Say or type anything",
      accessibilityLabel: "Message your Coach",
      multiline: true,
      maxFontSizeMultiplier: 2,
      maxLength: 2000,
    });
    expect(look()).toMatchObject({
      fontSize: 16,
      fontFamily: FontFamily.medium,
      fontWeight: "500",
    });
    expect(look()).not.toHaveProperty("borderWidth");
    expect(look()).not.toHaveProperty("backgroundColor");
  });

  it("grows to five lines, then scrolls", () => {
    renderComponent(line());
    const { lineHeight, maxHeight, paddingVertical } = look() as Record<
      string,
      number
    >;
    expect(maxHeight).toBe(lineHeight * 5 + paddingVertical * 2);
  });

  // Seen in the simulator: it kept five lines until the next change to it.
  it("is one line high as soon as the words are gone", async () => {
    const { rerender } = renderComponent(line({ value: "a\nb\nc" }));
    const five = look().maxHeight as number;
    rerender(line());
    expect(look().maxHeight).toBe(five - 4 * (look().lineHeight as number));
    await waitFor(() => expect(look().maxHeight).toBe(five));
  });

  it("shows the mic with nothing typed, and Send with words", () => {
    const { rerender } = renderComponent(line());
    expect(role("mic")).toBeTruthy();
    expect(role("Send message")).toBeNull();
    rerender(line({ value: "a soup", button: "send" }));
    expect(role("mic")).toBeNull();
    fireEvent.click(role("Send message")!);
    expect(onSend).toHaveBeenCalledTimes(1);
    rerender(line());
    expect(role("mic")).toBeTruthy();
    expect(role("Send message")).toBeNull();
  });

  it("keeps the mic while talking, whatever is typed", () => {
    renderComponent(line({ value: "a soup", button: "stop" }));
    expect(role("mic")).toBeTruthy();
    expect(role("Send message")).toBeNull();
  });

  it("sends on Return", () => {
    renderComponent(line({ value: "a soup", button: "send" }));
    expect(input.props).toMatchObject({
      returnKeyType: "send",
      submitBehavior: "submit",
    });
    (input.props.onSubmitEditing as () => void)();
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["busy", { value: "a soup", busy: true }],
    ["nothing to send, no mic on this phone", { value: " ", mic: null }],
  ])("sends nothing when %s, and keeps the words", (_why, more) => {
    renderComponent(line({ button: "send", ...more }));
    const send = role("Send message")!;
    expect(send.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(send);
    (input.props.onSubmitEditing as () => void)();
    expect(onSend).not.toHaveBeenCalled();
    expect(input.props.value).toBe(more.value);
    expect(input.props.editable).not.toBe(false);
  });

  it("hides its placeholder under the words that are leaving", () => {
    const { rerender } = renderComponent(line({ leaving: true }));
    expect(input.props).toMatchObject({
      placeholder: "Say or type anything",
      placeholderTextColor: "transparent",
    });
    rerender(line());
    expect(input.props.placeholderTextColor).not.toBe("transparent");
  });

  it("tells when it is being typed in", () => {
    renderComponent(line());
    (input.props.onFocus as (e: object) => void)({});
    (input.props.onBlur as (e: object) => void)({});
    expect(onFocusChange.mock.calls).toEqual([[true], [false]]);
  });

  it("draws the bloom behind the round button, which would cut it off", () => {
    renderComponent(line({ bloom: <i data-testid="bloom" /> }));
    const bloom = screen.getByTestId("bloom");
    const round = role("mic")!.parentElement!.parentElement!;
    expect(round.style.overflow).toBe("hidden");
    expect(round.contains(bloom)).toBe(false);
    expect(
      bloom.compareDocumentPosition(round) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
