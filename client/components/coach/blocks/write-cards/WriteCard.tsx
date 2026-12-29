import React, { useEffect, useRef, useState } from "react";
import { notifyManager } from "@tanstack/react-query";
import { AccessibilityInfo, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import { useHaptics } from "@/hooks/useHaptics";
import { useWriteCard } from "@/hooks/useWriteCard";
import { ApiError } from "@/lib/api-error";
import {
  bigNumber,
  foodCounts,
  foodTotal,
  groceryKept,
  pantryKept,
  planKept,
  remindersValues,
  writeCardButtonLabel,
} from "@shared/lib/coach-write-card-math";
import {
  allergenWord,
  type AllergyCardEdits,
  type AllergyCardPayload,
  FoodCardEdits,
  FoodCardPayload,
  GoalsCardEdits,
  GoalsCardPayload,
  GroceryCardEdits,
  GroceryCardPayload,
  PantryCardEdits,
  PantryCardPayload,
  PlanCardEdits,
  PlanCardPayload,
  REMINDER_LABELS,
  type FamilyCardEdits,
  type FamilyCardPayload,
  type RemindersCardEdits,
  type RemindersCardPayload,
  WriteCardBlock,
  WriteCardEdits,
  WriteCardStatus,
} from "@shared/schemas/coach-write-cards";
import { WriteCardShell } from "./WriteCardShell";
import { SaveCardFrame } from "./SaveCardFrame";
import {
  alreadyUndone,
  SAVE_CARD_WORDS,
  saveCardView,
  saveFailure,
  undoFailure,
} from "./save-card-utils";
import { MAIN_PART, saveCardRow, saveCardStart } from "./save-card-parts";
import { Button, Receipt, Stack, type ExpandCardPart } from "@/components/kit";
import { mealEstimateRange } from "@shared/lib/meal-estimate";
import { mealEstimateParts } from "./MealEstimateBody";
import { curiousReceipt, isMealEstimateCard } from "./meal-estimate-utils";
import {
  effectiveCardStatus,
  getWriteCardSession,
  updateWriteCardSession,
  useWriteCardSession,
  type WriteCardSession,
} from "./write-card-session";
import { AllergyWriteCard } from "./AllergyWriteCard";
import { foodParts, FoodWriteCard } from "./FoodWriteCard";
import { GoalsWriteCard } from "./GoalsWriteCard";
import { groceryParts, GroceryWriteCard } from "./GroceryWriteCard";
import { PantryWriteCard } from "./PantryWriteCard";
import { planParts, PlanWriteCard } from "./PlanWriteCard";
import { RemindersWriteCard } from "./RemindersWriteCard";
import { FamilyWriteCard } from "./FamilyWriteCard";
import {
  atOnceUndoShown,
  cardUiState,
  mealChipLabel,
  receiptParts,
  receiptWithSavedBy,
  saveErrorMessage,
} from "./write-card-utils";

export interface AskAgain {
  onPress: () => void;
  /** An answer is on its way, or a voice call is on. */
  disabled: boolean;
}

interface Props {
  block: WriteCardBlock;
  /** The user's edits, owned by the chat so a chat reply can send them. */
  edits: WriteCardEdits;
  onEdit: (edits: WriteCardEdits) => void;
  /** A chat reply is on its way: the user sent the next message. */
  replyInFlight?: boolean;
  /**
   * The card is in the newest reply (false for an older one; unset for the
   * reply still coming in). Undo on a log applied at once shows only there.
   */
  isActive?: boolean;
  /**
   * Coach v2 home: the card arrives as a row, folds to one line once saved
   * and can be added again; food is logged with a slide, and a meal photo's
   * card is drawn as an estimate (range, portion, oil question, "Just
   * curious"). The old Coach left it off.
   */
  home?: boolean;
  /** Home: sends the closed card's request again (a Coach message). */
  askAgain?: AskAgain;
}

function canSave(block: WriteCardBlock, edits: WriteCardEdits): boolean {
  switch (block.kind) {
    case "food":
      return foodCounts(
        block.payload as FoodCardPayload,
        edits as FoodCardEdits,
      ).some((c) => c > 0);
    case "grocery":
      return (
        groceryKept(
          block.payload as GroceryCardPayload,
          edits as GroceryCardEdits,
        ).length > 0
      );
    case "pantry":
      return (
        pantryKept(block.payload as PantryCardPayload, edits as PantryCardEdits)
          .length > 0
      );
    // Every row always holds a value in bounds; the server refuses a save
    // that changes nothing.
    case "goals":
      return true;
    // The severity is the user's to choose; there is nothing to save before.
    case "allergy":
      return (edits as AllergyCardEdits).severity !== undefined;
    // At least one switch left the way the Coach proposed: a card with every
    // row switched back would change nothing.
    case "reminders": {
      const p = block.payload as RemindersCardPayload;
      return remindersValues(p, edits as RemindersCardEdits).some(
        (v, i) => v === p.changes[i].on,
      );
    }
    // Every allergy's severity is the user's to choose, as on the allergy card.
    case "family": {
      const p = block.payload as FamilyCardPayload;
      const picked = (edits as FamilyCardEdits).severities ?? [];
      return p.allergens.every((_, i) => picked[i] != null);
    }
    case "plan":
      return (
        planKept(block.payload as PlanCardPayload, edits as PlanCardEdits)
          .length > 0
      );
    default:
      return unhandledKind(block.kind);
  }
}

/** Compile-time proof a switch over the card kind handled every kind. */
function unhandledKind(kind: never): never {
  throw new Error(`Unhandled write card kind: ${String(kind)}`);
}

function lockedSummary(block: WriteCardBlock): string {
  switch (block.kind) {
    case "food": {
      const p = block.payload as FoodCardPayload;
      return `${p.items.map((i) => i.name).join(", ")} · ${mealChipLabel(p.mealType)}`;
    }
    case "grocery": {
      const n = (block.payload as GroceryCardPayload).items.length;
      return `${n} grocery item${n === 1 ? "" : "s"}`;
    }
    case "pantry": {
      const n = (block.payload as PantryCardPayload).rows.length;
      return `${n} pantry change${n === 1 ? "" : "s"}`;
    }
    case "allergy": {
      const word = allergenWord((block.payload as AllergyCardPayload).allergen);
      return `${word[0].toUpperCase()}${word.slice(1)} allergy`;
    }
    case "goals": {
      const n = (block.payload as GoalsCardPayload).rows.length;
      return `${n} daily goal${n === 1 ? "" : "s"}`;
    }
    case "family": {
      const fp = block.payload as FamilyCardPayload;
      return fp.profileId !== undefined
        ? `${fp.name}, add allergies`
        : `${fp.name}, family member`;
    }
    case "reminders":
      return (block.payload as RemindersCardPayload).changes
        .map((c) => REMINDER_LABELS[c.key])
        .join(", ");
    case "plan": {
      const n = (block.payload as PlanCardPayload).rows.length;
      return `${n} planned meal${n === 1 ? "" : "s"}`;
    }
    default:
      return unhandledKind(block.kind);
  }
}

function cardBody(
  block: WriteCardBlock,
  edits: WriteCardEdits,
  onEdit: (edits: WriteCardEdits) => void,
  home: boolean,
) {
  switch (block.kind) {
    case "food":
      return (
        <FoodWriteCard
          payload={block.payload as FoodCardPayload}
          edits={edits as FoodCardEdits}
          onEdit={onEdit}
        />
      );
    case "grocery":
      return (
        <GroceryWriteCard
          payload={block.payload as GroceryCardPayload}
          edits={edits as GroceryCardEdits}
          onEdit={onEdit}
        />
      );
    case "pantry":
      return (
        <PantryWriteCard
          payload={block.payload as PantryCardPayload}
          edits={edits as PantryCardEdits}
          onEdit={onEdit}
        />
      );
    case "allergy":
      return (
        <AllergyWriteCard
          payload={block.payload as AllergyCardPayload}
          edits={edits as AllergyCardEdits}
          onEdit={onEdit}
          titled={home}
        />
      );
    case "goals":
      return (
        <GoalsWriteCard
          payload={block.payload as GoalsCardPayload}
          edits={edits as GoalsCardEdits}
          onEdit={onEdit}
        />
      );
    case "family":
      return (
        <FamilyWriteCard
          payload={block.payload as FamilyCardPayload}
          edits={edits as FamilyCardEdits}
          onEdit={onEdit}
          titled={home}
        />
      );
    case "reminders":
      return (
        <RemindersWriteCard
          payload={block.payload as RemindersCardPayload}
          edits={edits as RemindersCardEdits}
          onEdit={onEdit}
        />
      );
    case "plan":
      return (
        <PlanWriteCard
          payload={block.payload as PlanCardPayload}
          edits={edits as PlanCardEdits}
          onEdit={onEdit}
        />
      );
    default:
      return unhandledKind(block.kind);
  }
}

/** What opens under the row. */
function cardParts(
  block: WriteCardBlock,
  edits: WriteCardEdits,
  onEdit: (edits: WriteCardEdits) => void,
): ExpandCardPart[] {
  if (block.kind === "food") {
    const food = {
      payload: block.payload as FoodCardPayload,
      edits: edits as FoodCardEdits,
      onEdit,
    };
    return isMealEstimateCard(block)
      ? mealEstimateParts(food)
      : foodParts(food);
  }
  if (block.kind === "grocery") {
    return groceryParts({
      payload: block.payload as GroceryCardPayload,
      edits: edits as GroceryCardEdits,
      onEdit,
    });
  }
  if (block.kind === "plan") {
    return planParts({
      payload: block.payload as PlanCardPayload,
      edits: edits as PlanCardEdits,
      onEdit,
    });
  }
  // A person with no allergies: the row is all there is.
  if (
    block.kind === "family" &&
    (block.payload as FamilyCardPayload).allergens.length === 0
  ) {
    return [];
  }
  return [
    {
      ...MAIN_PART[block.kind],
      count:
        block.kind === "pantry"
          ? String(
              pantryKept(
                block.payload as PantryCardPayload,
                edits as PantryCardEdits,
              ).length,
            )
          : undefined,
      content: cardBody(block, edits, onEdit, true),
    },
  ];
}

/** The server's side of the card, to tell when a read changed it. */
const blockState = (block: WriteCardBlock) =>
  `${block.status} ${block.receipt ?? ""}`;

/** The chat was read after a save of unknown outcome: it says how that went. */
const READ_AGAIN = { unsure: null, status: null, actedOn: null } as const;

/** Undone, so whatever a save before it said is over. */
const UNDONE = { undone: true, unsure: null, error: null, retry: false };

/**
 * A Coach write card (spec 2026-11-09): the controls for its kind inside the
 * shared shell, with Save, then Undo. Nothing is written until the user taps
 * Save, except a small food log the Coach applied at once (Coach roadmap
 * T2), which arrives saved with Undo. Undo has no timer (WCAG 2.2.1): it stays until the user sends the
 * next message or leaves the screen (the server still refuses it after 60 s).
 */
export default function WriteCard({
  block,
  edits,
  onEdit,
  replyInFlight = false,
  isActive,
  home = false,
  askAgain,
}: Props) {
  const haptics = useHaptics();
  const { save, undo, refresh, reread } = useWriteCard(
    block.cardId,
    block.kind,
  );
  // What this device just did (saved / undone). It wins over the block's
  // status until a refetch catches up — except that a newer card locking
  // this one (replaced / expired) always wins.
  // What this device did (saving, saved, undone, an error) lives in a store
  // keyed by cardId, so it survives the footer-to-saved-row remount (L34).
  const session = useWriteCardSession(block.cardId);
  const update = (patch: Partial<WriteCardSession>) =>
    updateWriteCardSession(block.cardId, patch);
  // A card that mounts already saved (a log applied at once, the saved copy
  // taking over from the streamed one, a reopened chat) does not fade in:
  // only a save made on this card does.
  const [mountedSaved] = useState(
    () =>
      effectiveCardStatus(block.status, getWriteCardSession(block.cardId)) ===
      "saved",
  );
  // Sending the next message ends Undo, also for a log applied at once (a
  // failed send does not bring it back).
  useEffect(() => {
    if (replyInFlight) {
      updateWriteCardSession(block.cardId, {
        undoVisible: false,
        atOnceClosed: true,
      });
    }
  }, [replyInFlight, block.cardId]);

  // After a save whose outcome is unknown, what this phone did before (an
  // Undo) no longer counts, but only once the chat was really read: until
  // then the card on screen can still be the save before that Undo.
  const trustServer = () => {
    // Queued behind the query's own news, so the new card is there first.
    notifyManager.schedule(() => {
      const { unsure, busy } = getWriteCardSession(block.cardId);
      if (unsure === null || busy) return;
      update(READ_AGAIN);
    });
  };
  // Also when only the newest messages were read again and the card came back
  // different.
  const said = blockState(block);
  const latestSaid = useRef(said);
  useEffect(() => {
    latestSaid.current = said;
  }, [said]);
  const { unsure, busy } = session;
  useEffect(() => {
    if (unsure === null || busy || unsure === said) return;
    updateWriteCardSession(block.cardId, READ_AGAIN);
  }, [unsure, busy, said, block.cardId]);

  const handleSave = async () => {
    // Read the store, not this render: another copy may have started a save.
    if (getWriteCardSession(block.cardId).busy) return;
    update({ busy: true, saving: true, error: null, retry: false });
    const actedOn = block.status;
    // At home the screen reader is moved to the line instead. Outside the
    // `try`: React Compiler cannot lower `&&` in one, and would skip this
    // whole component.
    const announce = Platform.OS === "ios" && !home;
    // The slide buzzes as its tick comes in.
    const slides = home && block.kind === "food";
    try {
      const result = await save(edits as Record<string, unknown>);
      update({
        receipt: result.receipt,
        status: "saved",
        actedOn,
        undone: false,
        unsure: null,
      });
      if (!slides) {
        haptics.notification(Haptics.NotificationFeedbackType.Success);
      }
      if (announce) {
        AccessibilityInfo.announceForAccessibility(result.receipt);
      }
      update({ undoVisible: true });
    } catch (err) {
      haptics.notification(Haptics.NotificationFeedbackType.Error);
      if (home) {
        const { message, retry, stale } = saveFailure(err);
        update({ error: message, retry });
        // Refused, or no answer: read how the card really stands. Undo is
        // ready in case it turns out to be saved.
        if (stale) {
          // What it says now, not at the tap: a read that came while saving
          // was not about this save.
          update({
            unsure: latestSaid.current,
            receipt: undefined,
            undoVisible: true,
          });
          void reread().then(trustServer);
        }
      } else {
        update({ error: saveErrorMessage(err) });
      }
    }
    // No `finally`: React Compiler cannot lower try/finally and would skip
    // this whole component (check-react-compiler-bailouts.js).
    update({ busy: false, saving: false });
  };

  const handleUndo = async () => {
    if (getWriteCardSession(block.cardId).busy) return;
    update({
      busy: true,
      undoVisible: false,
      atOnceClosed: true,
      undoError: null,
    });
    const actedOn = effectiveCardStatus(
      block.status,
      getWriteCardSession(block.cardId),
    );
    try {
      const result = await undo();
      update({ ...UNDONE, status: result.status, actedOn });
      // Both platforms: the receipt's live region unmounts with the undo, so
      // nothing else tells TalkBack (and focus goes with the Undo button).
      if (!home) AccessibilityInfo.announceForAccessibility("Undone");
    } catch (err) {
      const done = home ? alreadyUndone(err) : false;
      if (!done) {
        haptics.notification(Haptics.NotificationFeedbackType.Error);
      }
      if (done) {
        update({ ...UNDONE, status: "live", actedOn });
        void refresh();
      } else if (home) {
        const { message, retry, stale } = undoFailure(err);
        update({ undoError: message, undoVisible: retry });
        if (stale) void refresh();
      } else {
        update({ undoError: saveErrorMessage(err) });
        // Too late is final; anything else (a dropped connection) can retry.
        if (!(err instanceof ApiError && err.code === "UNDO_EXPIRED")) {
          update({ undoVisible: true });
        }
      }
    }
    update({ busy: false });
  };

  const status: WriteCardStatus = effectiveCardStatus(block.status, session);
  // A save on this device was a tap; a stored one may have been spoken (V3).
  const receipt =
    session.receipt ?? receiptWithSavedBy(block.receipt, block.savedBy);
  const { saving, error, undoError, undoVisible, atOnceClosed } = session;
  const state = cardUiState(status, { saving, error });
  // A food log the Coach applied at once (T2) arrives saved: Undo with no
  // Save tap, on the newest reply only.
  const showUndo =
    undoVisible ||
    atOnceUndoShown({
      loggedAtOnce: block.loggedAtOnce,
      status,
      isActive,
      replyInFlight,
      closed: atOnceClosed,
    });
  const asEstimate = home && isMealEstimateCard(block);
  const estimate = asEstimate
    ? mealEstimateRange(
        block.payload as FoodCardPayload,
        edits as FoodCardEdits,
      )
    : null;
  // "Just curious": folded without logging; it can still be logged while
  // the card is live.
  if (estimate && session.curious && status === "live") {
    const parts = curiousReceipt(estimate);
    return (
      <Stack gap="xs">
        <Receipt {...parts} tone="info" />
        <Button
          variant="ghost"
          size="compact"
          onPress={() => {
            update({ curious: false });
            AccessibilityInfo.announceForAccessibility("Card reopened");
          }}
        >
          Log it after all
        </Button>
      </Stack>
    );
  }
  if (home) {
    const words = SAVE_CARD_WORDS[block.kind];
    const slides = block.kind === "food";
    const row = saveCardRow(block, edits);
    // What goes in the log. A photo's row only has a range, so its slide
    // says the number.
    const calories = slides
      ? foodTotal(block.payload as FoodCardPayload, edits as FoodCardEdits)
      : 0;
    return (
      <SaveCardFrame
        view={saveCardView(status, session)}
        // The server's id: the streamed copy and the saved row share it.
        cardKey={`save-${block.cardId}`}
        row={row}
        parts={cardParts(block, edits, onEdit)}
        {...saveCardStart(block)}
        save={slides ? "slide" : "button"}
        slideLabel={
          asEstimate && canSave(block, edits)
            ? `Slide to log ${bigNumber(calories)} cal`
            : undefined
        }
        beside={
          asEstimate
            ? {
                label: "Just curious",
                onPress: () => {
                  update({ curious: true });
                  AccessibilityInfo.announceForAccessibility(
                    "Estimated, not logged. Log it after all is below.",
                  );
                },
              }
            : undefined
        }
        savedWords={words.saved}
        receipt={receiptParts(receipt ?? "Saved").text}
        onUndo={showUndo ? handleUndo : undefined}
        undoError={undoError}
        undoneWords={words.undone}
        // Not once a newer card took its place, or its day is over.
        // The answer to Undo says so before the chat is read again.
        onAddAgain={
          status === "live" && session.status !== "expired"
            ? () => update({ undone: false })
            : undefined
        }
        summary={lockedSummary(block)}
        closedWords={
          status === "replaced"
            ? "Replaced by a newer card"
            : "Closed · nothing was saved"
        }
        askAgain={status === "expired" ? askAgain : undefined}
        saving={saving}
        canSave={canSave(block, edits)}
        buttonLabel={
          slides
            ? canSave(block, edits)
              ? `Log ${row.title}, ${calories} calories`
              : "Nothing selected to log"
            : writeCardButtonLabel(block.kind, block.payload, edits)
        }
        error={error}
        unsure={session.unsure !== null}
        retry={session.retry}
        onSave={handleSave}
      />
    );
  }
  return (
    <WriteCardShell
      state={state}
      receipt={receipt}
      undoVisible={showUndo}
      fadeInSaved={!mountedSaved}
      buttonLabel={writeCardButtonLabel(block.kind, block.payload, edits)}
      canSave={canSave(block, edits)}
      error={status === "saved" ? null : error}
      undoError={status === "saved" ? undoError : null}
      onSave={handleSave}
      onUndo={handleUndo}
      lockedSummary={lockedSummary(block)}
    >
      {cardBody(block, edits, onEdit, false)}
    </WriteCardShell>
  );
}
