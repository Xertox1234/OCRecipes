import { AccessibilityInfo, type ViewInstance } from "react-native";
import { focusForScreenReader } from "../a11y-focus";

describe("focusForScreenReader", () => {
  const send = vi.fn();
  beforeEach(() => {
    send.mockClear();
    (
      AccessibilityInfo as unknown as { sendAccessibilityEvent: unknown }
    ).sendAccessibilityEvent = send;
  });

  it("moves the screen reader to the mounted view", () => {
    // Only its identity matters: the helper hands it to the event.
    const node = {} as unknown as ViewInstance;
    focusForScreenReader({ current: node });
    expect(send).toHaveBeenCalledWith(node, "focus");
  });

  it("does nothing for a view that is not mounted", () => {
    focusForScreenReader({ current: null });
    expect(send).not.toHaveBeenCalled();
  });
});
