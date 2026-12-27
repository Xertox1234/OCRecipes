// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { Colors, FontFamily } from "@/constants/theme";
import { HoldToTalkMic, useHoldToTalk } from "../HoldToTalk";
import { TalkWords } from "../TalkBloom";

const { speech, impact, notification, scroll } = vi.hoisted(() => ({
  scroll: { toEnd: vi.fn() },
  impact: vi.fn(),
  notification: vi.fn(),
  speech: {
    current: {
      isListening: false,
      isFinal: false,
      transcript: "",
      volume: -2,
      startListening: vi.fn(async () => {}),
      stopListening: vi.fn(),
      cancelListening: vi.fn(),
    },
  },
}));
// The shared stand-ins drop a Pressable's style and a list's scrolling.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  type Props = React.ComponentProps<typeof actual.Pressable>;
  const Pressable = (props: Props) => {
    const look = actual.StyleSheet.flatten(props.style as object) as {
      backgroundColor?: string;
    };
    const more = { ...props, "data-fill": look?.backgroundColor };
    return <actual.Pressable {...more} />;
  };
  const ScrollView = ({
    ref,
    onContentSizeChange,
    showsVerticalScrollIndicator: _bar,
    ...props
  }: {
    ref?: React.Ref<object>;
    onContentSizeChange?: () => void;
    showsVerticalScrollIndicator?: boolean;
  }) => {
    React.useImperativeHandle(ref, () => ({ scrollToEnd: scroll.toEnd }));
    React.useEffect(() => onContentSizeChange?.());
    return <actual.View {...props} />;
  };
  return { ...actual, Pressable, ScrollView };
});
vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => speech.current,
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact,
    notification,
  }),
}));

// The gesture's own callbacks, as buttons (the gesture mock fires none).
function Harness({
  onSend,
  onError,
  disabled = false,
  listen,
}: {
  onSend: (t: string) => boolean | void;
  onError?: (m: string) => void;
  disabled?: boolean;
  listen?: { on: boolean; toggle: () => void };
}) {
  const talk = useHoldToTalk({ onSend, onError, disabled });
  return (
    <>
      <HoldToTalkMic talk={talk} disabled={disabled} listen={listen} />
      <TalkWords talk={talk} />
      <button onClick={talk.begin}>gesture: hold</button>
      <button onClick={() => talk.move("lock")}>gesture: slide up</button>
      <button onClick={() => talk.move("cancel")}>gesture: slide left</button>
      <button onClick={() => talk.move("hold")}>gesture: slide back</button>
      <button onClick={() => talk.release()}>gesture: let go</button>
      <button
        onClick={() => {
          talk.move("lock");
          talk.release();
        }}
      >
        gesture: flick up and let go
      </button>
    </>
  );
}

const gesture = (name: string) =>
  fireEvent.click(screen.getByText(`gesture: ${name}`));

function hear(words: string, more: Partial<typeof speech.current> = {}) {
  speech.current = { ...speech.current, transcript: words, ...more };
}

beforeEach(() => {
  speech.current = {
    isListening: false,
    isFinal: false,
    transcript: "",
    volume: -2,
    startListening: vi.fn(async () => {}),
    stopListening: vi.fn(),
    cancelListening: vi.fn(),
  };
});

describe("hold to talk", () => {
  it("holding listens and shows the words live; letting go sends them", () => {
    const onSend = vi.fn();
    const { rerender } = renderComponent(<Harness onSend={onSend} />);
    gesture("hold");
    expect(speech.current.startListening).toHaveBeenCalled();
    hear("a smoothie", { isListening: true });
    rerender(<Harness onSend={onSend} />);
    expect(screen.getByText("a smoothie")).toBeDefined();
    expect(
      screen.getByText("Slide up to lock · slide left to cancel"),
    ).toBeDefined();
    gesture("let go");
    // Waits for the recognizer's last words before sending.
    expect(speech.current.stopListening).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    hear("a smoothie recipe please", { isListening: false, isFinal: true });
    rerender(<Harness onSend={onSend} />);
    expect(onSend).toHaveBeenCalledWith("a smoothie recipe please");
    expect(screen.queryByText("a smoothie recipe please")).toBeNull();
  });

  it("says nothing was sent when the words were used here", () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const talkAndLetGo = (answer: boolean | undefined) => {
      say.mockClear();
      const onSend = vi.fn(() => answer);
      const { rerender, unmount } = renderComponent(
        <Harness onSend={onSend} />,
      );
      gesture("hold");
      hear("next", { isListening: true });
      rerender(<Harness onSend={onSend} />);
      gesture("let go");
      hear("next", { isListening: false, isFinal: true });
      rerender(<Harness onSend={onSend} />);
      expect(onSend).toHaveBeenCalledWith("next");
      unmount();
      return say.mock.calls.flat();
    };
    expect(talkAndLetGo(undefined)).toContain("Sent");
    expect(talkAndLetGo(false)).not.toContain("Sent");
  });

  it("sliding left and letting go throws the words away", () => {
    const onSend = vi.fn();
    renderComponent(<Harness onSend={onSend} />);
    gesture("hold");
    hear("never mind", { isListening: true });
    gesture("slide left");
    expect(screen.getByText("Let go to cancel")).toBeDefined();
    gesture("let go");
    expect(speech.current.cancelListening).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("warns once as it is about to be thrown away, and takes it back", () => {
    renderComponent(<Harness onSend={vi.fn()} />);
    gesture("hold");
    const fill = () =>
      screen.getByRole("button", { name: "Send what you said" }).dataset.fill;
    // The line's own accent shows through.
    expect(fill()).toBe("transparent");
    impact.mockClear();
    notification.mockClear();
    gesture("slide left");
    expect(fill()).toBe(Colors.light.text);
    expect(notification).toHaveBeenCalledExactlyOnceWith("warning");
    gesture("slide back");
    expect(fill()).toBe("transparent");
    gesture("slide left");
    notification.mockClear();
    gesture("let go");
    // Said already, as the finger crossed the line.
    expect(notification).not.toHaveBeenCalled();
    expect(speech.current.cancelListening).toHaveBeenCalled();
  });

  it("shows the words as the message they will be", () => {
    renderComponent(<Harness onSend={vi.fn()} />);
    hear("a smoothie", { isListening: true });
    gesture("hold");
    expect(screen.getByText("a smoothie").style).toMatchObject({
      fontSize: "16px",
      fontFamily: FontFamily.medium,
    });
    // Wraps where the message will.
    expect(screen.getByText("a smoothie").parentElement!.style).toMatchObject({
      alignSelf: "flex-end",
      maxWidth: "80%",
    });
    // However long, within the chat, with the newest words in view.
    expect(screen.getByTestId("talk-words").style.maxHeight).toBe("100%");
    expect(screen.getByText("a smoothie").parentElement!.style.flexShrink).toBe(
      "1",
    );
    expect(scroll.toEnd).toHaveBeenCalledWith({ animated: false });
    // Letting go sends, so there is nothing to cancel but the drag.
    expect(screen.queryByText("Cancel")).toBeNull();
  });

  it("sliding up locks it on: letting go keeps listening until Send", () => {
    const onSend = vi.fn();
    const { rerender } = renderComponent(<Harness onSend={onSend} />);
    speech.current.isListening = true;
    gesture("hold");
    gesture("slide up");
    gesture("let go");
    expect(screen.getByText("Listening hands-free")).toBeDefined();
    hear("give me a smoothie", { isListening: false, isFinal: true });
    rerender(<Harness onSend={onSend} />);
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Send what you said"));
    expect(onSend).toHaveBeenCalledWith("give me a smoothie");
  });

  it.each([
    ["Cancel", "warning"],
    ["Send what you said", "success"],
  ])("%s buzzes once", (button, how) => {
    renderComponent(<Harness onSend={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Talk to the Coach"));
    impact.mockClear();
    notification.mockClear();
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(notification).toHaveBeenCalledExactlyOnceWith(how);
    expect(impact).not.toHaveBeenCalled();
  });

  it("a tap (or a screen reader's double tap) listens hands-free", () => {
    const onSend = vi.fn();
    renderComponent(<Harness onSend={onSend} />);
    speech.current.isListening = true;
    fireEvent.click(screen.getByLabelText("Talk to the Coach"));
    expect(speech.current.startListening).toHaveBeenCalled();
    expect(screen.getByText("Listening hands-free")).toBeDefined();
    fireEvent.click(screen.getByText("Cancel"));
    expect(speech.current.cancelListening).toHaveBeenCalled();
    expect(screen.queryByText("Listening hands-free")).toBeNull();
  });

  it("letting go before any words sends nothing", () => {
    const onSend = vi.fn();
    renderComponent(<Harness onSend={onSend} />);
    gesture("hold");
    gesture("let go");
    expect(onSend).not.toHaveBeenCalled();
    expect(speech.current.cancelListening).toHaveBeenCalled();
  });

  it("a quick flick up and let go locks, even before a render", () => {
    const onSend = vi.fn();
    renderComponent(<Harness onSend={onSend} />);
    speech.current.isListening = true;
    gesture("hold");
    hear("a smoothie", { isListening: true });
    gesture("flick up and let go");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByText("Listening hands-free")).toBeDefined();
  });

  it("a cancel while the permission prompt is up stops the mic once it starts", async () => {
    let started: () => void = () => {};
    speech.current.startListening = vi.fn(
      () => new Promise<void>((r) => (started = r)),
    );
    renderComponent(<Harness onSend={vi.fn()} />);
    gesture("hold");
    gesture("let go");
    const cancels = speech.current.cancelListening.mock.calls.length;
    await act(async () => started());
    expect(speech.current.cancelListening.mock.calls.length).toBe(cancels + 1);
  });

  it("a refused mic ends the turn and says why", () => {
    const onError = vi.fn();
    const { rerender } = renderComponent(
      <Harness onSend={vi.fn()} onError={onError} />,
    );
    speech.current.isListening = true;
    fireEvent.click(screen.getByLabelText("Talk to the Coach"));
    speech.current = {
      ...speech.current,
      isListening: false,
      errorKind: "not-allowed",
    } as typeof speech.current;
    rerender(<Harness onSend={vi.fn()} onError={onError} />);
    expect(onError).toHaveBeenCalledWith(
      "Allow the microphone in Settings to talk to the Coach.",
    );
    expect(screen.queryByText("Listening hands-free")).toBeNull();
  });

  it("stops listening when the mic is turned off mid-turn", () => {
    const { rerender } = renderComponent(<Harness onSend={vi.fn()} />);
    speech.current.isListening = true;
    fireEvent.click(screen.getByLabelText("Talk to the Coach"));
    rerender(<Harness onSend={vi.fn()} disabled />);
    expect(speech.current.cancelListening).toHaveBeenCalled();
    expect(screen.queryByText("Listening hands-free")).toBeNull();
  });

  it("sends once, however many times Send is tapped", () => {
    const onSend = vi.fn();
    const { rerender } = renderComponent(<Harness onSend={onSend} />);
    speech.current.isListening = true;
    fireEvent.click(screen.getByLabelText("Talk to the Coach"));
    hear("a smoothie", { isListening: true });
    rerender(<Harness onSend={onSend} />);
    fireEvent.click(screen.getByLabelText("Send what you said"));
    fireEvent.click(screen.getByLabelText("Send what you said"));
    hear("a smoothie", { isListening: false, isFinal: true });
    rerender(<Harness onSend={onSend} />);
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe("the mic while a step is open", () => {
  it("a tap switches listening on and off; it does not talk to the Coach", () => {
    const toggle = vi.fn();
    const view = (on: boolean) => (
      <Harness onSend={vi.fn()} listen={{ on, toggle }} />
    );
    const { rerender } = renderComponent(view(false));
    fireEvent.click(
      screen.getByRole("button", { name: "Listen for next and repeat" }),
    );
    expect(toggle).toHaveBeenCalledOnce();
    rerender(view(true));
    fireEvent.click(
      screen.getByRole("button", { name: "Listening. Tap to stop" }),
    );
    expect(toggle).toHaveBeenCalledTimes(2);
    expect(speech.current.startListening).not.toHaveBeenCalled();
  });

  it("can still be held to ask, and then its tap sends", () => {
    const toggle = vi.fn();
    renderComponent(<Harness onSend={vi.fn()} listen={{ on: true, toggle }} />);
    gesture("hold");
    gesture("slide up");
    fireEvent.click(screen.getByRole("button", { name: "Send what you said" }));
    expect(toggle).not.toHaveBeenCalled();
    expect(speech.current.cancelListening).toHaveBeenCalled();
  });
});

describe("letting go quickly, or saying nothing", () => {
  const noSpeech = () => {
    speech.current = {
      ...speech.current,
      isListening: false,
      errorKind: "no-speech",
    } as typeof speech.current;
  };

  it("waits for the last words when let go before the first ones show", () => {
    const onSend = vi.fn();
    const { rerender } = renderComponent(<Harness onSend={onSend} />);
    gesture("hold");
    hear("", { isListening: true });
    rerender(<Harness onSend={onSend} />);
    gesture("let go");
    expect(speech.current.stopListening).toHaveBeenCalled();
    hear("a soup", { isListening: false, isFinal: true });
    rerender(<Harness onSend={onSend} />);
    expect(onSend).toHaveBeenCalledWith("a soup");
  });

  it("sends nothing and says so when nothing was heard after all", () => {
    const onSend = vi.fn();
    const onError = vi.fn();
    const view = () => <Harness onSend={onSend} onError={onError} />;
    const { rerender } = renderComponent(view());
    gesture("hold");
    hear("", { isListening: true });
    rerender(view());
    gesture("let go");
    noSpeech();
    rerender(view());
    expect(onSend).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("Didn't catch that. Try again.");
  });

  it("says so when the recognizer just ends with no words", () => {
    const onSend = vi.fn();
    const onError = vi.fn();
    const view = () => <Harness onSend={onSend} onError={onError} />;
    const { rerender } = renderComponent(view());
    gesture("hold");
    hear("", { isListening: true });
    rerender(view());
    gesture("let go");
    hear("", { isListening: false });
    rerender(view());
    expect(onSend).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      "Didn't catch that. Try again.",
    );
  });

  it("says so when a hands-free turn hears nothing", () => {
    const onError = vi.fn();
    const view = () => <Harness onSend={vi.fn()} onError={onError} />;
    speech.current.isListening = true;
    const { rerender } = renderComponent(view());
    fireEvent.click(screen.getByLabelText("Talk to the Coach"));
    noSpeech();
    rerender(view());
    expect(onError).toHaveBeenCalledWith("Didn't catch that. Try again.");
    expect(screen.queryByText("Listening hands-free")).toBeNull();
  });
});
