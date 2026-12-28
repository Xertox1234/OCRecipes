/**
 * Where the pill is: at the top of the page in front, which moves down for it,
 * or in the sheet that lies over the page. Never both, and never over anything.
 */
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { HeaderHeightContext } from "@react-navigation/elements";
import { useIsFocused } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import {
  JobPill,
  kitAnimate,
  useKitHaptics,
  useKitMotion,
} from "@/components/kit";
import { Spacing } from "@/constants/theme";
import { useColumnBleed } from "@/hooks/useContentWidth";
import { announceTogether } from "@/lib/announce-together";
import {
  coverPages,
  dropJob,
  pillFor,
  putAway,
  takeNews,
  useJobs,
  usePagesCovered,
} from "@/lib/jobs";
import { useSheetOpen } from "@/lib/open-sheets";
import { PagePlaceContext } from "@/lib/page-place";
import { openJob } from "./openJob";

type Pill = NonNullable<ReturnType<typeof pillFor>>;

/** How far a card's top edge is below the status bar on an iPhone. */
const CARD_GAP = 10;

/** Outside the hook: the React Compiler gives up on two `?.` in one test. */
function samePill(a: Pill | null, b: Pill | null): boolean {
  return a?.job === b?.job && a?.more === b?.more;
}

/**
 * The pill to draw. `frozen` keeps the one there was: a page that slides away
 * must not jump while it can still be seen. `leaving`: there is none any more,
 * and the last one is on its way out.
 */
function usePill({ frozen, hidden }: { frozen: boolean; hidden: boolean }) {
  const jobs = useJobs();
  const live = hidden ? null : pillFor(jobs);
  const [now, setNow] = useState<Pill | null>(null);
  const [drawn, setDrawn] = useState<Pill | null>(null);
  // By its parts: `live` is a new object each time, and a memo does not help: the
  // React Compiler's cache is lost when a first render sets state.
  if (!frozen && !samePill(live, now)) {
    setNow(live);
    setDrawn(live ?? now);
  }
  const gone = useCallback(() => setDrawn(null), [setDrawn]);

  // Felt and said by whoever is in front, once for all that ended.
  const haptic = useKitHaptics();
  useEffect(() => {
    if (frozen || hidden) return;
    const news = takeNews();
    if (news.length === 0) return;
    haptic(news.some((job) => job.state === "ready") ? "success" : "error");
    news.forEach(({ state, target, words }) =>
      announceTogether(
        state === "ready" && target ? `${words}. Open available.` : words,
      ),
    );
  }, [jobs, frozen, hidden, haptic]);

  // `now` first: a last one's way out can end just after a new one came.
  return { drawn: now ?? drawn, leaving: now === null, gone };
}

/** The row the pill is in. It grows from `top`, and what is below moves with it. */
function PillRow({
  pill,
  leaving,
  behind = false,
  top,
  onHeight,
  onGone,
  onLeave,
}: {
  pill: Pill;
  leaving: boolean;
  /** A sheet lies over it: seen, but out of a screen reader's reach. */
  behind?: boolean;
  /** Room above it: the status bar, or a header. */
  top: number;
  onHeight?: (height: number) => void;
  onGone: () => void;
  onLeave?: () => void;
}) {
  const { reducedMotion } = useKitMotion();
  const queryClient = useQueryClient();
  const haptic = useKitHaptics();
  const { job, more } = pill;

  const [height, setHeight] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => {
    const measured = e.nativeEvent.layout.height;
    setHeight(measured);
    onHeight?.(measured);
  };

  const room = useSharedValue(0);
  useEffect(() => {
    room.set(
      kitAnimate(leaving ? 0 : height, "settle", reducedMotion, (finished) => {
        "worklet";
        if (finished && leaving) scheduleOnRN(onGone);
      }),
    );
  }, [leaving, height, reducedMotion, room, onGone]);
  const rowStyle = useAnimatedStyle(() => ({
    height: top + Math.max(0, room.get()),
  }));
  const pillStyle = useAnimatedStyle(() => {
    const there = height > 0 ? Math.min(1, room.get() / height) : 0;
    return {
      opacity: there,
      transform: [{ translateY: (there - 1) * height * 0.5 }],
    };
  });

  const open = () => {
    if (!job.target) return;
    haptic("tap");
    onLeave?.();
    if (openJob(queryClient, job.target) && job.state !== "running")
      dropJob(job.id);
  };

  return (
    <Animated.View
      style={[styles.row, rowStyle]}
      pointerEvents={leaving ? "none" : "box-none"}
      accessibilityElementsHidden={leaving || behind}
      importantForAccessibility={
        leaving || behind ? "no-hide-descendants" : "auto"
      }
    >
      <Animated.View
        style={[styles.pill, { top }, pillStyle]}
        onLayout={onLayout}
        pointerEvents="box-none"
      >
        <JobPill
          key={job.id}
          job={job}
          more={more}
          onOpen={open}
          onPutAway={() => putAway(job.id)}
        />
      </Animated.View>
    </Animated.View>
  );
}

/** A page, and the pill above it while there is one. */
export function WithPagePill({
  card,
  children,
}: {
  /** Opened as a card, which starts below the status bar already. */
  card: boolean;
  children: React.ReactElement;
}) {
  const focused = useIsFocused();
  const covered = usePagesCovered();
  const behind = useSheetOpen();
  const { drawn, leaving, gone } = usePill({
    frozen: !focused,
    hidden: covered,
  });

  const insets = useContext(SafeAreaInsetsContext);
  const headerHeight = useContext(HeaderHeightContext);
  const windowTop = insets?.top ?? 0;
  const top = headerHeight || (card ? 0 : windowTop);
  const [height, setHeight] = useState(0);

  const bleed = useColumnBleed();
  const pushed = drawn !== null;
  const pageInsets = useMemo(
    () => (pushed && insets ? { ...insets, top: 0 } : insets),
    [pushed, insets],
  );
  const place = useMemo(
    () => ({
      windowTop,
      pushed: pushed ? top + height + (card ? windowTop + CARD_GAP : 0) : 0,
    }),
    [windowTop, pushed, top, height, card],
  );

  // The same tree with and without a pill: the page must not start again.
  return (
    <>
      {drawn ? (
        <PillRow
          pill={drawn}
          leaving={leaving}
          behind={behind}
          top={top}
          onHeight={setHeight}
          onGone={gone}
        />
      ) : null}
      <View
        key="page"
        style={[
          styles.clip,
          {
            marginLeft: -bleed,
            marginRight: -bleed,
            paddingLeft: bleed,
            paddingRight: bleed,
          },
        ]}
      >
        <View style={styles.page}>
          <PagePlaceContext.Provider value={place}>
            <SafeAreaInsetsContext.Provider value={pageInsets}>
              <HeaderHeightContext.Provider value={pushed ? 0 : headerHeight}>
                {children}
              </HeaderHeightContext.Provider>
            </SafeAreaInsetsContext.Provider>
          </PagePlaceContext.Provider>
        </View>
      </View>
    </>
  );
}

/** The pill in a sheet over the page, whose own goes meanwhile. */
export function SheetPill({
  onLeave,
}: {
  /** Closes the sheet: what a tap opens would be under it. */
  onLeave: () => void;
}) {
  useEffect(() => coverPages(), []);
  const { drawn, leaving, gone } = usePill({ frozen: false, hidden: false });
  return drawn ? (
    <PillRow
      pill={drawn}
      leaving={leaving}
      top={0}
      onGone={gone}
      onLeave={onLeave}
    />
  ) : null;
}

const styles = StyleSheet.create({
  row: { overflow: "hidden" },
  pill: {
    position: "absolute",
    left: 0,
    right: 0,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  // Clipped: pages keep things out of sight just above their top edge, which is
  // where the pill is. As wide as the window: on a tablet some bars reach past
  // the page's column (`useColumnBleed`).
  clip: { flex: 1, overflow: "hidden" },
  page: { flex: 1 },
});
