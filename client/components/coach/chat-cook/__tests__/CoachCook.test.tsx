// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo, Alert, BackHandler, Keyboard } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderComponent } from "../../../../../test/utils/render-component";
import {
  endChatCook,
  getChatCook,
  markCookFromPage,
  setCookCard,
  startChatCook,
  tapCookTimer,
  useChatCook,
} from "@/lib/chat-cook-session";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { cookCards } from "@/lib/cook-mode-utils";
import { ringsWhileOpen } from "@/lib/cook-timer-rings";
import CoachCookPanel from "../CoachCookPanel";
import { CoachCookAlarm } from "../CoachCookAlarm";
import { CoachCookDock } from "../CoachCookDock";

const { recipe, tts, phone, reader, keepAwake } = vi.hoisted(() => ({
  phone: { stop: vi.fn(async () => {}) },
  recipe: { value: {} as Record<string, unknown> },
  tts: { speak: vi.fn(), stop: vi.fn(), isSpeaking: false },
  reader: { on: false },
  keepAwake: vi.fn(),
}));
vi.mock("@/hooks/useCookRecipe", () => ({
  useCookRecipe: () => recipe.value,
}));
vi.mock("expo-speech", () => phone);
vi.mock("../CookRingNote", () => ({ CookRingNote: () => <p>ring note</p> }));
vi.mock("@/hooks/useTTS", () => ({ useTTS: () => tts }));
vi.mock("@/lib/a11y-focus", () => ({ focusForScreenReader: vi.fn() }));
vi.mock("expo-keep-awake", () => ({ useKeepAwake: keepAwake }));
vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({
    screenReaderEnabled: reader.on,
    reducedMotion: false,
  }),
}));

const INGREDIENTS = [
  { name: "kidney beans", quantity: "2", unit: "cups" },
  { name: "onion", quantity: "1", unit: null },
];
const loaded = {
  title: "Bean chili",
  cards: cookCards({
    ingredients: INGREDIENTS,
    instructions: ["Chop the onion.", "Add the beans. Simmer for 8 minutes."],
  }),
  ingredients: [
    { name: "kidney beans", line: "2 cups kidney beans" },
    { name: "onion", line: "1 onion" },
  ],
  scaledFrom: null as number | null,
  isLoading: false,
  isOffline: false,
  isError: false,
  refetch: vi.fn(),
};

const onDock = vi.fn();
const onOpen = vi.fn();
function Cooking({
  quiet = false,
  docked = false,
  focused = true,
  active = true,
  takeFocus = false,
  disabled = false,
  heard = null,
}: {
  quiet?: boolean;
  docked?: boolean;
  focused?: boolean;
  active?: boolean;
  takeFocus?: boolean;
  disabled?: boolean;
  heard?: React.ComponentProps<typeof CoachCookPanel>["heard"];
}) {
  const cook = useChatCook();
  if (!cook) return <p>chat</p>;
  return (
    <>
      <CoachCookAlarm cook={cook} focused={focused} quiet={quiet} />
      {docked ? (
        <CoachCookDock
          cook={cook}
          onOpen={onOpen}
          takeFocus={takeFocus}
          disabled={disabled}
        />
      ) : (
        <CoachCookPanel
          cook={cook}
          onDock={onDock}
          active={active}
          focused={focused}
          quiet={quiet}
          heard={heard}
        />
      )}
    </>
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const said = () =>
  vi
    .mocked(AccessibilityInfo.announceForAccessibility)
    .mock.calls.map((c) => c[0]);

describe("cooking in the chat", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    recipe.value = loaded;
    reader.on = false;
    tts.isSpeaking = false;
    endChatCook();
    startChatCook({
      recipeId: 7,
      recipeType: "community",
      title: "Bean chili",
      servings: null,
    });
    return () => vi.useRealTimers();
  });

  it("keeps the docked step shut while it is told to", () => {
    onOpen.mockClear();
    const view = renderComponent(<Cooking docked disabled />);
    press(/^Bean chili/);
    expect(onOpen).not.toHaveBeenCalled();
    view.rerender(<Cooking docked />);
    press(/^Bean chili/);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("walks through the recipe one step at a time, to Done", () => {
    renderComponent(<Cooking />);
    expect(screen.getByText("Get ready")).toBeTruthy();
    expect(screen.getByText("2 cups kidney beans")).toBeTruthy();
    expect(screen.getAllByRole("header")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /^Back, / })).toBeNull();
    press("Next step");
    expect(screen.getByText("Chop the onion.")).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    // One heading: the card's, not every line of the recipe.
    expect(screen.getAllByRole("header")).toHaveLength(1);
    expect(said()).toContain("Step 1 of 2. Chop the onion.");
    press("Next step");
    expect(
      screen.getByLabelText("For this step: 2 cups kidney beans"),
    ).toBeTruthy();
    press(/^Back, /);
    expect(screen.getByText("Chop the onion.")).toBeTruthy();
    press("Next step");
    press("Done cooking");
    expect(getChatCook()).toBeNull();
    expect(screen.getByText("chat")).toBeTruthy();
  });

  it("starts, pauses, carries on and cancels a step's timer", async () => {
    setCookCard(2);
    renderComponent(<Cooking />);
    expect(screen.getByText("8:00")).toBeTruthy();
    press("Start the 8 min timer");
    await later(60_000);
    expect(screen.getByText("7:00")).toBeTruthy();
    press("Pause timer, 7 minutes left");
    await later(60_000);
    expect(screen.getByText("7:00")).toBeTruthy();
    press("Carry on with the timer, 7 minutes left");
    // At once, not a moment later: a minute went by while it was paused.
    expect(screen.getByText("7:00")).toBeTruthy();
    await later(1_000);
    press(/^Pause timer, 6 minutes 59 seconds/);
    press("Cancel the 8 min timer");
    expect(button("Start the 8 min timer")).toBeTruthy();
  });

  it("talks about ringing under a timer, only while one runs", () => {
    setCookCard(2);
    renderComponent(<Cooking />);
    expect(screen.queryByText("ring note")).toBeNull();
    press("Start the 8 min timer");
    expect(screen.getByText("ring note")).toBeTruthy();
    press(/^Pause timer/);
    expect(screen.queryByText("ring note")).toBeNull();
  });

  it("keeps the phone's own ring hidden while it says timers itself", () => {
    const ring = { type: "cook-timer" };
    const view = renderComponent(<Cooking docked focused={false} />);
    expect(ringsWhileOpen(ring)).toBe(false);
    view.unmount();
    expect(ringsWhileOpen(ring)).toBe(true);
  });

  it("calls out a timer once when it ends, on another step too", async () => {
    setCookCard(2);
    renderComponent(<Cooking />);
    press("Start the 8 min timer");
    press(/^Back, /);
    expect(button(/^Step 2 timer, 8 minutes left/)).toBeTruthy();
    await later(481_000);
    expect(screen.getByText("Timer done: 8 min (step 2)")).toBeTruthy();
    expect(tts.speak).toHaveBeenCalledTimes(1);
    expect(tts.speak.mock.calls[0][1]).toBe("Timer done: 8 min (step 2)");
    await later(60_000);
    expect(tts.speak).toHaveBeenCalledTimes(1);
    press("Dismiss the timer notice");
    expect(screen.queryByText(/^Timer done/)).toBeNull();
  });

  it("does not speak into the microphone, but still shows the notice", async () => {
    setCookCard(2);
    renderComponent(<Cooking quiet />);
    press("Start the 8 min timer");
    await later(481_000);
    expect(screen.getByText(/^Timer done/)).toBeTruthy();
    expect(tts.speak).not.toHaveBeenCalled();
  });

  it("shows the right time from the first tap, after a wait at the step", async () => {
    setCookCard(2);
    renderComponent(<Cooking />);
    await later(90_000);
    press("Start the 8 min timer");
    expect(button("Pause timer, 8 minutes left")).toBeTruthy();
  });

  it("keeps the first notice when a second timer ends", async () => {
    tapCookTimer("1:0", { seconds: 60, label: "1 min" }, 1);
    tapCookTimer("2:0", { seconds: 480, label: "8 min" }, 2);
    renderComponent(<Cooking docked />);
    await later(61_000);
    await later(420_000);
    expect(
      screen.getByText("Timer done: 1 min (step 1), 8 min (step 2)"),
    ).toBeTruthy();
    // Said one at a time.
    expect(tts.speak.mock.calls.map((c) => c[1])).toEqual([
      "Timer done: 1 min (step 1)",
      "Timer done: 8 min (step 2)",
    ]);
  });

  it("calls out a timer over a step being read, not after it", async () => {
    tapCookTimer("2:0", { seconds: 60, label: "1 min" }, 2);
    renderComponent(<Cooking docked />);
    await later(61_000);
    expect(phone.stop).toHaveBeenCalledTimes(1);
    expect(phone.stop.mock.invocationCallOrder[0]).toBeLessThan(
      tts.speak.mock.invocationCallOrder[0],
    );
  });

  it("stops calling out a timer once the microphone is on", () => {
    const view = renderComponent(<Cooking docked />);
    tts.isSpeaking = true;
    view.rerender(<Cooking docked quiet />);
    expect(tts.stop).toHaveBeenCalled();
  });

  it("shows, but does not call out, a timer that ended long ago", async () => {
    tapCookTimer("2:0", { seconds: 60, label: "1 min" }, 2, Date.now() - 6e5);
    renderComponent(<Cooking />);
    await later(100);
    expect(screen.getByText("Timer done: 1 min (step 2)")).toBeTruthy();
    expect(tts.speak).not.toHaveBeenCalled();
  });

  it("reads the step aloud again on each Repeat", () => {
    setCookCard(1);
    renderComponent(<Cooking />);
    press("Repeat this step out loud");
    press("Repeat this step out loud");
    const [first, second] = tts.speak.mock.calls;
    expect(first[1]).toBe("Step 1 of 2. Chop the onion.");
    expect(second[1]).toBe(first[1]);
    // The same id twice would switch the reading off.
    expect(second[0]).not.toBe(first[0]);
    tts.isSpeaking = true;
    press("Next step");
    expect(tts.stop).toHaveBeenCalled();
  });

  it("does not cut off a timer's call-out when the step changes", () => {
    renderComponent(<Cooking />);
    press("Next step");
    expect(tts.stop).not.toHaveBeenCalled();
  });

  it("does not read a step into the microphone", () => {
    setCookCard(1);
    renderComponent(<Cooking quiet />);
    press("Repeat this step out loud");
    expect(tts.speak).not.toHaveBeenCalled();
  });

  it("says that the step's own words are for other servings", () => {
    startChatCook({
      recipeId: 7,
      recipeType: "community",
      title: "Bean chili",
      servings: 8,
    });
    setCookCard(2);
    recipe.value = { ...loaded, scaledFrom: 4 };
    const view = renderComponent(<Cooking />);
    const note = "This step is worded for 4 servings. You're cooking 8.";
    expect(screen.getByText(note)).toBeTruthy();
    press("Repeat this step out loud");
    expect(tts.speak.mock.calls[0][1]).toContain(note);
    press(/^Back, /);
    // "Chop the onion" may well mean an amount without a figure.
    press("Repeat this step out loud");
    expect(tts.speak.mock.calls[1][1]).toContain(note);
    press(/^Back, /);
    expect(screen.queryByText(note)).toBeNull();
    press("Next step");
    recipe.value = { ...loaded, scaledFrom: 1 };
    view.rerender(<Cooking />);
    expect(screen.getByText(/worded for 1 serving\. /)).toBeTruthy();
  });

  it("gives the step the room when it opens over the keyboard", () => {
    const up = vi.spyOn(Keyboard, "isVisible").mockReturnValue(true);
    renderComponent(<Cooking />);
    expect(screen.queryByRole("button", { name: "Next step" })).toBeNull();
    up.mockRestore();
  });

  it("leaves the reading to a screen reader that is on", () => {
    reader.on = true;
    setCookCard(1);
    renderComponent(<Cooking />);
    press("Repeat this step out loud");
    expect(tts.speak).not.toHaveBeenCalled();
    expect(said()).toContain("Step 1 of 2. Chop the onion.");
  });

  it("goes back to the chat from its button and Android's Back", () => {
    const listen = vi.spyOn(BackHandler, "addEventListener");
    renderComponent(<Cooking />);
    press("Back to the chat");
    expect(onDock).toHaveBeenCalledTimes(1);
    const [, back] = listen.mock.calls[0] as unknown as [string, () => boolean];
    expect(back()).toBe(true);
    expect(onDock).toHaveBeenCalledTimes(2);
  });

  it("shows the servings note on every step, but says it only where it helps", () => {
    startChatCook({
      recipeId: 7,
      recipeType: "community",
      title: "Bean chili",
      servings: 8,
    });
    const steps = ["Stir and wait.", "Add 2 of them."];
    recipe.value = {
      ...loaded,
      cards: cookCards({ ingredients: [], instructions: steps }),
      scaledFrom: 4,
    };
    renderComponent(<Cooking />);
    const note = "This step is worded for 4 servings. You're cooking 8.";
    expect(screen.getByText(note)).toBeTruthy();
    press("Repeat this step out loud");
    expect(tts.speak.mock.calls[0][1]).toBe("Step 1 of 2. Stir and wait.");
    press("Next step");
    press("Repeat this step out loud");
    expect(tts.speak.mock.calls[1][1]).toContain(note);
  });

  it("asks before leaving a recipe without steps gives up a timer", () => {
    const ask = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    tapCookTimer("2:0", { seconds: 480, label: "8 min" }, 2);
    recipe.value = { ...loaded, cards: [], ingredients: [] };
    renderComponent(<Cooking />);
    const ways = screen.getAllByRole("button", { name: "Back to the chat" });
    fireEvent.click(ways[ways.length - 1]);
    expect(ask.mock.calls[0]?.[0]).toBe("Stop cooking Bean chili?");
    expect(getChatCook()).not.toBeNull();
  });

  it("offers a way out when the recipe fails or has no steps", () => {
    recipe.value = { ...loaded, cards: [], ingredients: [], isError: true };
    const view = renderComponent(<Cooking />);
    press("Try again");
    expect(loaded.refetch).toHaveBeenCalled();
    recipe.value = { ...loaded, cards: [], ingredients: [] };
    view.rerender(<Cooking />);
    expect(screen.getByText(/no steps to cook from/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next step" })).toBeNull();
    expect(said()).toEqual([
      "The recipe didn't load.",
      "This recipe has no steps to cook from.",
    ]);
  });

  it("keeps the recipe and its timers when it can't be read offline", () => {
    recipe.value = { ...loaded, cards: [], ingredients: [], isOffline: true };
    renderComponent(<Cooking />);
    expect(screen.getByText(/^You're offline/)).toBeTruthy();
    expect(screen.queryByText(/no steps/)).toBeNull();
    // Only the way to the chat, which leaves it docked.
    press("Back to the chat");
    expect(getChatCook()).not.toBeNull();
  });

  it("asks before Done or stop gives up a timer", () => {
    const ask = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    setCookCard(2);
    tapCookTimer("2:0", { seconds: 480, label: "8 min" }, 2);
    const view = renderComponent(<Cooking />);
    press("Done cooking");
    view.rerender(<Cooking docked />);
    press("Stop cooking Bean chili");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[0].slice(0, 2)).toEqual([
      "Stop cooking Bean chili?",
      "Its timers will be cancelled.",
    ]);
    expect(getChatCook()?.timers).toHaveLength(1);
    act(() => void ask.mock.calls[1][2]?.[1].onPress?.());
    expect(getChatCook()).toBeNull();
    ask.mockRestore();
  });

  it("docks as one line: the step, the timer that ends first, and stop", async () => {
    setCookCard(2);
    tapCookTimer("2:0", { seconds: 480, label: "8 min" }, 2);
    tapCookTimer("1:0", { seconds: 60, label: "1 min" }, 1);
    renderComponent(<Cooking docked />);
    await later(1_000);
    expect(screen.getByText("0:59")).toBeTruthy();
    press("Bean chili, step 2 of 2, timer, 59 seconds left");
    expect(onOpen).toHaveBeenCalled();
  });

  it("stops from the bar at once with no timer set", () => {
    renderComponent(<Cooking docked />);
    press("Stop cooking Bean chili");
    expect(getChatCook()).toBeNull();
  });

  it("takes a screen reader to the bar only when asked to", () => {
    vi.mocked(focusForScreenReader).mockClear();
    const view = renderComponent(<Cooking docked />);
    expect(focusForScreenReader).not.toHaveBeenCalled();
    view.unmount();
    renderComponent(<Cooking docked takeFocus />);
    expect(focusForScreenReader).toHaveBeenCalledTimes(1);
  });

  it("does what was said, once the microphone is off", () => {
    let n = 0;
    const view = renderComponent(<Cooking />);
    const say = (word: "next" | "back" | "repeat") => {
      const heard = { word, n: ++n };
      view.rerender(<Cooking quiet heard={heard} />);
      tts.speak.mockClear();
      tts.stop.mockClear();
      view.rerender(<Cooking heard={heard} />);
    };
    // Nothing before the first card, and it is not "Done" after the last.
    say("back");
    expect(getChatCook()?.card).toBe(0);
    expect(tts.speak.mock.calls[0][1]).toBe("This is the start.");
    say("next");
    say("next");
    expect(getChatCook()?.card).toBe(2);
    expect(tts.speak).not.toHaveBeenCalled();
    say("next");
    expect(getChatCook()?.card).toBe(2);
    expect(tts.speak.mock.calls[0][1]).toBe("That was the last step.");
    say("back");
    expect(getChatCook()?.card).toBe(1);
    tts.isSpeaking = true;
    say("repeat");
    expect(tts.speak.mock.calls[0][1]).toBe("Step 1 of 2. Chop the onion.");
    // Turning the microphone off silences the phone: that came first.
    expect(tts.stop.mock.invocationCallOrder[0]).toBeLessThan(
      tts.speak.mock.invocationCallOrder[0],
    );
    view.rerender(<Cooking quiet heard={{ word: "repeat", n }} />);
    view.rerender(<Cooking heard={{ word: "repeat", n }} />);
    expect(tts.speak).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ isLoading: true }, "Still getting the recipe."],
    [{ isError: true }, "The recipe didn't load."],
    [{}, "This recipe has no steps to cook from."],
  ])("answers a word with no step to show: %o", (state, answer) => {
    recipe.value = { ...loaded, cards: [], ...state };
    const view = renderComponent(<Cooking />);
    view.rerender(<Cooking heard={{ word: "next", n: 1 }} />);
    expect(tts.speak.mock.calls.map((c) => c[1])).toEqual([answer]);
  });

  it("does not repeat an old word when the step opens again", () => {
    renderComponent(<Cooking heard={{ word: "next", n: 3 }} />);
    expect(getChatCook()?.card).toBe(0);
  });

  it("takes a screen reader to the step, once a page over it has gone", async () => {
    vi.mocked(focusForScreenReader).mockClear();
    const view = renderComponent(<Cooking focused={false} />);
    expect(focusForScreenReader).not.toHaveBeenCalled();
    view.rerender(<Cooking />);
    // The page is still sliding away: asked now, it would be ignored.
    expect(focusForScreenReader).not.toHaveBeenCalled();
    await later(1000);
    expect(focusForScreenReader).toHaveBeenCalledTimes(1);

    // Back to the week, which opens over the step again.
    view.rerender(<Cooking focused={false} />);
    view.rerender(<Cooking active={false} />);
    await later(1000);
    expect(focusForScreenReader).toHaveBeenCalledTimes(1);
  });

  it("waits for a recipe's page to go when cooking started there", async () => {
    vi.mocked(focusForScreenReader).mockClear();
    // The step and the way back to the chat are drawn at once.
    markCookFromPage();
    const view = renderComponent(<Cooking />);
    expect(focusForScreenReader).not.toHaveBeenCalled();
    await later(1000);
    expect(focusForScreenReader).toHaveBeenCalledTimes(1);

    // Only that once.
    view.unmount();
    renderComponent(<Cooking />);
    expect(focusForScreenReader).toHaveBeenCalledTimes(2);
  });

  it("keeps the screen awake only while the chat is in front", () => {
    const view = renderComponent(<Cooking focused={false} />);
    expect(keepAwake).not.toHaveBeenCalled();
    view.rerender(<Cooking focused />);
    expect(keepAwake).toHaveBeenCalled();
  });
});
