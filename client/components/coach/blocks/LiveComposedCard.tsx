/**
 * A card the Coach put together, in the chat: its buttons act. What opens or
 * asks goes the way every card's does; what saves goes to the server, which
 * reads the button from the card it stored (Coach v2 Phase 5).
 */
import React, { useContext } from "react";

import { useComposedButtons } from "@/hooks/useComposedButtons";
import { useNeedsNow } from "@/hooks/useNeedsNow";
import type { ComposedPlace } from "@/lib/composed-uses";
import { useLocalToday } from "@/hooks/useLocalToday";
import type {
  ComposedButton,
  ComposedCardBlock,
} from "@shared/schemas/composed-card";
import { ComposedOpenContext } from "../composed-open-context";
import ComposedCard, { useComposedPicks } from "./ComposedCard";
import {
  countedNeeds,
  optionNow,
  peopleMoved,
  recipeAction,
} from "./composed-card-utils";

interface Props {
  block: ComposedCardBlock;
  cardKey: string;
  place: ComposedPlace;
  /** Absent on an older reply's card: it shows what was done, no more. */
  onAction?: (action: Record<string, unknown>) => void;
  onQuickReply?: (message: string, key: string) => void | Promise<boolean>;
  usedKeys?: ReadonlySet<string>;
  replyInFlight?: boolean;
}

export default function LiveComposedCard({
  block,
  cardKey,
  place,
  onAction,
  onQuickReply,
  usedKeys,
  replyInFlight = false,
}: Props) {
  const today = useLocalToday();
  const { picks, onPick } = useComposedPicks(block, cardKey);
  const { choice, people } = picks;
  const opens = useContext(ComposedOpenContext);
  const live = onAction !== undefined;
  // Sending the next message ends Undo, as on a save card.
  const { shown, onSave } = useComposedButtons(
    block,
    place,
    live && !replyInFlight,
    replyInFlight,
  );
  const counted = countedNeeds(block);
  const needsNow = useNeedsNow(
    place,
    live && counted && peopleMoved(block, people, counted.recipe)
      ? people
      : null,
  );
  const askKey = (button: ComposedButton) =>
    `${cardKey}:${button.id}:${optionNow(button, choice)}`;

  return (
    <ComposedCard
      block={block}
      picks={picks}
      onPick={onPick}
      shown={shown}
      needsNow={needsNow}
      isOff={(button) =>
        button.action === "ask_coach" &&
        (replyInFlight || !!usedKeys?.has(askKey(button)))
      }
      onTap={
        onAction
          ? (_tap, button, opener) => {
              const index = optionNow(button, choice);
              switch (button.action) {
                case "open_recipe":
                case "start_cooking": {
                  const action = recipeAction(button, {
                    card: block,
                    today,
                    choice,
                    people,
                  });
                  if (action) onAction(action);
                  return;
                }
                case "open_view":
                  opens?.view(button.options[index].target.view, opener);
                  return;
                case "open_day":
                  opens?.day(button.options[index].target.date, opener);
                  return;
                case "ask_coach":
                  void onQuickReply?.(
                    button.options[index].target.message,
                    askKey(button),
                  );
                  return;
                default:
                  void onSave(button, index, people);
              }
            }
          : undefined
      }
    />
  );
}
