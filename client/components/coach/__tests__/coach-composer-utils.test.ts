import { describe, expect, it } from "vitest";
import {
  behindPlusMenuA11y,
  briefAnswersVisible,
  composerControls,
  plusMenuItems,
} from "../coach-composer-utils";

const pro = {
  isCoachPro: true,
  hasDraft: false,
  isListening: false,
  screenReaderEnabled: false,
  handsFreeOff: true,
  voiceActive: false,
};

describe("composerControls", () => {
  it("at rest on Coach Pro: the mic, and hands-free on the orange button", () => {
    expect(composerControls(pro)).toEqual({
      showMic: true,
      orange: "hands-free",
    });
  });

  // Owner ruling 2026-12-15: the mic is dictation like Apple's, adding to
  // what is typed. It found the mic gone once text was in the field.
  it("while typing: the mic stays beside Send, so dictation can add to the text", () => {
    expect(composerControls({ ...pro, hasDraft: true })).toEqual({
      showMic: true,
      orange: "send",
    });
  });

  it("while the mic fills the field, the mic stays so it can be stopped", () => {
    const c = composerControls({ ...pro, hasDraft: true, isListening: true });
    expect(c.showMic).toBe(true);
    expect(c.orange).toBe("send");
  });

  it("while hands-free runs, the mic stays (it ends hands-free) and the orange button sends", () => {
    const c = composerControls({
      ...pro,
      handsFreeOff: false,
      hasDraft: true,
    });
    expect(c.showMic).toBe(true);
    expect(c.orange).toBe("send");
  });

  it("with a screen reader on and an empty field: no orange button (hands-free is hidden there, and a dimmed Send says nothing)", () => {
    expect(composerControls({ ...pro, screenReaderEnabled: true }).orange).toBe(
      "none",
    );
    expect(
      composerControls({ ...pro, screenReaderEnabled: true, hasDraft: true })
        .orange,
    ).toBe("send");
  });

  it("while hands-free runs with an empty field: no orange button", () => {
    expect(composerControls({ ...pro, handsFreeOff: false }).orange).toBe(
      "none",
    );
  });

  it("during a voice call: no mic; Send only once something is typed", () => {
    const c = composerControls({ ...pro, voiceActive: true });
    expect(c.showMic).toBe(false);
    expect(c.orange).toBe("none");
    expect(
      composerControls({ ...pro, voiceActive: true, hasDraft: true }).orange,
    ).toBe("send");
  });

  it("on the free plan: no Coach Pro mic, and the orange button is Send", () => {
    expect(composerControls({ ...pro, isCoachPro: false })).toEqual({
      showMic: false,
      orange: "send",
    });
  });
});

describe("plusMenuItems", () => {
  it("lists the three camera choices, in the mockup's order", () => {
    expect(plusMenuItems({ canScan: true, showVoiceCall: false })).toEqual([
      "camera",
      "library",
      "scan",
    ]);
  });

  it("adds the voice call last when its switch is on", () => {
    expect(plusMenuItems({ canScan: true, showVoiceCall: true })).toEqual([
      "camera",
      "library",
      "scan",
      "voice-call",
    ]);
  });

  it("leaves out the barcode without a scanner", () => {
    expect(plusMenuItems({ canScan: false, showVoiceCall: false })).toEqual([
      "camera",
      "library",
    ]);
  });
});

describe("briefAnswersVisible", () => {
  it("hides the check-in answers while the field is not focused", () => {
    expect(
      briefAnswersVisible({ fieldFocused: false, screenReaderEnabled: false }),
    ).toBe(false);
  });

  it("shows them while the field is focused", () => {
    expect(
      briefAnswersVisible({ fieldFocused: true, screenReaderEnabled: false }),
    ).toBe(true);
  });

  it("always shows them with a screen reader on, so they can be found", () => {
    expect(
      briefAnswersVisible({ fieldFocused: false, screenReaderEnabled: true }),
    ).toBe(true);
  });
});

describe("behindPlusMenuA11y", () => {
  const shown = {
    accessibilityElementsHidden: false,
    importantForAccessibility: "auto" as const,
  };

  it("hides the messages from TalkBack while the + menu is open", () => {
    // The menu is drawn in the chat, not a Modal, so Android gets no
    // focus trap for free (iOS has the menu's accessibilityViewIsModal).
    expect(behindPlusMenuA11y(shown, true)).toEqual({
      accessibilityElementsHidden: false,
      importantForAccessibility: "no-hide-descendants",
    });
  });

  it("leaves the messages as they were while the menu is closed", () => {
    expect(behindPlusMenuA11y(shown, false)).toEqual(shown);
    const hiddenBySheet = {
      accessibilityElementsHidden: true,
      importantForAccessibility: "no-hide-descendants" as const,
    };
    expect(behindPlusMenuA11y(hiddenBySheet, false)).toEqual(hiddenBySheet);
  });
});
