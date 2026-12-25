// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import {
  AI_RECIPIENTS,
  AI_SHARED_DATA,
  AI_SHARING_VERSION,
  type AiSharingStatus,
} from "@shared/lib/ai-sharing";

import { renderComponent } from "../../../test/utils/render-component";
import AiSharingScreen from "../AiSharingScreen";

const { mockAnswer, mockToast, nav, sharing } = vi.hoisted(() => ({
  mockAnswer: vi.fn(),
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  nav: { canGoBack: vi.fn(), goBack: vi.fn() },
  sharing: { status: undefined as AiSharingStatus | undefined },
}));

vi.mock("@/hooks/useAiSharing", () => ({
  useAiSharing: () => ({ status: sharing.status, answer: mockAnswer }),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => mockToast }));
vi.mock("@react-navigation/native", () => ({ useNavigation: () => nav }));
vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn() },
}));

// Privacy audit H3: the app names the AI companies and asks before sending.
describe("AiSharingScreen", () => {
  beforeEach(() => {
    mockAnswer.mockReset().mockResolvedValue(undefined);
    sharing.status = undefined;
    nav.canGoBack.mockReset().mockReturnValue(false);
    nav.goBack.mockReset();
    mockToast.info.mockReset();
    mockToast.error.mockReset();
  });

  it("names every recipient and everything that is sent", () => {
    renderComponent(<AiSharingScreen />);

    for (const { name } of AI_RECIPIENTS) {
      expect(screen.getByText(name)).toBeDefined();
    }
    for (const item of AI_SHARED_DATA) {
      expect(screen.getByText(`• ${item}`)).toBeDefined();
    }
  });

  it("says why it asks again, only to someone who said yes to an older list", () => {
    const changed = /this list has changed since you said yes/i;
    const yes = { allowed: true, answered: true };
    sharing.status = { ...yes, version: "2026-12-06.2" };
    const { unmount } = renderComponent(<AiSharingScreen />);
    expect(screen.getByText(changed)).toBeDefined();
    unmount();

    sharing.status = { ...yes, version: AI_SHARING_VERSION };
    renderComponent(<AiSharingScreen />);
    expect(screen.queryByText(changed)).toBeNull();
  });

  // AI is on for this person: the second button must not turn it off.
  it("offers Not now to someone who said yes to an older list, which changes nothing", () => {
    sharing.status = { allowed: true, answered: true, version: "2026-12-06.2" };
    nav.canGoBack.mockReturnValue(true);
    renderComponent(<AiSharingScreen />);
    expect(screen.queryByText("Keep AI off")).toBeNull();
    expect(screen.queryByText(/before anything is sent/i)).toBeNull();

    fireEvent.click(screen.getByText("Not now"));
    expect(mockAnswer).not.toHaveBeenCalled();
    expect(nav.goBack).toHaveBeenCalledTimes(1);
  });

  it("Not now moves on when the question is a step of onboarding", () => {
    sharing.status = { allowed: true, answered: true, version: "2026-12-06.2" };
    nav.canGoBack.mockReturnValue(false);
    const onAnswered = vi.fn();
    renderComponent(<AiSharingScreen onAnswered={onAnswered} />);
    fireEvent.click(screen.getByText("Not now"));
    expect(onAnswered).toHaveBeenCalledTimes(1);
    expect(mockAnswer).not.toHaveBeenCalled();
  });

  it("records a yes", async () => {
    renderComponent(<AiSharingScreen />);

    fireEvent.click(screen.getByRole("button", { name: "Allow AI features" }));

    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith(true));
    expect(nav.goBack).not.toHaveBeenCalled();
  });

  it("records a no", async () => {
    renderComponent(<AiSharingScreen />);

    fireEvent.click(
      screen.getByRole("button", { name: "Keep AI features off" }),
    );

    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith(false));
  });

  it("closes itself when it was opened on top of the app", async () => {
    nav.canGoBack.mockReturnValue(true);
    renderComponent(<AiSharingScreen />);

    fireEvent.click(screen.getByRole("button", { name: "Allow AI features" }));

    await waitFor(() => expect(nav.goBack).toHaveBeenCalledTimes(1));
  });

  // Owner ruling 2026-11-10: a new account is asked as an onboarding step.
  describe("as an onboarding step", () => {
    it("moves to the next step once the answer is saved", async () => {
      const onAnswered = vi.fn();
      nav.canGoBack.mockReturnValue(true);
      renderComponent(<AiSharingScreen onAnswered={onAnswered} />);

      fireEvent.click(
        screen.getByRole("button", { name: "Keep AI features off" }),
      );

      await waitFor(() => expect(onAnswered).toHaveBeenCalledTimes(1));
      expect(mockAnswer).toHaveBeenCalledWith(false);
      expect(nav.goBack).not.toHaveBeenCalled();
    });

    // The only onboarding screen that saves mid-flow: a failed save must not
    // strand a new account. AI stays off on the server until a yes is saved.
    it("moves on when the answer cannot be saved, and says where to find it", async () => {
      const onAnswered = vi.fn();
      mockAnswer.mockRejectedValue(new Error("offline"));
      renderComponent(<AiSharingScreen onAnswered={onAnswered} />);

      fireEvent.click(
        screen.getByRole("button", { name: "Allow AI features" }),
      );

      await waitFor(() => expect(onAnswered).toHaveBeenCalledTimes(1));
      expect(mockToast.info).toHaveBeenCalledWith(
        expect.stringContaining("Settings"),
      );
    });
  });

  it("stays put and says so when the answer cannot be saved", async () => {
    mockAnswer.mockRejectedValue(new Error("offline"));
    nav.canGoBack.mockReturnValue(true);
    renderComponent(<AiSharingScreen />);

    fireEvent.click(screen.getByRole("button", { name: "Allow AI features" }));

    await waitFor(() => expect(mockToast.error).toHaveBeenCalledTimes(1));
    expect(nav.goBack).not.toHaveBeenCalled();
  });
});
