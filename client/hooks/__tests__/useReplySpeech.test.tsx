// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { AccessibilityInfo, Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStreamTextStore } from "../useCoachStream";
import { useReplySpeech } from "../useReplySpeech";

describe("useReplySpeech", () => {
  const before = Platform.OS;
  let said: string[] = [];
  beforeEach(() => {
    said = [];
    vi.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(
      (words) => void said.push(words),
    );
    vi.spyOn(
      AccessibilityInfo,
      "announceForAccessibilityWithOptions",
    ).mockImplementation((words, how) => {
      // VoiceOver drops what it is saying for one that doesn't wait.
      expect(how.queue).toBe(true);
      said.push(words);
    });
  });
  afterEach(() => {
    Platform.OS = before;
    vi.restoreAllMocks();
  });

  function setup(os: "ios" | "android", focused = true) {
    Platform.OS = os;
    const store = createStreamTextStore();
    const { result } = renderHook(() => useReplySpeech(store, focused));
    const type = (words: string) => act(() => store.setContent(words));
    const step = (words: string) => act(() => store.setStatus(words));
    return { speech: () => result.current, type, step };
  }

  it("says that waiting has begun, then each step once", () => {
    const { speech, step } = setup("ios");
    act(() => speech().begin());
    step("Thinking…");
    step("Checking your pantry");
    step("Checking your pantry");
    step("");
    expect(said).toEqual(["Your Coach is thinking", "Checking your pantry"]);
  });

  it("leaves the start to whoever says something else there", () => {
    const { speech, step } = setup("android");
    act(() => speech().begin({ quiet: true }));
    step("Thinking…");
    step("Checking your pantry");
    expect(said).toEqual(["Checking your pantry"]);
  });

  it("reads a reply sentence by sentence on an iPhone", () => {
    const { speech, type } = setup("ios");
    act(() => speech().begin({ quiet: true }));
    type("Eat more bea");
    expect(said).toEqual([]);
    type("Eat more beans. They");
    expect(said).toEqual(["Eat more beans."]);
    type("Eat more beans. They keep well! And");
    act(() => speech().finish("Eat more beans. They keep well! And rice."));
    expect(said).toEqual(["Eat more beans.", "They keep well!", "And rice."]);
  });

  it("doesn't read a list's number on its own", () => {
    const { speech, type } = setup("ios");
    act(() => speech().begin({ quiet: true }));
    type("1. Soak");
    expect(said).toEqual([]);
    type("1. Soak them. 2");
    expect(said).toEqual(["1. Soak them."]);
  });

  it("reads the whole reply once on Android", () => {
    const { speech, type } = setup("android");
    act(() => speech().begin({ quiet: true }));
    type("Eat more beans. They");
    act(() => speech().finish("Eat more beans. They keep."));
    expect(said).toEqual(["Eat more beans. They keep."]);
  });

  it("starts over for words that replace the reply", () => {
    const { speech, type } = setup("ios");
    act(() => speech().begin({ quiet: true }));
    type("Eat more beans. They");
    type("");
    type("Please talk to someone. We");
    expect(said).toEqual(["Eat more beans.", "Please talk to someone."]);
  });

  it("reads the next reply from its start, though it opens the same", () => {
    const { speech, type } = setup("ios");
    act(() => speech().begin({ quiet: true }));
    type("Sure. Beans");
    act(() => speech().finish("Sure. Beans"));
    said.length = 0;
    act(() => speech().begin({ quiet: true }));
    type("");
    type("Sure. Rice");
    expect(said).toEqual(["Sure."]);
  });

  it("adds what was logged, and says a card came alone", () => {
    const { speech } = setup("ios");
    act(() => speech().begin({ quiet: true }));
    act(() => speech().finish("There.", { logged: "Logged 1 apple." }));
    act(() => speech().finish("", { logged: "Logged 1 pear." }));
    act(() => speech().finish("", { cards: true }));
    act(() => speech().finish(""));
    expect(said).toEqual([
      "There. Logged 1 apple.",
      "Logged 1 pear.",
      "Your Coach sent a card",
    ]);
  });

  it("is quiet on another page, and after a reply that failed", () => {
    const away = setup("ios", false);
    act(() => away.speech().begin({ quiet: true }));
    away.step("Checking your pantry");
    away.type("Eat more beans. They");
    // "Coach replied" says it there.
    act(() => away.speech().finish("Eat more beans. They keep."));
    const failed = setup("ios");
    act(() => failed.speech().begin({ quiet: true }));
    act(() => failed.speech().stop());
    failed.type("Eat more beans. They");
    expect(said).toEqual([]);
  });
});
