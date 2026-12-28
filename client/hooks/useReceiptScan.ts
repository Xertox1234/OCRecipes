import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
import { receiptTopic, watchTopic } from "@/lib/jobs";
import {
  holdReceipt,
  retryReceipt,
  stopReceipt,
  useReceiptJob,
} from "@/lib/receipt-job";
import { apiRequest } from "@/lib/query-client";
import { RECIPE_SEARCH_KEYS } from "@/lib/query-keys";
import { ApiError } from "@/lib/api-error";
import {
  receiptConfirmResultSchema,
  type ReceiptAnalysisResult,
  type ReceiptConfirmResult,
  type ReceiptItem,
} from "@shared/schemas/receipt";

export type { ReceiptAnalysisResult, ReceiptConfirmResult, ReceiptItem };

export interface ReceiptScanCount {
  count: number;
  limit: number;
  remaining: number;
}

/**
 * The page's side of reading a receipt. The reading goes on without the page;
 * while the page is in front, it says how it went, not the pill.
 */
export function useReceiptScan(photoUris: readonly string[]) {
  // The list it opened with. Its pill hands the page the same pictures in a
  // new list, which must not count as another receipt.
  const [uris] = useState(photoUris);
  useFocusEffect(useCallback(() => watchTopic(receiptTopic(uris)), [uris]));
  useEffect(() => holdReceipt(uris), [uris]);
  const receipt = useReceiptJob(uris);
  const retry = useCallback(() => retryReceipt(uris), [uris]);
  const stop = useCallback(() => stopReceipt(uris), [uris]);
  return {
    // Its reading starts just after the page opens.
    state: receipt?.state ?? "reading",
    result: receipt?.result ?? null,
    busy: receipt?.busy ?? false,
    retry,
    stop,
  };
}

/** `onAdded` also runs when the page closed before the add was done. */
export function useReceiptConfirm(onAdded?: () => void) {
  const queryClient = useQueryClient();

  return useMutation<
    ReceiptConfirmResult,
    Error,
    {
      name: string;
      quantity: number;
      unit?: string;
      category: string;
      estimatedShelfLifeDays: number;
    }[]
  >({
    mutationFn: async (items) => {
      // `apiRequest` throws (via `throwIfResNotOk`) on any non-2xx, so `res` is
      // always ok here — no manual status check needed.
      const res = await apiRequest("POST", "/api/receipt/confirm", { items });
      const json = await res.json();
      const parsed = receiptConfirmResultSchema.safeParse(json);
      if (!parsed.success) {
        throw new ApiError(
          `Unexpected /api/receipt/confirm response shape: ${JSON.stringify(
            parsed.error.flatten(),
          )}`,
          "INVALID_RESPONSE_SHAPE",
        );
      }
      return parsed.data;
    },
    onSuccess: () => {
      onAdded?.();
      void queryClient.invalidateQueries({ queryKey: ["/api/pantry"] });
      void queryClient.invalidateQueries({
        queryKey: RECIPE_SEARCH_KEYS.pantry,
      });
      void queryClient.invalidateQueries({
        queryKey: ["/api/pantry/expiring"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["/api/receipt/scan-count"],
      });
    },
  });
}

export function useReceiptScanCount(enabled = true) {
  return useQuery<ReceiptScanCount>({
    queryKey: ["/api/receipt/scan-count"],
    enabled,
    staleTime: 60 * 1000, // 60 seconds
  });
}
