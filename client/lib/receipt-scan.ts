import {
  receiptAnalysisResultSchema,
  type ReceiptAnalysisResult,
} from "@shared/schemas/receipt";
import { raiseIfAiSharingRequired } from "@/lib/ai-sharing-events";
import { ApiError } from "@/lib/api-error";
import { requestAbortedError } from "@/lib/fetch-timeout";
import { cleanupImage, compressImage } from "@/lib/image-compression";
import { logger } from "@/lib/logger";
import { getApiUrl, notifyIfSessionExpired } from "@/lib/query-client";
import { tokenStorage } from "@/lib/token-storage";
import { createUploadFilePart } from "@/lib/upload-file-part";

/**
 * The next receipt waits for this one, and Android has no read timeout. Room
 * for a slow upload of three pictures and the two minutes the server may take.
 */
export const SCAN_TIMEOUT_MS = 5 * 60_000;

type ScanStage = "compress" | "upload" | "response";

/** Sends the receipt's pictures to be read. `signal` stops it. */
export async function scanReceipt(
  photoUris: readonly string[],
  signal: AbortSignal,
): Promise<ReceiptAnalysisResult> {
  const formData = new FormData();

  // A failure only shows "Could not read the receipt", and a pre-upload one
  // leaves no trace on the server. Track the step and how long each took so
  // the dev log (Metro, which the E2E artifacts keep) names it.
  let stage: ScanStage = "compress";
  const durations: Record<ScanStage, number> = {
    compress: 0,
    upload: 0,
    response: 0,
  };
  let stageStart = Date.now();
  const enterStage = (next: ScanStage) => {
    durations[stage] = Date.now() - stageStart;
    stage = next;
    stageStart = Date.now();
  };

  // One of its own, so that it also ends at the deadline.
  const request = new AbortController();
  const stopRequest = () => request.abort();
  signal.addEventListener("abort", stopRequest);
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Compress and add each photo
  const compressedUris: string[] = [];
  try {
    for (const uri of photoUris) {
      const compressed = await compressImage(uri, {
        maxWidth: 1536,
        maxHeight: 1536,
        quality: 0.85,
        targetSizeKB: 4500,
      });
      compressedUris.push(compressed.uri);
      // The catch below names it.
      if (signal.aborted) throw requestAbortedError();
      formData.append("photos", createUploadFilePart(compressed.uri));
    }

    enterStage("upload");
    // Not fetchWithTimeout: its deadline ends at the headers.
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const err = new Error("Receipt scan timed out");
        err.name = "TimeoutError";
        reject(err);
        stopRequest();
      }, SCAN_TIMEOUT_MS);
    });
    const send = async (): Promise<unknown> => {
      const token = await tokenStorage.get();
      const response = await fetch(`${getApiUrl()}/api/receipt/scan`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
        signal: request.signal,
      });
      await notifyIfSessionExpired(response, token);

      enterStage("response");
      if (!response.ok) {
        const errorData = (await response.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
        };
        raiseIfAiSharingRequired(errorData.code);
        throw new ApiError(
          errorData.error || `Receipt scan failed: ${response.status}`,
          errorData.code,
          response.status,
        );
      }
      return response.json();
    };
    const json = await Promise.race([send(), deadline]);
    const parsed = receiptAnalysisResultSchema.safeParse(json);
    if (!parsed.success) {
      throw new ApiError(
        `Unexpected /api/receipt/scan response shape: ${JSON.stringify(
          parsed.error.flatten(),
        )}`,
        "INVALID_RESPONSE_SHAPE",
      );
    }
    durations.response = Date.now() - stageStart;
    logger.info(
      `Receipt scan took compress ${durations.compress} ms, upload ${durations.upload} ms, response ${durations.response} ms`,
    );
    return parsed.data;
  } catch (error) {
    // Stopped is not a failure. Rethrow it as a named AbortError: on a device
    // the global fetch is expo/fetch, which rejects an abort as a plain Error.
    if (signal.aborted) throw requestAbortedError();
    logger.warn(
      `Receipt scan failed at ${stage} after ${Date.now() - stageStart} ms`,
      error,
    );
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stopRequest);
    // Also when it was stopped: the smaller copies are only for this request.
    await Promise.all(compressedUris.map((uri) => cleanupImage(uri)));
  }
}
