// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { Ref } from "react";
import type { usePhotoOutput } from "react-native-vision-camera";

import { useTakePictureHandle } from "../useTakePictureHandle";
import type { CameraRef } from "../../types";
import { logger } from "@/lib/logger";

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}));

function setup(capturePhotoToFile: ReturnType<typeof vi.fn>) {
  const handle: { current: CameraRef | null } = { current: null };
  const photoOutput = {
    capturePhotoToFile,
  } as unknown as ReturnType<typeof usePhotoOutput>;
  renderHook(() => useTakePictureHandle(handle as Ref<CameraRef>, photoOutput));
  return handle;
}

describe("useTakePictureHandle", () => {
  beforeEach(() => vi.clearAllMocks());

  it("captures with flash off and returns a file:// uri", async () => {
    const capture = vi.fn().mockResolvedValue({ filePath: "/cache/a.jpg" });
    const handle = setup(capture);
    await expect(handle.current?.takePicture()).resolves.toEqual({
      uri: "file:///cache/a.jpg",
    });
    expect(capture).toHaveBeenCalledWith({ flashMode: "off" }, {});
  });

  it("returns null and reports a capture failure only once per mount", async () => {
    const capture = vi.fn().mockRejectedValue(new Error("boom"));
    const handle = setup(capture);
    await expect(handle.current?.takePicture()).resolves.toBeNull();
    await expect(handle.current?.takePicture()).resolves.toBeNull();
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledWith(
      "[CameraView] takePicture failed",
      expect.any(Error),
    );
  });
});
