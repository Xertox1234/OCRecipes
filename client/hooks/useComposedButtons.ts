/**
 * The saving buttons on a card the Coach put together (Coach v2 Phase 5):
 * the tap, its receipt and its Undo. The phone sends which button; what to
 * save the server reads from the card it stored, and saves once.
 */
import * as Haptics from "expo-haptics";
import {
  onlineManager,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import {
  alreadyUndone,
  SAVE_CARD_WORDS,
  saveFailure,
  undoFailure,
} from "@/components/coach/blocks/write-cards/save-card-utils";
import { useHaptics } from "@/hooks/useHaptics";
import { refreshAfterSave, rereadAfterSave } from "@/hooks/useWriteCard";
import { ApiError, OfflineError } from "@/lib/api-error";
import {
  readUse,
  tapped,
  updateUse,
  useButtonUses,
  buttonKey,
  usedNow,
  type ComposedPlace,
} from "@/lib/composed-uses";
import { apiRequest } from "@/lib/query-client";
import { getDeviceTimezone } from "@/lib/timezone";
import {
  composedUsedSchema,
  type ComposedButton,
  type ComposedCardBlock,
  type ComposedUsed,
} from "@shared/schemas/composed-card";
import type { ComposedTapRequest } from "@shared/schemas/composed-tap";

const SAVES = {
  plan_recipe: "plan",
  add_to_groceries: "grocery",
  log_again: "food",
} as const;
type SavedKind = (typeof SAVES)[keyof typeof SAVES];

/** What a button saves; null for one that only opens something or asks. */
export const savedKind = (button: ComposedButton): SavedKind | null =>
  button.action in SAVES ? SAVES[button.action as keyof typeof SAVES] : null;

async function post(path: string, body?: ComposedTapRequest): Promise<unknown> {
  // Refused before sending: the card can then say that nothing changed.
  if (!onlineManager.isOnline()) throw new OfflineError();
  const res = await apiRequest("POST", path, body, {
    headers: { "X-Timezone": getDeviceTimezone() },
  });
  return res.json();
}

const refresh = (
  queryClient: QueryClient,
  kind: SavedKind,
  { messageId }: ComposedPlace,
) => void refreshAfterSave(queryClient, kind, (m) => m.id === messageId);

/** Whether it saved; null when a tap on this button is still on its way. */
async function save(
  queryClient: QueryClient,
  key: string,
  kind: SavedKind,
  tap: ComposedTapRequest,
): Promise<boolean | null> {
  // The store, not a render's copy: two taps can come before a redraw.
  if (readUse(key).busy) return null;
  tapped(key, { busy: "save", error: null, undone: false });
  try {
    const used = composedUsedSchema.parse(
      await post("/api/coach/composed/tap", tap),
    );
    updateUse(key, { busy: null, used, undoError: null, undoOver: false });
    refresh(queryClient, kind, tap);
    return true;
  } catch (err) {
    const { message, stale } = saveFailure(err);
    const gone = err instanceof ApiError && err.status === 404;
    updateUse(key, {
      busy: null,
      error: gone ? "This button no longer works. Ask Coach again." : message,
    });
    // It may have been saved: the chat then says so, with its receipt.
    if (stale) refresh(queryClient, kind, tap);
    return false;
  }
}

/** Whether it failed. */
async function undo(
  queryClient: QueryClient,
  key: string,
  kind: SavedKind,
  { cardId }: ComposedUsed,
  place: ComposedPlace,
): Promise<boolean> {
  if (readUse(key).busy) return false;
  updateUse(key, { busy: "undo", undoError: null });
  const undone = {
    busy: null,
    used: null,
    undoneId: cardId,
    undone: true,
    error: null,
  };
  try {
    await post(`/api/coach/cards/${cardId}/undo`);
  } catch (err) {
    if (!alreadyUndone(err)) {
      const { message, retry, stale } = undoFailure(err);
      updateUse(key, { busy: null, undoError: message, undoOver: !retry });
      if (stale) {
        // It may have been undone: once the chat was read again, it knows.
        const holds = (m: { id: number }) => m.id === place.messageId;
        void rereadAfterSave(queryClient, kind, holds).then(() => {
          const { busy: again, used } = readUse(key);
          // Shown only if the chat no longer lists the save.
          if (!again && used?.cardId === cardId) {
            updateUse(key, { used: null, undone: true });
          }
        });
      }
      return true;
    }
  }
  updateUse(key, undone);
  refresh(queryClient, kind, place);
  return false;
}

/** How one button stands. */
export interface ButtonShown {
  saving: boolean;
  /** Used: this line is drawn in its place. */
  line: {
    receipt: string;
    onUndo?: () => void;
    undoing: boolean;
    error: string | null;
  } | null;
  /** What Undo did, above the button that is back. */
  undone: string | null;
  error: string | null;
  /** Tapped since the last message: its news shows on an older card too. */
  recent: boolean;
}

export function useComposedButtons(
  block: ComposedCardBlock,
  place: ComposedPlace,
  /** The newest reply's card. */
  live: boolean,
) {
  const queryClient = useQueryClient();
  const haptics = useHaptics();
  const { uses, sends } = useButtonUses();

  const onUndo = async (key: string, kind: SavedKind, used: ComposedUsed) => {
    if (await undo(queryClient, key, kind, used, place)) {
      haptics.notification(Haptics.NotificationFeedbackType.Error);
    }
  };

  const shown = (button: ComposedButton, choice: number): ButtonShown => {
    const kind = savedKind(button);
    if (!kind) {
      return {
        saving: false,
        line: null,
        undone: null,
        error: null,
        recent: false,
      };
    }
    const key = buttonKey(place, button.id, choice);
    const use = uses.get(key);
    const used = usedNow(block, button.id, choice, use);
    const recent = use?.tappedAt === sends;
    // Not tapped since the app opened: the server knows the save.
    const undoOpen = use ? recent : live && sends === 0;
    return {
      saving: use?.busy === "save",
      line: used && {
        receipt: used.receipt,
        onUndo:
          undoOpen && used.canUndo && !use?.undoOver
            ? () => void onUndo(key, kind, used)
            : undefined,
        undoing: use?.busy === "undo",
        error: use?.undoError ?? null,
      },
      undone: use?.undone ? SAVE_CARD_WORDS[kind].undone : null,
      error: use?.error ?? null,
      recent,
    };
  };

  const onSave = async (
    button: ComposedButton,
    choice: number,
    people: number | null,
  ) => {
    const kind = savedKind(button);
    if (!kind) return;
    const saved = await save(
      queryClient,
      buttonKey(place, button.id, choice),
      kind,
      { ...place, buttonId: button.id, choice, people },
    );
    if (saved === null) return;
    haptics.notification(
      saved
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Error,
    );
  };

  return { shown, onSave };
}
