import React from "react";
import type { ViewInstance } from "react-native";
import Animated from "react-native-reanimated";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { CardTapControl } from "@shared/schemas/coach-card-taps";
import ActionCard from "./ActionCard";
import SuggestionList from "./SuggestionList";
import InlineChart from "./InlineChart";
import DayCard from "./DayCard";
import DayProgress from "./DayProgress";
import GroceryListCard from "./GroceryListCard";
import WeekPlan from "./WeekPlan";
import WeekProgress from "./WeekProgress";
import LiveComposedCard from "./LiveComposedCard";
import type { ComposedPlace } from "@/lib/composed-uses";
import LayoutPanel from "./LayoutPanel";
import LabelCompare from "./LabelCompare";
import WeeklyReportCard from "./WeeklyReportCard";
import CommitmentCard from "./CommitmentCard";
import QuickReplies from "./QuickReplies";
import FormBlock from "./FormBlock";
import RecipeCard from "./RecipeCard";
import RecipeHero from "./RecipeHero";
import { recipeAskKey, sentRecipeAsks } from "./recipe-hero-utils";
import MealPlanCard from "./MealPlanCard";
import CheckedTrail from "./CheckedTrail";
import WriteCard, { type AskAgain } from "./write-cards/WriteCard";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import { RecipeFinderMessage } from "@/components/recipe-finder/RecipeFinderMessage";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import { useAccessibility } from "@/hooks/useAccessibility";
import { keepReply } from "@/lib/kept-replies";
import { chatBlockRiseEntrance } from "@/constants/animations";
import type {
  FinderAction,
  FinderButton,
  FinderItem,
} from "@shared/schemas/recipe-finder";

/** What a recipe finder block needs from the chat (audit L116). */
export interface FinderContext {
  lockedButtons?: FinderButton[];
  onAction: (action: FinderAction, label: string) => void;
  onLockedButton: (button: FinderButton) => void;
  onOpenItem: (item: FinderItem) => void;
  /** "Make this mine" on a finder idea card. */
  onMakeItem?: (item: FinderItem, flowId: string) => void;
  /** The idea card being made right now, if any. */
  makingItemId?: number | null;
  expiredFlowIds?: ReadonlySet<string>;
}

interface BlockRendererProps {
  block: CoachBlock;
  onAction?: (action: Record<string, unknown>) => void;
  /** Opens a recipe's page, from an older reply's card too. */
  onOpenPage?: (action: Record<string, unknown>) => void;
  /** The card's row, where it has one, for a screen reader to land on. */
  rowRef?: React.Ref<ViewInstance>;
  /** A promise that resolves false means the message did not go. */
  onQuickReply?: (
    message: string,
    blockKey?: string,
  ) => void | Promise<boolean>;
  isUsed?: boolean;
  /** Every used key the screen holds: the recipe card's asks read theirs. */
  usedKeys?: ReadonlySet<string>;
  blockKey?: string;
  /** Recipe finder: only the latest assistant message's block is active. */
  isActive?: boolean;
  /** The recipe finder's props, as one object the chat keeps stable. */
  finder?: FinderContext;
  /** The message's text — the recipe offer shows it (the chat hides the
   *  bubble under a finder block). */
  messageContent?: string;
  /** The local day of the reply, for a card that shows what it saved then. */
  saidOn?: string;
  /** The chat's adjust-card choices by flowId; survives a card remount. */
  adjustChoices?: AdjustChoicesStore;
  /** Fade the block in on mount. Only the live copy of a just-finished
   *  reply sets this; saved messages (history, scroll-back, the swap once
   *  the reply is saved) appear without replaying an entrance. */
  animateEntry?: boolean;
  /** Where this block's entrance starts in the reply's stagger sequence. */
  entryDelayMs?: number;
  /** Coach write card: the user's edits (owned by the chat) and the setter. */
  writeCardEdits?: WriteCardEdits;
  onWriteCardEdit?: (cardId: string, edits: WriteCardEdits) => void;
  /** Coach v2 home: "Ask again" on a save card that closed unsaved. */
  askAgain?: AskAgain;
  /** Coach v2 home: draw the hero forms of cards (the meal estimate). */
  heroCards?: boolean;
  /** A chat reply is on its way (the user sent the next message). */
  replyInFlight?: boolean;
  /**
   * Card taps (Coach roadmap C2). A saved message's row passes all three;
   * `blockIndex` is the card's position in the stored message. A card with
   * no saved message yet (the streaming reply) passes none and reports
   * nothing: its id is not known, and is never guessed.
   */
  onCardTap?: (
    messageId: number,
    blockIndex: number,
    control: CardTapControl,
    itemIndex?: number,
  ) => void;
  messageId?: number;
  blockIndex?: number;
  /** Drawn in the card sheet (Coach roadmap M1): a plan opens with every day shown. */
  presentation?: "inline" | "sheet";
}

type CardTapReporter = (control: CardTapControl, itemIndex?: number) => void;

const noop = () => {};

export default function BlockRenderer({
  animateEntry = false,
  entryDelayMs = 0,
  onCardTap,
  messageId,
  blockIndex,
  ...props
}: BlockRendererProps) {
  const { reducedMotion } = useAccessibility();
  const animate = animateEntry && !reducedMotion;
  // Memoized: the cards are React.memo and a new function each render would
  // redraw them.
  const onTap = React.useMemo<CardTapReporter | undefined>(
    () =>
      onCardTap && messageId !== undefined && blockIndex !== undefined
        ? (control, itemIndex) =>
            onCardTap(messageId, blockIndex, control, itemIndex)
        : undefined,
    [onCardTap, messageId, blockIndex],
  );
  // As for a tap: a card with no saved message has nowhere to point.
  const place =
    messageId !== undefined && blockIndex !== undefined
      ? { messageId, blockIndex }
      : undefined;
  const content = renderBlock(props, animate, entryDelayMs, onTap, place);

  // A quick-reply row staggers its own chips; everything else enters whole.
  if (!content || !animate || props.block.type === "quick_replies") {
    return content;
  }

  return (
    <Animated.View entering={chatBlockRiseEntrance(entryDelayMs)}>
      {content}
    </Animated.View>
  );
}

function renderBlock(
  {
    block,
    onAction,
    onOpenPage,
    rowRef,
    onQuickReply,
    isUsed,
    usedKeys,
    blockKey,
    isActive,
    finder,
    messageContent,
    saidOn,
    adjustChoices,
    writeCardEdits,
    onWriteCardEdit,
    replyInFlight,
    presentation,
    heroCards,
    askAgain,
  }: Omit<
    BlockRendererProps,
    "animateEntry" | "entryDelayMs" | "onCardTap" | "messageId" | "blockIndex"
  >,
  animateEntry: boolean,
  entryDelayMs: number,
  onTap: CardTapReporter | undefined,
  place: ComposedPlace | undefined,
) {
  switch (block.type) {
    case "action_card":
      return <ActionCard block={block} onAction={onAction} onTap={onTap} />;
    case "suggestion_list":
      return <SuggestionList block={block} onAction={onAction} onTap={onTap} />;
    case "inline_chart":
      return <InlineChart block={block} />;
    case "day_progress":
      return <DayProgress block={block} />;
    case "day_log":
      // Asked for by the new home only, but both Coaches read one chat:
      // today's Coach draws a saved one as its own day card.
      return heroCards ? (
        <DayCard
          date={block.date}
          snapshot={block.snapshot}
          canAct={!!isActive}
          onLog={place && (() => keepReply(place.messageId))}
          cardKey={isActive ? blockKey : undefined}
          rowRef={rowRef}
          saidOn={saidOn}
        />
      ) : (
        <DayProgress
          block={{
            type: "day_progress",
            date: block.date,
            snapshot: {
              totals: block.snapshot.totals,
              goals: block.snapshot.goals,
            },
          }}
        />
      );
    case "week_plan":
      // Asked for by the new home only. Today's Coach has no card like it, so
      // it shows the reply's text alone.
      return heroCards ? (
        <WeekPlan
          snapshot={block.snapshot}
          live={!!isActive}
          // As the recipe card: an older one remembers nothing.
          cardKey={isActive ? blockKey : undefined}
          rowRef={rowRef}
          saidOn={saidOn}
        />
      ) : null;
    case "grocery_list":
      // As the week plan: the new home's only.
      return heroCards ? (
        <GroceryListCard
          listId={block.listId}
          snapshot={block.snapshot}
          live={!!isActive}
          // As the recipe card: an older one remembers nothing.
          cardKey={isActive ? blockKey : undefined}
          rowRef={rowRef}
          saidOn={saidOn}
        />
      ) : null;
    case "week_progress":
      return (
        <WeekProgress
          block={block}
          newest={!!isActive}
          // As the recipe card: an older one remembers nothing.
          cardKey={isActive ? blockKey : undefined}
          rowRef={rowRef}
          saidOn={saidOn}
        />
      );
    case "layout_panel":
      return <LayoutPanel block={block} />;
    case "composed_card":
      // As the week plan: the new home's only, where every card is saved.
      return heroCards && place && blockKey ? (
        <LiveComposedCard
          block={block}
          cardKey={blockKey}
          place={place}
          onAction={onAction}
          onQuickReply={onQuickReply}
          usedKeys={usedKeys}
          replyInFlight={replyInFlight}
        />
      ) : null;
    case "label_compare":
      return <LabelCompare block={block} />;
    case "weekly_report":
      return <WeeklyReportCard block={block} onTap={onTap} />;
    case "commitment_card":
      return <CommitmentCard block={block} onTap={onTap} />;
    case "quick_replies":
      return (
        <QuickReplies
          block={block}
          onSelect={onQuickReply}
          blockKey={blockKey}
          used={isUsed}
          animateEntry={animateEntry}
          entryDelayMs={entryDelayMs}
        />
      );
    case "form":
      // Live on the latest reply only (a row passes isActive; the copy of a
      // just-finished reply passes nothing), and until it is answered.
      return (
        <FormBlock
          block={block}
          onSubmit={onQuickReply}
          blockKey={blockKey}
          live={isActive !== false && !isUsed}
          busy={replyInFlight}
        />
      );
    case "recipe_card":
    case "my_recipe":
      // The new Coach home draws the recipe hero; today's Coach keeps its
      // card, which opens community recipes only.
      return heroCards ? (
        <RecipeHero
          block={block}
          live={!!isActive}
          // An older card remembers nothing: it folds again out of sight.
          cardKey={isActive ? blockKey : undefined}
          rowRef={rowRef}
          onAction={onAction}
          onOpenPage={onOpenPage}
          onTap={onTap}
          onSave={place && (() => keepReply(place.messageId))}
          onAsk={
            onQuickReply
              ? (m, which) =>
                  onQuickReply(m, recipeAskKey(blockKey ?? "", which))
              : undefined
          }
          asked={sentRecipeAsks(usedKeys, blockKey ?? "")}
          busy={replyInFlight}
        />
      ) : block.type === "recipe_card" ? (
        <RecipeCard block={block} onAction={onAction} onTap={onTap} />
      ) : null;
    case "meal_plan_card":
      return (
        <MealPlanCard
          block={block}
          onAction={onAction}
          onTap={onTap}
          initiallyExpanded={presentation === "sheet"}
        />
      );
    case "write_card":
      return (
        <WriteCard
          block={block}
          edits={writeCardEdits ?? block.edits ?? {}}
          onEdit={(e) => onWriteCardEdit?.(block.cardId, e)}
          replyInFlight={replyInFlight}
          isActive={isActive}
          home={heroCards}
          askAgain={askAgain}
        />
      );
    case "checked_trail":
      return <CheckedTrail items={block.items} />;
    case "recipe_results":
    case "recipe_questions":
    case "recipe_offer":
    case "recipe_adjust":
      return (
        <RecipeFinderMessage
          block={block}
          content={messageContent}
          adjustChoices={adjustChoices}
          isActive={!!isActive}
          lockedButtons={finder?.lockedButtons}
          onAction={finder?.onAction ?? noop}
          onLockedButton={finder?.onLockedButton ?? noop}
          onOpenItem={finder?.onOpenItem ?? noop}
          onMakeItem={finder?.onMakeItem}
          makingId={finder?.makingItemId}
          expiredFlowIds={finder?.expiredFlowIds}
        />
      );
    default:
      return null;
  }
}
