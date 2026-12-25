/**
 * Development builds only: draws the card eval's saved replies as the new
 * Coach home does, one at a time, for `npm run eval:cards:pictures`. The
 * script answers each request with what to draw next, after taking the picture
 * of what is on screen.
 *
 * The cards show the numbers saved with the reply: nothing here loads, and the
 * clock reads the eval's day while the screen is open.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ChatBubble } from "@/components/ChatBubble";
import { CoachCardHost } from "@/components/coach/CoachCardHost";
import type { FinderContext } from "@/components/coach/blocks";
import { Button, KitText } from "@/components/kit";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import { Spacing } from "@/constants/theme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { useTheme } from "@/hooks/useTheme";
import {
  CARD_PICTURES_PORT,
  type PictureStep,
} from "@shared/lib/card-pictures";
import { startClockAt } from "@shared/lib/moved-clock";

const STEP_URL = `http://localhost:${CARD_PICTURES_PORT}/step`;
/** Entrances and fonts have come to rest by then. */
const SETTLE_MS = 1200;

const nothing = () => {};
const NO_KEYS: ReadonlySet<string> = new Set();
const NO_EDITS = {};
const FINDER: FinderContext = {
  onAction: nothing,
  onLockedButton: nothing,
  onOpenItem: nothing,
};
const CHOICES: AdjustChoicesStore = new Map();

/** What to draw next, or null when the script does not answer. */
async function fetchStep(query: string): Promise<PictureStep | null> {
  try {
    const res = await fetch(STEP_URL + query);
    return (await res.json()) as PictureStep;
  } catch {
    return null;
  }
}

/** Every read stays off, the ones that bring their own fetch too. */
function quietClient(): QueryClient {
  const client = new QueryClient({
    // Never called; without one, a read that relies on the app's own warns.
    defaultOptions: { queries: { queryFn: () => null } },
  });
  const usual = client.defaultQueryOptions.bind(client);
  client.defaultQueryOptions = ((options: Parameters<typeof usual>[0]) => ({
    ...usual(options),
    enabled: false,
  })) as typeof client.defaultQueryOptions;
  return client;
}

export default function CardResultsScreen() {
  const { theme } = useTheme();
  const headerInset = useHeaderContentInset(Spacing.lg);
  const navigation = useNavigation();
  const budget = useBottomBudget();
  // On iOS the screen opens over the floating Coach button; not on Android.
  const bottom = Platform.OS === "ios" ? Spacing.lg : budget;
  const [client] = useState(quietClient);
  const [step, setStep] = useState<PictureStep | null>(null);
  const [failed, setFailed] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const size = useRef({ height: 0, view: 0 });
  const open = useRef(true);
  const undoClock = useRef<(() => void) | null>(null);

  const ask = useCallback(async (query: string) => {
    const next = await fetchStep(query);
    if (!open.current) return;
    setFailed(!next);
    if (!next) return;
    // Before the first card is drawn, so none sees the real day.
    if (!next.done && !undoClock.current) {
      undoClock.current = startClockAt(new Date(next.now));
    }
    setStep(next);
  }, []);

  useEffect(() => {
    open.current = true;
    const timer = setTimeout(() => void ask(""), 0);
    return () => {
      clearTimeout(timer);
      open.current = false;
      undoClock.current?.();
      undoClock.current = null;
    };
  }, [ask]);

  useEffect(() => {
    if (!step || step.done) return;
    scroll.current?.scrollTo({ y: step.y, animated: false });
    const timer = setTimeout(() => {
      const { height, view } = size.current;
      void ask(`?height=${Math.round(height)}&view=${Math.round(view)}`);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [ask, step]);

  const picture = step && !step.done ? step.picture : null;
  const close = (
    <Button
      size="compact"
      variant="outline"
      onPress={() => navigation.goBack()}
    >
      Close
    </Button>
  );
  return (
    <ScrollView
      ref={scroll}
      style={{ backgroundColor: theme.backgroundRoot }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: headerInset, paddingBottom: bottom },
      ]}
      onLayout={(e) => {
        size.current.view = e.nativeEvent.layout.height - headerInset - bottom;
      }}
      onContentSizeChange={(_width, height) => {
        size.current.height = height - headerInset - bottom;
      }}
    >
      {failed ? (
        <>
          <KitText>
            {"No picture script. Start it with npm run eval:cards:pictures."}
          </KitText>
          <Button size="compact" onPress={() => void ask("")}>
            Try again
          </Button>
          {close}
        </>
      ) : step?.done ? (
        <>
          <KitText>All pictures are taken.</KitText>
          {close}
        </>
      ) : picture ? (
        <QueryClientProvider client={client}>
          <View key={picture.id} style={styles.turn}>
            <KitText variant="caption">{picture.id}</KitText>
            <ChatBubble role="user" content={picture.message} />
            {picture.text.trim().length > 0 ? (
              <ChatBubble role="assistant" content={picture.text} />
            ) : null}
            <CoachCardHost
              messageId={1}
              blocks={picture.blocks}
              content={picture.text}
              live
              liveCardId={null}
              replyInFlight={false}
              usedKeys={NO_KEYS}
              onAction={nothing}
              onQuickReply={nothing}
              cardEdits={NO_EDITS}
              onWriteCardEdit={nothing}
              finder={FINDER}
              finderPaused={false}
              adjustChoices={CHOICES}
            />
            {picture.note ? (
              <KitText variant="secondary">{picture.note}</KitText>
            ) : null}
          </View>
        </QueryClientProvider>
      ) : (
        <KitText>Waiting for the first reply.</KitText>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg },
  turn: { gap: Spacing.sm },
});
