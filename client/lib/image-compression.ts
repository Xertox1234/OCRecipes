import { Image } from "react-native";
import {
  ImageManipulator,
  SaveFormat,
  type Action,
  type ImageResult,
} from "expo-image-manipulator";
import { getInfoAsync, deleteAsync } from "expo-file-system/legacy";
import { logger } from "./logger";

export interface CompressionOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  targetSizeKB?: number;
}

export interface CompressionResult {
  uri: string;
  width: number;
  height: number;
  sizeKB: number;
}

const DEFAULT_OPTIONS: Required<CompressionOptions> = {
  maxWidth: 1024,
  maxHeight: 1024,
  quality: 0.7,
  targetSizeKB: 900, // Leave buffer under 1MB limit
};

// Neither native step takes an AbortSignal and either can fail to settle on
// iOS (nightly E2E 2026-11-04: a receipt scan sat on "Analyzing receipt…" with
// no upload sent). Without a bound the caller's spinner never ends.
export const SIZE_READ_TIMEOUT_MS = 5_000;
export const RESIZE_TIMEOUT_MS = 30_000;

/**
 * Settle with `work`, or reject after `ms`. The native call can't be cancelled,
 * so `onLateResult` receives whatever it produces after the deadline passed.
 */
function settleWithin<T>(
  work: Promise<T>,
  ms: number,
  label: string,
  onLateResult?: (value: T) => void,
): Promise<T> {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error(`${label} timed out after ${ms} ms`));
    }, ms);
  });
  work.then(
    (value) => {
      if (timedOut) onLateResult?.(value);
    },
    () => {},
  );
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Run the resize steps through the contextual ImageManipulator API (the
 * successor to the deprecated manipulateAsync) and save the result as JPEG.
 */
async function renderAndSave(
  uri: string,
  actions: Action[],
  compress: number,
): Promise<ImageResult> {
  let context = ImageManipulator.manipulate(uri);
  for (const action of actions) {
    if ("resize" in action) context = context.resize(action.resize);
  }
  const image = await context.renderAsync();
  return image.saveAsync({ compress, format: SaveFormat.JPEG });
}

/**
 * A resize that missed its deadline still writes a file: delete it. Log when
 * it arrived, so a slow resize can be told apart from one that never settles.
 */
function resizeWithin(
  uri: string,
  actions: Action[],
  compress: number,
): Promise<ImageResult> {
  const startedAt = Date.now();
  return settleWithin(
    renderAndSave(uri, actions, compress),
    RESIZE_TIMEOUT_MS,
    "Image resize",
    (late) => {
      logger.warn(
        `Image resize settled ${Date.now() - startedAt} ms after it started (deadline ${RESIZE_TIMEOUT_MS} ms)`,
      );
      void cleanupImage(late.uri);
    },
  );
}

/**
 * The resize step that fits the image inside maxWidth × maxHeight without
 * changing its shape. expo-image-manipulator scales to EXACTLY the given box
 * when both width and height are set, stretching the photo, so only the
 * limiting side is passed and the other follows the aspect ratio. An image
 * already inside the box is not resized (no upscaling). If the source size
 * can't be read, bound the width alone — the shape is still kept.
 */
async function fitWithinActions(
  uri: string,
  maxWidth: number,
  maxHeight: number,
): Promise<Action[]> {
  let size: { width: number; height: number };
  try {
    size = await settleWithin(
      Image.getSize(uri),
      SIZE_READ_TIMEOUT_MS,
      "Image size read",
    );
  } catch {
    return [{ resize: { width: maxWidth } }];
  }
  if (size.width <= maxWidth && size.height <= maxHeight) return [];
  return size.width / maxWidth >= size.height / maxHeight
    ? [{ resize: { width: maxWidth } }]
    : [{ resize: { height: maxHeight } }];
}

/**
 * Compress an image for upload
 *
 * Uses expo-image-manipulator to resize and compress images.
 * Implements adaptive quality reduction if image is still too large.
 */
export async function compressImage(
  uri: string,
  options: CompressionOptions = {},
): Promise<CompressionResult> {
  const { maxWidth, maxHeight, quality, targetSizeKB } = {
    ...DEFAULT_OPTIONS,
    ...options,
  };

  const actions = await fitWithinActions(uri, maxWidth, maxHeight);

  // First pass: resize and compress
  let result = await resizeWithin(uri, actions, quality);

  // Check file size
  const fileInfo = await getInfoAsync(result.uri);
  let sizeKB = (fileInfo.exists ? fileInfo.size : 0) / 1024;

  // Adaptive quality reduction if still too large
  if (sizeKB > targetSizeKB && quality > 0.3) {
    const newQuality = Math.max(0.3, quality * (targetSizeKB / sizeKB));

    const firstPassUri = result.uri;
    try {
      result = await resizeWithin(uri, actions, newQuality);
    } catch (error) {
      // The caller never sees the first pass's uri, so it can't clean it up.
      await cleanupImage(firstPassUri);
      throw error;
    }
    // Callers only clean up the file we return, so drop the discarded one.
    await cleanupImage(firstPassUri);

    const newFileInfo = await getInfoAsync(result.uri);
    sizeKB = (newFileInfo.exists ? newFileInfo.size : 0) / 1024;
  }

  return {
    uri: result.uri,
    width: result.width,
    height: result.height,
    sizeKB: Math.round(sizeKB * 100) / 100,
  };
}

/**
 * Clean up a compressed image file
 *
 * Call this after upload to free up temporary storage.
 * From institutional learning: useeffect-cleanup-memory-leak
 */
export async function cleanupImage(uri: string): Promise<void> {
  try {
    await deleteAsync(uri, { idempotent: true });
  } catch (error) {
    // Silently ignore cleanup errors
    logger.warn("Image cleanup failed:", error);
  }
}
