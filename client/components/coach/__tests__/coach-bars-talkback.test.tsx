// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import CoachVoiceCallBar from "../CoachVoiceCallBar";

/**
 * The "+" menu is drawn in the chat, not a Modal, so on Android the bar
 * behind it must hide itself from TalkBack while it is open. The test
 * mocks map importantForAccessibility="no-hide-descendants" to aria-hidden.
 */
describe("Coach voice-call bar behind the + menu", () => {
  it("the voice-call bar hides its End call from TalkBack when asked", () => {
    const { rerender } = renderComponent(
      <CoachVoiceCallBar status="live" minutesLeft={5} onStop={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "End voice call" })).toBeTruthy();
    rerender(
      <CoachVoiceCallBar
        status="live"
        minutesLeft={5}
        onStop={vi.fn()}
        importantForAccessibility="no-hide-descendants"
      />,
    );
    expect(screen.queryByRole("button", { name: "End voice call" })).toBeNull();
  });
});
