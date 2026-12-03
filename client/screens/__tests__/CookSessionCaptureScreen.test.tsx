// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent, act } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import CookSessionCaptureScreen from "../CookSessionCaptureScreen";

const { mockLaunchImageLibrary, mockLoggerError } = vi.hoisted(() => ({
  mockLaunchImageLibrary: vi.fn(),
  mockLoggerError: vi.fn(),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ replace: vi.fn(), goBack: vi.fn() }),
  useIsFocused: () => true,
  useRoute: () => ({ params: {} }),
}));

vi.mock("@/camera", async () => {
  const React = await import("react");
  return {
    CameraView: React.forwardRef(function CameraView(_props, ref) {
      React.useImperativeHandle(ref, () => ({ takePicture: vi.fn() }));
      return null;
    }),
    useCameraPermissions: () => ({
      permission: { status: "granted", canAskAgain: false },
      isLoading: false,
      requestPermission: vi.fn(),
    }),
  };
});

vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: (...args: unknown[]) =>
    mockLaunchImageLibrary(...args),
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    error: (...args: unknown[]) => mockLoggerError(...args),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

vi.mock("@/hooks/useCookSession", () => ({
  useCreateCookSession: () => ({ mutateAsync: vi.fn() }),
  useAddCookPhoto: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/hooks/useOwnedTempFiles", () => ({
  useOwnedTempFiles: () => vi.fn(),
}));

vi.mock("@/hooks/useDelayedLoadingAnnouncement", () => ({
  useDelayedLoadingAnnouncement: vi.fn(),
}));

describe("CookSessionCaptureScreen — gallery picker failure", () => {
  it("logs and tells the user when the gallery picker rejects", async () => {
    const RN = await import("react-native");
    const alertSpy = vi.spyOn(RN.Alert, "alert");
    mockLaunchImageLibrary.mockRejectedValueOnce(new Error("denied"));
    renderComponent(<CookSessionCaptureScreen />);

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Pick from gallery"));
    });

    expect(mockLoggerError).toHaveBeenCalledWith(
      expect.stringContaining("gallery picker"),
      expect.any(Error),
    );
    expect(alertSpy).toHaveBeenCalledWith(
      "Couldn't open your photos",
      "Check that OCRecipes can access your photo library, then try again.",
    );
  });
});
