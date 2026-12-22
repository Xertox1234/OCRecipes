import { raiseIfAiSharingRequired } from "./ai-sharing-events";
import type { PhoneLabelRead } from "@/lib/coach-label-pre-read";
import { UploadNoAnswerError } from "@/lib/upload-no-answer";
import { File, UploadType } from "expo-file-system";
import { tokenStorage } from "./token-storage";
import {
  getApiUrl,
  notifyIfSessionExpired,
  notifyIfStreamSessionExpired,
} from "./query-client";
import { ApiError } from "./api-error";
import { compressImage, cleanupImage } from "./image-compression";
import { getDeviceTimezone } from "./timezone";
import type { PhotoIntent, FoodCategory } from "@shared/constants/preparation";
import type {
  PhotoIntentOrAuto,
  ContentType,
} from "@shared/constants/classification";

// Import shared types for use in this file, and re-export for consumers
import type { LabelAnalysisResponse } from "@shared/types/label-analysis";
import type { ImportedRecipeData } from "@shared/types/recipe-import";
import type {
  FrontLabelAnalysisResponse,
  FrontLabelConfirmResponse,
} from "@shared/types/front-label";

// Types matching server response
export interface FoodItem {
  name: string;
  /** The food as a nutrition database lists it ("bananas, raw"). */
  lookupName?: string;
  quantity: string;
  /** Estimated weight of the portion; absent when the analysis had none. */
  grams?: number;
  confidence: number;
  needsClarification: boolean;
  clarificationQuestion?: string;
  nutrition: NutritionData | null;
  category?: FoodCategory;
}

export interface NutritionData {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number;
  servingSize: string;
  source: "api-ninjas" | "usda" | "cache";
}

export interface PhotoAnalysisResponse {
  sessionId: string | null;
  intent: PhotoIntent | "auto";
  foods: FoodItem[];
  overallConfidence: number;
  needsFollowUp: boolean;
  followUpQuestions: string[];
  /** Present when intent is "auto" — the detected content type */
  contentType?: ContentType;
  /** Present when intent is "auto" — classification confidence */
  confidence?: number;
  /** Present when intent is "auto" — the intent resolved from classification */
  resolvedIntent?: PhotoIntent | null;
  /** Present when a barcode was detected in the image */
  barcode?: string | null;
}

export interface PhotoConfirmRequest {
  sessionId: string;
  foods: {
    name: string;
    quantity: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  }[];
  mealType?: string;
  preparationMethods?: { name: string; method: string }[];
  analysisIntent?: PhotoIntent;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Upload aborted");
  error.name = "AbortError";
  throw error;
}

/**
 * Multipart-upload one file with `File.upload`, which cancels natively when
 * `signal` aborts (it rejects with an `AbortError`). Like the legacy
 * `uploadAsync` it replaces, a non-2xx answer resolves with its status and body.
 */
function uploadMultipart(
  url: string,
  uri: string,
  options: {
    parameters?: Record<string, string>;
    headers: Record<string, string>;
    signal?: AbortSignal;
  },
) {
  return new File(uri).upload(url, {
    httpMethod: "POST",
    uploadType: UploadType.MULTIPART,
    fieldName: "photo",
    ...options,
  });
}

/**
 * Build an `ApiError` for a non-200 upload response, preserving the
 * machine-readable `code` from the standard error body (`{ error, code? }`) so
 * screens can branch on `err.code` for code-specific copy. The message keeps
 * the `Upload failed: <status>` shape and never leaks the raw server body to the
 * user (the screen renders static copy).
 */
async function uploadError(
  status: number,
  body: string,
  sentToken: string,
): Promise<ApiError> {
  // A file upload never passes through apiRequest, so a dead token on the
  // camera path must reach the shared session-expiry check from here.
  await notifyIfStreamSessionExpired(status, body, sentToken);
  let code: string | undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      typeof (parsed as { code?: unknown }).code === "string"
    ) {
      code = (parsed as { code: string }).code;
    }
  } catch {
    // Non-JSON error body — no machine-readable code to extract.
  }
  // An upload is always something the user started (privacy audit H3).
  raiseIfAiSharingRequired(code);
  return new ApiError(`Upload failed: ${status}`, code);
}

/**
 * Upload a photo for AI analysis
 *
 * Uses multipart/form-data upload (25-30% faster than base64 in JSON)
 * Automatically compresses image to under 1MB before upload
 */
export async function uploadPhotoForAnalysis(
  uri: string,
  intent: PhotoIntentOrAuto = "log",
  signal?: AbortSignal,
): Promise<PhotoAnalysisResponse> {
  throwIfAborted(signal);
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }
  throwIfAborted(signal);

  let compressedUri: string | null = null;

  try {
    // Compress image before upload
    const compressed = await compressImage(uri);
    compressedUri = compressed.uri;
    throwIfAborted(signal);
    // File.upload cancels the native request when the signal aborts.
    const uploadResult = await uploadMultipart(
      `${getApiUrl()}/api/photos/analyze`,
      compressedUri,
      {
        // Form-field limit: MULTIPART_LIMITS.fields (server/routes/_upload.ts)
        parameters: { intent },
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      },
    );
    throwIfAborted(signal);

    if (uploadResult.status !== 200) {
      throw await uploadError(uploadResult.status, uploadResult.body, token);
    }

    try {
      throwIfAborted(signal);
      return JSON.parse(uploadResult.body) as PhotoAnalysisResponse;
    } catch {
      throw new Error("Invalid response from server");
    }
  } finally {
    // Clean up compressed image
    if (compressedUri) {
      await cleanupImage(compressedUri);
    }
  }
}

export { UploadNoAnswerError };

/** A gateway's answer, not the server's. */
const GATEWAY_STATUSES = new Set([502, 503, 504]);

/**
 * Send a meal photo into a Coach conversation (Coach roadmap S1). The server
 * stores the turn and the Coach's reply (a food log card); the caller then
 * refetches the conversation's messages. Rejects with an `ApiError` whose
 * `code` is the server's (e.g. DAILY_LIMIT_REACHED).
 */
export async function uploadPhotoToCoach(
  uri: string,
  conversationId: number,
  /** Set on the send that opens a new chat which showed the opening brief. */
  openingBrief?: "full" | "short",
  signal?: AbortSignal,
): Promise<string | null> {
  return uploadToCoach(
    uri,
    `/api/chat/conversations/${conversationId}/photo`,
    openingBrief ? { openingBrief } : undefined,
    signal,
  );
}

/**
 * Send the Coach scanner's front-of-pack photo with its barcode and label
 * (the scanner's optional third step): the AI model reads the front for the
 * product's name and printed allergen statements. Resolves with the reply's
 * text for the screen reader, or null; rejects as `uploadPhotoToCoach` does.
 */
export async function uploadBarcodeFrontToCoach(
  uri: string,
  conversationId: number,
  scan: {
    barcode: string;
    label: PhoneLabelRead;
    openingBrief?: "full" | "short";
  },
  signal?: AbortSignal,
): Promise<string | null> {
  return uploadToCoach(
    uri,
    `/api/chat/conversations/${conversationId}/barcode-front`,
    // One JSON field: the route allows a single non-file field.
    { scan: JSON.stringify(scan) },
    signal,
  );
}

/** Compress and upload one photo to a Coach chat route; see uploadPhotoToCoach. */
async function uploadToCoach(
  uri: string,
  path: string,
  // Form-field limit: MULTIPART_LIMITS.fields (server/routes/_upload.ts)
  parameters: Record<string, string> | undefined,
  signal?: AbortSignal,
): Promise<string | null> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  let compressedUri: string | null = null;
  try {
    const compressed = await compressImage(uri);
    compressedUri = compressed.uri;
    const uploadResult = await uploadMultipart(
      `${getApiUrl()}${path}`,
      compressedUri,
      {
        ...(parameters && { parameters }),
        headers: {
          Authorization: `Bearer ${token}`,
          // The card's meal (breakfast, lunch…) is set from the user's clock.
          "X-Timezone": getDeviceTimezone(),
        },
        signal,
      },
    ).catch((error: unknown) => {
      // A cancel is the caller's own doing, not a lost connection.
      if (error instanceof Error && error.name === "AbortError") throw error;
      throw new UploadNoAnswerError();
    });
    if (GATEWAY_STATUSES.has(uploadResult.status)) {
      throw new UploadNoAnswerError();
    }
    if (uploadResult.status < 200 || uploadResult.status >= 300) {
      throw await uploadError(uploadResult.status, uploadResult.body, token);
    }
    return coachReplyText(uploadResult.body);
  } finally {
    if (compressedUri) {
      await cleanupImage(compressedUri);
    }
  }
}

/**
 * The stored reply's text from the photo route's answer, or null. Only the
 * screen-reader announcement uses it (the chat refetches what it shows), so
 * an answer that cannot be read is not an error.
 */
function coachReplyText(body: string): string | null {
  try {
    const content: unknown = JSON.parse(body)?.assistantMessage?.content;
    return typeof content === "string" && content.length > 0 ? content : null;
  } catch {
    return null;
  }
}

/**
 * The Log button waits for the prep lookup, so a hung one must end. Room for
 * the server to try three slow food sources (10 s each); past that the caller
 * falls back to the analyzed nutrition.
 */
export const PREP_LOOKUP_TIMEOUT_MS = 30_000;

/**
 * Look up nutrition for a food by name (e.g., "broccoli, steamed"), scaled by
 * the server to the portion. Keep the quantity out of the name: it scales
 * nothing there and stops the food from matching. `quantity` is always sent,
 * so a food with no `grams` comes back marked as per 100 g.
 */
export async function lookupNutritionByPrep(
  name: string,
  portion: Pick<FoodItem, "quantity" | "grams">,
): Promise<NutritionData | null> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const gramsParam =
    portion.grams === undefined ? "" : `&grams=${portion.grams}`;
  // Not fetchWithTimeout: its deadline ends at the headers, and a reply that
  // stalls after them would still hold the Log button.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error("Nutrition lookup timed out");
      err.name = "TimeoutError";
      reject(err);
      controller.abort();
    }, PREP_LOOKUP_TIMEOUT_MS);
  });
  const lookup = async (): Promise<NutritionData | null> => {
    const response = await fetch(
      `${getApiUrl()}/api/nutrition/lookup?name=${encodeURIComponent(name)}&quantity=${encodeURIComponent(portion.quantity)}${gramsParam}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      },
    );

    await notifyIfSessionExpired(response, token);

    if (!response.ok) {
      if (response.status === 404) return null;
      throw new Error(`Nutrition lookup failed: ${response.status}`);
    }

    return response.json();
  };

  try {
    return await Promise.race([lookup(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Submit a follow-up answer for an analysis session
 */
export async function submitFollowUp(
  sessionId: string,
  question: string,
  answer: string,
): Promise<PhotoAnalysisResponse> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const response = await fetch(
    `${getApiUrl()}/api/photos/analyze/${sessionId}/followup`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ question, answer }),
    },
  );

  await notifyIfSessionExpired(response, token);

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    raiseIfAiSharingRequired(errorData.code);
    throw new ApiError(
      errorData.error || `Follow-up failed: ${response.status}`,
      errorData.code,
    );
  }

  return response.json();
}

/**
 * Confirm analysis and save to daily log
 */
export async function confirmPhotoAnalysis(
  request: PhotoConfirmRequest,
): Promise<{ id: number; productName: string }> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const response = await fetch(`${getApiUrl()}/api/photos/confirm`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(request),
  });

  await notifyIfSessionExpired(response, token);

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new ApiError(
      errorData.error || `Confirm failed: ${response.status}`,
      errorData.code,
    );
  }

  return response.json();
}
export type {
  LabelExtractionResult,
  LabelAnalysisResponse,
} from "@shared/types/label-analysis";

export interface RecipePhotoResult {
  title: string;
  description: string | null;
  ingredients: { name: string; quantity: string | null; unit: string | null }[];
  instructions: string | null;
  servings: number | null;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  cuisine: string | null;
  dietTags: string[];
  caloriesPerServing: number | null;
  proteinPerServing: number | null;
  carbsPerServing: number | null;
  fatPerServing: number | null;
  confidence: number;
}

/**
 * Upload a photo for nutrition label analysis.
 * Higher compression settings than food photos for text readability.
 */
export async function uploadLabelForAnalysis(
  uri: string,
  barcode?: string,
  signal?: AbortSignal,
): Promise<LabelAnalysisResponse> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const compressed = await compressImage(uri, {
    maxWidth: 1536,
    maxHeight: 1536,
    quality: 0.85,
    targetSizeKB: 4500, // Allow larger for label text readability
  });

  try {
    // Form-field limit: MULTIPART_LIMITS.fields (server/routes/_upload.ts)
    const parameters: Record<string, string> = {};
    if (barcode) parameters.barcode = barcode;

    const uploadResult = await uploadMultipart(
      `${getApiUrl()}/api/photos/analyze-label`,
      compressed.uri,
      {
        parameters,
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      },
    );

    if (uploadResult.status !== 200) {
      throw await uploadError(uploadResult.status, uploadResult.body, token);
    }

    return JSON.parse(uploadResult.body) as LabelAnalysisResponse;
  } finally {
    await cleanupImage(compressed.uri);
  }
}

/**
 * Confirm label analysis and save to daily log
 */
export async function confirmLabelAnalysis(
  sessionId: string,
  servingsConsumed: number,
  mealType?: string,
): Promise<{ id: number; productName: string }> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const response = await fetch(`${getApiUrl()}/api/photos/confirm-label`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ sessionId, servingsConsumed, mealType }),
  });

  await notifyIfSessionExpired(response, token);

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new ApiError(
      errorData.error || `Confirm failed: ${response.status}`,
      errorData.code,
    );
  }

  return response.json();
}

/**
 * Upload a photo of a recipe (cookbook, recipe card, screenshot) for AI extraction.
 * Uses same high-quality compression as label scanning for text readability.
 */
export async function uploadRecipePhotoForAnalysis(
  uri: string,
  signal?: AbortSignal,
): Promise<RecipePhotoResult> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const compressed = await compressImage(uri, {
    maxWidth: 1536,
    maxHeight: 1536,
    quality: 0.85,
    targetSizeKB: 4500,
  });

  try {
    const uploadResult = await uploadMultipart(
      `${getApiUrl()}/api/photos/analyze-recipe`,
      compressed.uri,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      },
    );

    if (uploadResult.status !== 200) {
      throw await uploadError(uploadResult.status, uploadResult.body, token);
    }

    return JSON.parse(uploadResult.body) as RecipePhotoResult;
  } finally {
    await cleanupImage(compressed.uri);
  }
}

/**
 * Send pasted recipe text for AI structuring. Plain JSON POST (not a file
 * upload like uploadRecipePhotoForAnalysis) — there's no image, just text.
 * Not premium-gated server-side (see server/routes/photos.ts).
 */
export async function uploadRecipeTextForAnalysis(
  text: string,
): Promise<RecipePhotoResult> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const response = await fetch(`${getApiUrl()}/api/photos/structure-recipe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ pageTexts: [text] }),
  });

  await notifyIfSessionExpired(response, token);

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    raiseIfAiSharingRequired(errorData.code);
    throw new ApiError(
      errorData.error || `Structure failed: ${response.status}`,
      errorData.code,
    );
  }

  return response.json();
}

/**
 * Convert a RecipePhotoResult into ImportedRecipeData for RecipeCreateScreen prefill.
 */
export function mapPhotoResultToImportedRecipeData(
  result: RecipePhotoResult,
): ImportedRecipeData {
  return {
    title: result.title,
    description: result.description,
    servings: result.servings,
    prepTimeMinutes: result.prepTimeMinutes,
    cookTimeMinutes: result.cookTimeMinutes,
    cuisine: result.cuisine,
    dietTags: result.dietTags,
    ingredients: result.ingredients,
    instructions: result.instructions
      ? result.instructions.split(/\n/).filter((s) => s.trim().length > 0)
      : null,
    imageUrl: null,
    caloriesPerServing: result.caloriesPerServing?.toString() ?? null,
    proteinPerServing: result.proteinPerServing?.toString() ?? null,
    carbsPerServing: result.carbsPerServing?.toString() ?? null,
    fatPerServing: result.fatPerServing?.toString() ?? null,
    sourceUrl: "photo_import",
  };
}

/**
 * Convert a RecipePhotoResult (from pasted-text extraction) into
 * ImportedRecipeData for RecipeCreateScreen prefill. Same transforms as
 * mapPhotoResultToImportedRecipeData — only the sourceUrl sentinel differs.
 */
export function mapTextResultToImportedRecipeData(
  result: RecipePhotoResult,
): ImportedRecipeData {
  return {
    title: result.title,
    description: result.description,
    servings: result.servings,
    prepTimeMinutes: result.prepTimeMinutes,
    cookTimeMinutes: result.cookTimeMinutes,
    cuisine: result.cuisine,
    dietTags: result.dietTags,
    ingredients: result.ingredients,
    instructions: result.instructions
      ? result.instructions.split(/\n/).filter((s) => s.trim().length > 0)
      : null,
    imageUrl: null,
    caloriesPerServing: result.caloriesPerServing?.toString() ?? null,
    proteinPerServing: result.proteinPerServing?.toString() ?? null,
    carbsPerServing: result.carbsPerServing?.toString() ?? null,
    fatPerServing: result.fatPerServing?.toString() ?? null,
    sourceUrl: "text_import",
  };
}

/**
 * Calculate total nutrition from food items
 */
export function calculateTotals(foods: FoodItem[]): {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
} {
  return foods.reduce(
    (acc, food) => {
      if (food.nutrition) {
        return {
          calories: acc.calories + food.nutrition.calories,
          protein: acc.protein + food.nutrition.protein,
          carbs: acc.carbs + food.nutrition.carbs,
          fat: acc.fat + food.nutrition.fat,
        };
      }
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

/**
 * Upload a front-of-package photo for extraction.
 * Smaller compression than back-label (1024px, 80% quality) since front text is larger.
 */
export async function uploadFrontLabelPhoto(
  uri: string,
  barcode: string,
  signal?: AbortSignal,
): Promise<FrontLabelAnalysisResponse> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const compressed = await compressImage(uri, {
    maxWidth: 1024,
    maxHeight: 1024,
    quality: 0.8,
    targetSizeKB: 3000,
  });

  try {
    const uploadResult = await uploadMultipart(
      `${getApiUrl()}/api/verification/front-label`,
      compressed.uri,
      {
        // Form-field limit: MULTIPART_LIMITS.fields (server/routes/_upload.ts)
        parameters: { barcode },
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      },
    );

    if (uploadResult.status !== 200) {
      throw await uploadError(uploadResult.status, uploadResult.body, token);
    }

    return JSON.parse(uploadResult.body) as FrontLabelAnalysisResponse;
  } finally {
    await cleanupImage(compressed.uri);
  }
}

/**
 * Confirm front-label data and store on the barcode verification record.
 */
export async function confirmFrontLabel(
  sessionId: string,
  barcode: string,
): Promise<FrontLabelConfirmResponse> {
  const token = await tokenStorage.get();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const response = await fetch(
    `${getApiUrl()}/api/verification/front-label/confirm`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sessionId, barcode }),
    },
  );

  await notifyIfSessionExpired(response, token);

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new ApiError(
      errorData.error || `Confirm failed: ${response.status}`,
      errorData.code,
    );
  }

  return response.json();
}
