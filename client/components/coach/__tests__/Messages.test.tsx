// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { FadeIn, FadeInUp } from "react-native-reanimated";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { CoachWords, UnsentWords, YourWords } from "../Messages";
import { ACCENT_IDS, themeFor } from "@/constants/accents";
import { FontFamily } from "@/constants/theme";

const { a11y, look } = vi.hoisted(() => ({
  a11y: { reducedMotion: false },
  look: {
    scheme: "light" as "light" | "dark",
    accent: "orange" as Parameters<typeof themeFor>[1],
  },
}));
vi.mock("@/hooks/useTheme", async () => {
  const accents = await import("@/constants/accents");
  return {
    useTheme: () => ({ theme: accents.themeFor(look.scheme, look.accent) }),
  };
});
vi.mock("@/hooks/useAccessibility", () => ({ useAccessibility: () => a11y }));

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
/** The closest styled text around these words. */
const looks = (words: string) => {
  let el: HTMLElement | null = screen.getByText(words);
  while (el && !el.style.fontSize) el = el.parentElement;
  return { size: el?.style.fontSize, color: el?.style.color, el };
};

beforeEach(() => {
  a11y.reducedMotion = false;
  look.scheme = "light";
  look.accent = "orange";
});
afterEach(() => vi.restoreAllMocks());

describe("YourWords", () => {
  it("sits on the right in your colour, with no bubble", () => {
    renderComponent(<YourWords text="What can I cook?" />);
    const row = screen.getByLabelText("You: What can I cook?");
    expect(row.style.alignItems).toBe("flex-end");
    const { el, size, color } = looks("What can I cook?");
    expect(size).toBe("16px");
    expect(color).toBe(rgb(themeFor("light", "orange").link));
    expect(el!.style.fontFamily).toBe(FontFamily.medium);
    expect(el!.parentElement!.style.maxWidth).toBe("80%");
    for (let n: HTMLElement | null = el; n; n = n.parentElement)
      expect(n.style.backgroundColor).toBe("");
  });

  it.each(
    ACCENT_IDS.flatMap((id) =>
      (["light", "dark"] as const).map((scheme) => [id, scheme] as const),
    ),
  )("is in the colour you picked (%s, %s)", (id, scheme) => {
    Object.assign(look, { accent: id, scheme });
    renderComponent(<YourWords text="Hi" />);
    expect(looks("Hi").color).toBe(rgb(themeFor(scheme, id).link));
  });

  it("is hidden while its words are on their way, but still read aloud", () => {
    const { rerender } = renderComponent(<YourWords text="Hi" lifting />);
    expect(looks("Hi").el!.parentElement!.style.opacity).toBe("0");
    expect(screen.getByLabelText("You: Hi")).toBeTruthy();
    rerender(<YourWords text="Hi" />);
    expect(looks("Hi").el!.parentElement!.style.opacity).not.toBe("0");
  });

  it("keeps clear of a card above it, which brings no space of its own", () => {
    renderComponent(<YourWords text="Scanned a barcode" />);
    const row = screen.getByLabelText("You: Scanned a barcode");
    expect(parseInt(row.style.marginTop, 10)).toBeGreaterThanOrEqual(12);
  });

  it("comes in only when it was just sent, and not with Reduce Motion", () => {
    const enter = vi.spyOn(
      FadeInUp as unknown as { duration: () => unknown },
      "duration",
    );
    const { unmount } = renderComponent(<YourWords text="Hi" />);
    expect(enter).not.toHaveBeenCalled();
    unmount();
    const again = renderComponent(<YourWords text="Hi" animateEntry />);
    expect(enter).toHaveBeenCalledTimes(1);
    again.unmount();
    a11y.reducedMotion = true;
    renderComponent(<YourWords text="Hi" animateEntry />);
    expect(enter).toHaveBeenCalledTimes(1);
  });
});

describe("CoachWords", () => {
  it("draws the newest reply's first sentence bigger than the rest", () => {
    renderComponent(
      <CoachWords size="newest" text="Good choice. Add rice to it." />,
    );
    expect(looks("Good choice.")).toMatchObject({
      size: "18px",
      color: rgb(themeFor("light", "orange").text),
    });
    expect(looks("Add rice to it.")).toMatchObject({
      size: "16px",
      color: rgb(themeFor("light", "orange").text),
    });
    expect(looks("Good choice.").el!.style.fontFamily).toBe(FontFamily.medium);
  });

  it("draws an older reply small and quiet, all of it alike", () => {
    renderComponent(
      <CoachWords size="older" text="Good choice. Add rice to it." />,
    );
    expect(looks("Good choice. Add rice to it.")).toMatchObject({
      size: "14px",
      color: rgb(themeFor("light", "orange").textSecondary),
    });
  });

  it("draws a reply that opens with a list at one size", () => {
    renderComponent(<CoachWords size="newest" text={"- Eggs\n- Rice"} />);
    expect(looks("Eggs").size).toBe("16px");
    expect(looks("Rice").size).toBe("16px");
  });

  it.each(["newest", "older"] as const)(
    "has no Coach mark, and is read as one piece (%s)",
    (size) => {
      renderComponent(
        <CoachWords
          size={size}
          text={"**Good** choice. See [this](https://x.test/a)."}
        />,
      );
      expect(screen.queryByTestId("coach-mark")).toBeNull();
      expect(
        screen.getByLabelText("NutriCoach: Good choice. See this."),
      ).toBeTruthy();
    },
  );

  it("draws nothing for a reply without words", () => {
    const { container } = renderComponent(<CoachWords size="newest" text="" />);
    expect(container.innerHTML).toBe("");
  });

  it("carries read aloud, the thumbs and copy as actions", () => {
    const onSpeak = vi.fn();
    const onRate = vi.fn();
    const onCopy = vi.fn();
    renderComponent(
      <CoachWords
        size="newest"
        text="Sure."
        onSpeak={onSpeak}
        isSpeaking={false}
        rating="up"
        onRate={onRate}
        onCopy={onCopy}
      />,
    );
    const props = reactProps(screen.getByLabelText("NutriCoach: Sure.")) as {
      accessibilityActions: { name: string; label: string }[];
      onAccessibilityAction: (e: object) => void;
    };
    expect(props.accessibilityActions.map((a) => a.label)).toEqual([
      "Read aloud",
      "Remove helpful rating",
      "Rate not helpful",
      "Copy",
    ]);
    act(() => {
      for (const { name } of props.accessibilityActions)
        props.onAccessibilityAction({ nativeEvent: { actionName: name } });
    });
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onRate.mock.calls).toEqual([["up"], ["down"]]);
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it("offers no thumbs where the reply can't be rated", () => {
    renderComponent(<CoachWords size="newest" text="Sure." />);
    expect(
      reactProps(screen.getByLabelText("NutriCoach: Sure."))
        .accessibilityActions,
    ).toBeUndefined();
  });

  it("fades in only while it arrives", () => {
    const enter = vi.spyOn(
      FadeIn as unknown as { duration: () => unknown },
      "duration",
    );
    const { unmount } = renderComponent(
      <CoachWords size="newest" text="Sure." />,
    );
    expect(enter).not.toHaveBeenCalled();
    unmount();
    renderComponent(<CoachWords size="newest" text="Sure." animateEntry />);
    expect(enter).toHaveBeenCalledTimes(1);
  });
});

describe("UnsentWords", () => {
  const onRetry = vi.fn();
  const onEdit = vi.fn();
  const draw = (over: Partial<React.ComponentProps<typeof UnsentWords>> = {}) =>
    renderComponent(
      <UnsentWords
        id="send-1"
        text="A soup"
        reason="Not sent. No signal."
        canRetry
        busy={false}
        onRetry={onRetry}
        onEdit={onEdit}
        {...over}
      />,
    );
  beforeEach(() => {
    onRetry.mockClear();
    onEdit.mockClear();
  });

  it("keeps your words on the right, faded, with the reason under them", () => {
    draw();
    const { size, color, el } = looks("A soup");
    expect(size).toBe("16px");
    expect(color).toBe(rgb(themeFor("light", "orange").textSecondary));
    expect(el!.style.maxWidth).toBe("80%");
    expect(screen.getByText("Not sent. No signal.")).toBeTruthy();
    const row = screen.getByTestId("unsent-send-1");
    expect(row.style.alignItems).toBe("flex-end");
  });

  it.each([
    ["Something went wrong. Please try again.", "Something went wrong."],
    [
      "The Coach couldn't answer just now. Try again.",
      "The Coach couldn't answer just now.",
    ],
    // Says when: that stays.
    ["Wait a moment and try again.", "Wait a moment and try again."],
  ])("doesn't say what its button says: %s", (reason, shown) => {
    draw({ reason });
    expect(screen.getByText(shown)).toBeTruthy();
  });

  it("keeps the whole reason when there is no button", () => {
    draw({ reason: "It broke. Try again.", canRetry: false });
    expect(screen.getByText("It broke. Try again.")).toBeTruthy();
  });

  it("is sent again by its own button", () => {
    draw();
    const again = screen.getByRole("button", { name: "Try again" });
    fireEvent.click(again);
    expect(onRetry.mock.calls).toEqual([["send-1"]]);
    expect(onEdit).not.toHaveBeenCalled();
    expect(looks("Try again").color).toBe(
      rgb(themeFor("light", "orange").link),
    );
  });

  it("waits while another message is on its way", () => {
    draw({ busy: true });
    const again = screen.getByRole("button", { name: "Try again" });
    fireEvent.click(again);
    expect(onRetry).not.toHaveBeenCalled();
    expect(again.getAttribute("aria-disabled")).toBe("true");
  });

  it("has no button when trying again can't work", () => {
    draw({ canRetry: false });
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("goes back to the message box by a tap, or an action you can hear", () => {
    draw();
    fireEvent.click(screen.getByText("A soup"));
    expect(onEdit.mock.calls).toEqual([["send-1"]]);
    const words = reactProps(
      screen.getByLabelText("You, not sent: A soup"),
    ) as {
      accessibilityActions: object[];
      onAccessibilityAction: (e: object) => void;
    };
    expect(words.accessibilityActions).toEqual([
      { name: "edit", label: "Edit" },
    ]);
    act(() =>
      words.onAccessibilityAction({ nativeEvent: { actionName: "edit" } }),
    );
    expect(onEdit).toHaveBeenCalledTimes(2);
  });
});
