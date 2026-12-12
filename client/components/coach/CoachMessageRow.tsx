import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ChatBubble } from "@/components/ChatBubble";
import BlockRenderer, { type FinderContext } from "@/components/coach/blocks";
import BriefStatTiles from "@/components/coach/BriefStatTiles";
import CardSurfaceControls from "@/components/coach/CardSurfaceControls";
import { cardSurfaces, pinKey } from "@/components/coach/card-surface-utils";
import MemoryRefsTag from "@/components/coach/MemoryRefsTag";
import ReportReplyButton from "@/components/coach/ReportReplyButton";
import { RecipeCard as GeneratedRecipeCard } from "@/components/recipe-chat/RecipeCard";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import type { MessageView } from "@/components/coach/coach-chat-utils";
import type { ChatMessage, StreamingRecipe } from "@/hooks/useChat";
import { useTheme } from "@/hooks/useTheme";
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
}

/** What the row needs from the chat for Open and Pin (Coach roadmap M1). */
export interface CardSurfacesContext {
  /** `pinKey` of the pinned card, if any. */
  pinnedKey: string | null;
  onOpen: (messageId: number, blockIndex: number, block: CoachBlock) => void;
  onTogglePin: (
    messageId: number,
    blockIndex: number,
    block: CoachBlock,
  ) => void;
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
}: CoachMessageRowProps) {
  const { theme } = useTheme();
  const {
    isAssistant,
    hasFinderBlock,
    isHeld,
    blocksForMsg,
    isRetryTarget,
    memoryRefIds,
    savedRecipeId,
  } = view;
  const briefStats = savedBriefStats(msg);
  return (
    <View>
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
                pinned={surfaces.pinnedKey === pinKey(msg.id, i)}
                onOpen={() => surfaces.onOpen(msg.id, i, block)}
                onTogglePin={() => surfaces.onTogglePin(msg.id, i, block)}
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
          and block-only replies included. Not while the footer still
          shows the rest of this reply. */}
      {isAssistant && !isHeld ? <ReportReplyButton messageId={msg.id} /> : null}
      {isRetryTarget && (
        <Pressable
          onPress={onRetry}
          style={({ pressed }) => [
            styles.retryButton,
            pressed && { opacity: 0.7 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Regenerate response"
        >
          <Text style={[styles.retryText, { color: theme.textSecondary }]}>
            ↺ Regenerate
          </Text>
        </Pressable>
      )}
    </View>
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
  retryButton: {
    alignSelf: "flex-start",
    paddingVertical: 12,
    paddingHorizontal: Spacing.sm,
    marginTop: 2,
    // WCAG 2.5.5 AAA: lift the tap target to ≥44pt. alignSelf: flex-start keeps
    // the width hugging the label; minHeight raises height only.
    minHeight: 44,
    justifyContent: "center",
  },
  retryText: { fontSize: 12 },
});
