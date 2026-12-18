import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { ChatBubble } from "@/components/ChatBubble";
import BlockRenderer, { type FinderContext } from "@/components/coach/blocks";
import BriefStatTiles from "@/components/coach/BriefStatTiles";
import CardSurfaceControls from "@/components/coach/CardSurfaceControls";
import {
  cardSurfaces,
  type CardSurfacesContext,
} from "@/components/coach/card-surface-utils";
import MemoryRefsTag from "@/components/coach/MemoryRefsTag";
import ReplyActions from "@/components/coach/ReplyActions";
import { useReplyRating } from "@/hooks/useReplyRating";
import { isSafetyReplyText } from "@shared/constants/coach-safety-messages";
import { RecipeCard as GeneratedRecipeCard } from "@/components/recipe-chat/RecipeCard";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import type { MessageView } from "@/components/coach/coach-chat-utils";
import type { ChatMessage, StreamingRecipe } from "@/hooks/useChat";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useHaptics } from "@/hooks/useHaptics";
import { chatReplyTextFadeMs } from "@/constants/animations";
import { Spacing } from "@/constants/theme";
import { savedBriefStats } from "@shared/lib/opening-brief";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
type BlockRendererProps = React.ComponentProps<typeof BlockRenderer>;

interface CoachMessageRowProps {
  message: ChatMessage;
  view: MessageView;
  /** This message is the one being read aloud right now. */
  isSpeaking: boolean;
  /** Read aloud (Coach Pro); left out, the bubble has no speak control. */
  onSpeak?: (messageId: number, content: string) => void;
  /** A live reply is streaming below this row. */
  showLiveReply: boolean;
  isActive: boolean;
  usedQuickReplies: ReadonlySet<string>;
  onBlockAction: NonNullable<BlockRendererProps["onAction"]>;
  onQuickReply: NonNullable<BlockRendererProps["onQuickReply"]>;
  /** Card taps (Coach roadmap C2); the chat keeps it stable. */
  onCardTap?: BlockRendererProps["onCardTap"];
  finder: FinderContext;
  adjustChoices: AdjustChoicesStore;
  /** Only the edits of this row's own write cards. */
  writeCardEdits: Record<string, WriteCardEdits>;
  onWriteCardEdit: (cardId: string, edits: WriteCardEdits) => void;
  generated:
    | { recipe: StreamingRecipe; allergenWarning: string | null }
    | undefined;
  isSavingRecipe: boolean;
  isRecipeFavourited: boolean;
  onSaveRecipe: (messageId: number) => void;
  onFavouriteRecipe: (messageId: number, savedRecipeId: number | null) => void;
  onRetry: () => void;
  /** Open and Pin under the cards that have them (Coach roadmap M1). */
  surfaces?: CardSurfacesContext;
  /** The place of this message's pinned card, if one of them is pinned. */
  pinnedBlockIndex?: number | null;
}

/** One saved chat message: its bubble, blocks, recipe card and reply actions. */
function CoachMessageRowImpl({
  message: msg,
  view,
  isSpeaking,
  onSpeak,
  showLiveReply,
  isActive,
  usedQuickReplies,
  onBlockAction,
  onQuickReply,
  onCardTap,
  finder,
  adjustChoices,
  writeCardEdits,
  onWriteCardEdit,
  generated,
  isSavingRecipe,
  isRecipeFavourited,
  onSaveRecipe,
  onFavouriteRecipe,
  onRetry,
  surfaces,
  pinnedBlockIndex = null,
}: CoachMessageRowProps) {
  const {
    isAssistant,
    hasFinderBlock,
    isHeld,
    blocksForMsg,
    isRetryTarget,
    isLatestReply,
    memoryRefIds,
    savedRecipeId,
  } = view;
  const briefStats = savedBriefStats(msg);
  // Coach v2 step 1: thumbs on a saved reply. Not on a held one (the footer
  // still holds the rest of it) nor on a fixed safety reply, which is not
  // the Coach's answer to rate.
  const canRate = isAssistant && !isHeld && !isSafetyReplyText(msg.content);
  const rating = useReplyRating({
    conversationId: msg.conversationId,
    messageId: msg.id,
    metadata: msg.metadata,
  });
  const { screenReaderEnabled, reducedMotion } = useAccessibility();
  const haptics = useHaptics();
  // Owner 2026-12-15: only the newest reply draws its action row. An older
  // reply's row sat orphaned under the header once its text scrolled away,
  // so there a long-press shows it and the next one hides it. A screen
  // reader has no dependable long-press, and every reply must stay reportable
  // (privacy audit G7), so there every reply keeps its row.
  const [revealed, setRevealed] = useState(false);
  const canReveal = isAssistant && !isLatestReply && !screenReaderEnabled;
  const showActions =
    isAssistant && (isLatestReply || screenReaderEnabled || revealed);
  const toggleActions = () => {
    haptics.selection();
    setRevealed((r) => !r);
  };
  return (
    // Always a Pressable, so a reply turning old keeps its children mounted.
    // Not accessible: a grouped row would hide its cards' own buttons.
    <Pressable
      testID={`reply-press-${msg.id}`}
      accessible={false}
      onLongPress={canReveal ? toggleActions : undefined}
    >
      {!hasFinderBlock && (
        <ChatBubble
          role={msg.role as "user" | "assistant"}
          content={msg.content}
          onSpeak={
            isAssistant && onSpeak
              ? () => onSpeak(msg.id, msg.content)
              : undefined
          }
          isSpeaking={isSpeaking}
          showSpeakButton={false}
          rating={canRate ? rating.rating : undefined}
          onRate={canRate ? (r) => void rating.rate(r) : undefined}
        />
      )}
      {briefStats.length > 0 && (
        // The saved opening brief keeps the tiles it was shown with; one
        // screen-reader stop for the row, as an inline_chart stat_row has.
        <View
          style={styles.briefStats}
          accessible
          accessibilityLabel={briefStats
            .map((s) => `${s.label}: ${s.value}`)
            .join(", ")}
        >
          <BriefStatTiles stats={briefStats} />
        </View>
      )}
      {blocksForMsg?.map((block: CoachBlock, i) => {
        const bKey = `${msg.id}-${i}`;
        // A held reply shows only some of its cards, so `i` is not the
        // stored position there: no Open or Pin.
        const showSurfaces = !!surfaces && !isHeld && cardSurfaces(block).open;
        return (
          <React.Fragment key={`${msg.id}-block-${i}`}>
            <BlockRenderer
              block={block}
              onAction={onBlockAction}
              onQuickReply={onQuickReply}
              blockKey={bKey}
              isUsed={usedQuickReplies.has(bKey)}
              isActive={isActive}
              finder={finder}
              messageContent={msg.content}
              adjustChoices={adjustChoices}
              writeCardEdits={
                block.type === "write_card"
                  ? writeCardEdits[block.cardId]
                  : undefined
              }
              onWriteCardEdit={onWriteCardEdit}
              replyInFlight={showLiveReply}
              // A held reply shows only some of its cards, so `i` is not the
              // stored position there.
              onCardTap={isHeld ? undefined : onCardTap}
              messageId={msg.id}
              blockIndex={i}
            />
            {showSurfaces ? (
              <CardSurfaceControls
                block={block}
                messageId={msg.id}
                blockIndex={i}
                pinned={pinnedBlockIndex === i}
                onOpen={surfaces.onOpen}
                onTogglePin={surfaces.onTogglePin}
              />
            ) : null}
          </React.Fragment>
        );
      })}
      {memoryRefIds ? <MemoryRefsTag ids={memoryRefIds} /> : null}
      {generated ? (
        <GeneratedRecipeCard
          recipe={generated.recipe}
          allergenWarning={generated.allergenWarning}
          isSaved={savedRecipeId !== null}
          isSaving={isSavingRecipe}
          onSave={() => onSaveRecipe(msg.id)}
          isFavourited={isRecipeFavourited}
          onFavourite={() => onFavouriteRecipe(msg.id, savedRecipeId)}
        />
      ) : null}
      {/* Privacy audit G7: every saved AI reply can be reported, cards
          and block-only replies included (an older reply after a
          long-press, or always with a screen reader). Not while the footer still
          shows the rest of this reply. One row with read aloud and
          Regenerate, so each reply ends the same short way. Read aloud only
          where a ChatBubble is drawn: the row's speak button is hidden from
          screen readers because the bubble carries it as an action. */}
      {showActions ? (
        <Animated.View
          entering={
            isLatestReply || reducedMotion
              ? undefined
              : FadeIn.duration(chatReplyTextFadeMs)
          }
        >
          <ReplyActions
            messageId={msg.id}
            onSpeak={
              !hasFinderBlock && onSpeak && msg.content
                ? () => onSpeak(msg.id, msg.content)
                : undefined
            }
            isSpeaking={isSpeaking}
            onRetry={isRetryTarget ? onRetry : undefined}
            showReport={isAssistant && !isHeld}
            rating={canRate ? rating : undefined}
          />
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

function shallowEqualRecord(a: object, b: object): boolean {
  if (a === b) return true;
  const aRec = a as Record<string, unknown>;
  const bRec = b as Record<string, unknown>;
  const ka = Object.keys(aRec);
  if (ka.length !== Object.keys(bRec).length) return false;
  return ka.every((k) => Object.is(aRec[k], bRec[k]));
}

/**
 * The chat builds `view` and the per-row edits fresh for every row on every
 * render; compare them by content so a tick elsewhere leaves this row alone.
 * Every other prop is compared by identity.
 */
export function areRowPropsEqual(
  prev: CoachMessageRowProps,
  next: CoachMessageRowProps,
): boolean {
  const keys = Object.keys(next) as (keyof CoachMessageRowProps)[];
  return keys.every((k) => {
    if (k === "view") {
      const a = prev.view;
      const b = next.view;
      const blocksSame =
        a.blocksForMsg === b.blocksForMsg ||
        (!!a.blocksForMsg &&
          !!b.blocksForMsg &&
          a.blocksForMsg.length === b.blocksForMsg.length &&
          a.blocksForMsg.every((blk, i) => blk === b.blocksForMsg?.[i]));
      return (
        blocksSame &&
        shallowEqualRecord(
          { ...a, blocksForMsg: null },
          { ...b, blocksForMsg: null },
        )
      );
    }
    if (k === "writeCardEdits") {
      return shallowEqualRecord(prev.writeCardEdits, next.writeCardEdits);
    }
    return Object.is(prev[k], next[k]);
  });
}

export const CoachMessageRow = React.memo(
  CoachMessageRowImpl,
  areRowPropsEqual,
);

const styles = StyleSheet.create({
  // Lines up with the bubble's text column (avatar dot + gap).
  briefStats: {
    paddingLeft: Spacing.lg + 31,
    paddingRight: Spacing.lg,
    marginBottom: Spacing.sm,
  },
});
