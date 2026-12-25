// The bottom-tab navigator with its own scene container, so the Coach tab can
// open as a full-height sheet over the tab it came from (docs/superpowers/
// specs/2026-12-15-coach-chat-sheet-design.md, Step 0). The stock
// BottomTabView sets every unfocused tab to `display: none`, which leaves
// nothing behind the sheet while it is dragged. Same TabRouter, routes,
// options and BottomTabBar as stock; only the scenes are drawn here.
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  BackHandler,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  type ParamListBase,
  type TabActionHelpers,
  TabActions,
  type TabNavigationState,
  TabRouter,
  type TabRouterOptions,
  createNavigatorFactory,
  useNavigationBuilder,
} from "@react-navigation/native";
import {
  BottomTabBar,
  BottomTabBarHeightContext,
  type BottomTabNavigationEventMap,
  type BottomTabNavigationOptions,
  type BottomTabNavigatorProps,
  type createBottomTabNavigator,
} from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  BorderRadius,
  FontFamily,
  Shadows,
  Spacing,
  tabBarHeight,
} from "@/constants/theme";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { CoachSheetFrame, SHEET_OPEN_MS } from "@/navigation/CoachSheetFrame";
import { useCoachV2 } from "@/hooks/useCoachV2";
import { isSheetTakingBack } from "@/hooks/useSheetBackHandler";
import { isCookStepOpen } from "@/lib/chat-cook-session";
import { mainTabsLayout } from "@/lib/coach-v2-storage";
import {
  SHEET_ROUTE,
  type SceneRole,
  fadeOutFrom,
  nextUnderTab,
  sceneRole,
} from "@/navigation/coach-sheet-utils";

/** Room left under the other areas for the Coach v2 "Coach" button. */
export const COACH_BUTTON_ROOM = 64;

/** The stock "fade" tab transition: 150 ms, linear (bottom-tabs FadeSpec). */
const FADE_MS = 150;

type Track = { focused: string; under: string; fadingOut: string | null };

function SheetTabNavigator({
  id,
  initialRouteName,
  backBehavior,
  children,
  layout,
  screenListeners,
  screenOptions,
  screenLayout,
}: BottomTabNavigatorProps) {
  const { state, descriptors, navigation, render } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    BottomTabNavigationOptions,
    BottomTabNavigationEventMap
  >(TabRouter, {
    id,
    initialRouteName,
    backBehavior,
    children,
    layout,
    screenListeners,
    screenOptions,
    screenLayout,
  });
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { reducedMotion } = useAccessibility();
  // Coach v2 (Phase 2): the Coach is the home; no tab bar, no closing it.
  const v2 = mainTabsLayout(useCoachV2().enabled);

  const focusedRoute = state.routes[state.index];
  const focusedName = focusedRoute.name;
  const sheetOpen = focusedName === SHEET_ROUTE;
  const firstTab = state.routes[0].name;

  // Which tab sits under the sheet, and which is fading out. Derived from
  // focus changes during render: the router's default back behaviour keeps no
  // visit order to read it back from.
  const [track, setTrack] = useState<Track>({
    focused: focusedName,
    under: sheetOpen ? firstTab : focusedName,
    fadingOut: null,
  });
  if (track.focused !== focusedName) {
    setTrack({
      focused: focusedName,
      under: nextUnderTab(track.under, focusedName),
      fadingOut: fadeOutFrom(
        track.focused,
        focusedName,
        descriptors[focusedRoute.key].options.animation,
      ),
    });
  }
  const roleOf = (name: string): SceneRole =>
    sceneRole(name, {
      focused: focusedName,
      under: track.under,
      fadingOut: track.fadingOut,
    });

  // Tabs load when first shown, as with the stock navigator's `lazy` — the
  // tab under the sheet too, so a deep link straight into the Coach still has
  // something behind it to drag down to.
  const [loaded, setLoaded] = useState<string[]>([]);
  const needed = state.routes
    .filter((route) => roleOf(route.name) !== "hidden")
    .map((route) => route.key)
    .filter((key) => !loaded.includes(key));
  if (needed.length > 0) setLoaded([...loaded, ...needed]);

  // The tab cross-fade (owner ruling 2026-10-19), between ordinary tabs only.
  // Rests at 0 (only a fading pair reads it), so a tab fading in starts
  // transparent on its first frame rather than flashing in fully opaque.
  const fade = useSharedValue(0);
  const endFade = useCallback(
    () => setTrack((t) => ({ ...t, fadingOut: null })),
    [],
  );
  useLayoutEffect(() => {
    if (!track.fadingOut) {
      fade.set(0);
      return;
    }
    if (fade.get() !== 0) fade.set(0);
    fade.set(
      withTiming(
        1,
        { duration: FADE_MS, easing: Easing.linear },
        (finished) => {
          if (finished) scheduleOnRN(endFade);
        },
      ),
    );
  }, [track.fadingOut, track.focused, fade, endFade]);

  // The sheet: 0 = shut (the tab under it shows), 1 = open.
  const progress = useSharedValue(sheetOpen ? 1 : 0);
  // The Coach stack's own index: above 0, a screen is open on top of the chat.
  const sheetRoute = state.routes.find((route) => route.name === SHEET_ROUTE);
  const sheetAtRoot = (sheetRoute?.state?.index ?? 0) === 0;
  // Such a screen has a system header. Laid out while it slides up from below
  // the screen, iOS puts that header under the clock, where Back can't be
  // tapped, and leaves it there. So it stays in place, hidden or not. Only
  // under Coach v2: without it the tab bar follows `progress`.
  const staysUp = useEffectEvent(() => v2.sheetLocked && !sheetAtRoot);
  useLayoutEffect(() => {
    if (staysUp()) {
      progress.set(1);
    } else if (!sheetOpen) {
      progress.set(0);
    } else if (reducedMotion) {
      progress.set(1);
    } else {
      progress.set(0);
      progress.set(
        withTiming(1, {
          duration: SHEET_OPEN_MS,
          easing: Easing.out(Easing.cubic),
        }),
      );
    }
  }, [sheetOpen, reducedMotion, progress]);
  // Coach v2 turned off in Settings while such a screen was held up: let the
  // tab bar back in. Its own effect, so the switch never replays the slide.
  useLayoutEffect(() => {
    if (!v2.sheetLocked && !sheetOpen) progress.set(0);
  }, [v2.sheetLocked, sheetOpen, progress]);

  // Closing hands back to the tab under the sheet, read when the slide ends.
  const underRef = useRef(track.under);
  const stateKeyRef = useRef(state.key);
  useLayoutEffect(() => {
    underRef.current = track.under;
    stateKeyRef.current = state.key;
  });
  const onClosed = useCallback(() => {
    navigation.dispatch({
      ...TabActions.jumpTo(underRef.current),
      target: stateKeyRef.current,
    });
  }, [navigation]);

  // Coach v2 opens on the Coach. The switch is read after mount, so jump
  // once when it turns out to be on rather than delay today's first frame.
  const startedOnCoachRef = useRef(false);
  useEffect(() => {
    if (!v2.startOnCoach || startedOnCoachRef.current) return;
    startedOnCoachRef.current = true;
    if (!sheetOpen) {
      navigation.dispatch({
        ...TabActions.jumpTo(SHEET_ROUTE),
        target: state.key,
      });
    }
  }, [v2.startOnCoach, sheetOpen, navigation, state.key]);

  // Locked open under Coach v2: no handle, drag, back or escape closes it.
  // Otherwise by a drag, on the chat itself only.
  const atChatRoot = sheetAtRoot && !v2.sheetLocked;

  // Coach v2 Android back: on the chat it leaves the app (there is no tab
  // under it to close to); on another area's first screen it returns to the
  // Coach. Deeper screens are left to their own stack.
  const focusedAtRoot = (focusedRoute.state?.index ?? 0) === 0;
  const backToCoach = useCallback(() => {
    navigation.dispatch({
      ...TabActions.jumpTo(SHEET_ROUTE),
      target: stateKeyRef.current,
    });
  }, [navigation]);
  useEffect(() => {
    if (!v2.sheetLocked || !focusedAtRoot) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      // A root-stack modal (Scan, a detail sheet) over the tabs owns back.
      if (!navigation.isFocused()) return false;
      // An open sheet closes first, on any area. Its listener is often older.
      if (isSheetTakingBack()) return false;
      // An open cooking step docks. Its listener was added first, so asked
      // last, when cooking started on a recipe's page over the chat.
      if (sheetOpen && isCookStepOpen()) return false;
      if (sheetOpen) BackHandler.exitApp();
      else backToCoach();
      return true;
    });
    return () => sub.remove();
  }, [v2.sheetLocked, focusedAtRoot, sheetOpen, backToCoach, navigation]);

  const barHeight = v2.tabBarHidden
    ? insets.bottom + COACH_BUTTON_ROOM
    : tabBarHeight(insets.bottom);
  const tabBarStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: progress.get() * (barHeight + 24) }],
  }));

  return render(
    <View style={styles.root}>
      <View style={styles.scenes}>
        {state.routes.map((route) => {
          if (!loaded.includes(route.key)) return null;
          const role = roleOf(route.name);
          const scene = (
            // Screens pad their bottom by this. The sheet has no tab bar, but
            // the home indicator (or Android's nav bar) still sits there.
            <BottomTabBarHeightContext.Provider
              value={route.name === SHEET_ROUTE ? insets.bottom : barHeight}
            >
              {descriptors[route.key].render()}
            </BottomTabBarHeightContext.Provider>
          );
          return (
            <Scene
              key={route.key}
              role={role}
              fadingIn={role === "focused" && track.fadingOut !== null}
              fade={fade}
              testID={`tab-scene-${route.name}`}
            >
              {route.name === SHEET_ROUTE ? (
                <CoachSheetFrame
                  open={sheetOpen}
                  progress={progress}
                  height={height}
                  atChatRoot={atChatRoot}
                  reducedMotion={reducedMotion}
                  onClosed={onClosed}
                >
                  {scene}
                </CoachSheetFrame>
              ) : (
                scene
              )}
            </Scene>
          );
        })}
      </View>
      {/* The tab bar slides away while the Coach is open, and leaves the
          accessibility tree with it. Under Coach v2 there is none. */}
      {v2.tabBarHidden && !sheetOpen ? (
        <CoachButton bottom={insets.bottom} onPress={backToCoach} />
      ) : null}
      {v2.tabBarHidden ? null : (
        <Animated.View
          // A real height, not 0: the bar inside is absolutely positioned, and
          // iOS leaves out of the accessibility tree what lies outside its
          // parent's bounds.
          style={[styles.tabBarSlot, { height: barHeight }, tabBarStyle]}
          pointerEvents={sheetOpen ? "none" : "box-none"}
          accessibilityElementsHidden={sheetOpen}
          importantForAccessibility={sheetOpen ? "no-hide-descendants" : "auto"}
          testID="sheet-tab-bar-slot"
        >
          <BottomTabBar
            state={state}
            navigation={navigation}
            descriptors={descriptors}
            insets={insets}
          />
        </Animated.View>
      )}
    </View>,
  );
}

/** Coach v2: the way back to the chat from the other areas. */
function CoachButton({
  bottom,
  onPress,
}: {
  bottom: number;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={[styles.coachButtonSlot, { bottom: bottom + Spacing.sm }]}
      pointerEvents="box-none"
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Back to your Coach"
        style={({ pressed }) => [
          styles.coachButton,
          Shadows.medium,
          { backgroundColor: theme.accentSolid, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Feather
          name="message-circle"
          size={18}
          color={theme.onAccent}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        />
        <ThemedText
          type="body"
          style={[styles.coachButtonText, { color: theme.onAccent }]}
        >
          Coach
        </ThemedText>
      </Pressable>
    </View>
  );
}

const Z_INDEX: Record<SceneRole, number> = {
  focused: 2,
  fading: 1,
  under: 0,
  hidden: 0,
};

/** One tab's scene. Only the focused one takes touches or screen-reader focus. */
function Scene({
  role,
  fadingIn,
  fade,
  testID,
  children,
}: {
  role: SceneRole;
  fadingIn: boolean;
  fade: SharedValue<number>;
  testID: string;
  children: React.ReactNode;
}) {
  const focused = role === "focused";
  const fadeStyle = useAnimatedStyle(() => {
    if (role === "fading") return { opacity: 1 - fade.get() };
    if (fadingIn) return { opacity: fade.get() };
    return { opacity: 1 };
  });
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { display: role === "hidden" ? "none" : "flex", zIndex: Z_INDEX[role] },
        fadeStyle,
      ]}
      pointerEvents={focused ? "box-none" : "none"}
      accessibilityElementsHidden={!focused}
      importantForAccessibility={focused ? "auto" : "no-hide-descendants"}
      testID={testID}
    >
      {children}
    </Animated.View>
  );
}

// Same props and options as the stock navigator, so the same type — except
// that this view ignores the `tabBar` prop and the `lazy` (tabs always load on
// first show), `popToTopOnBlur`, `freezeOnBlur` and `sceneStyle` options, none
// of which MainTabNavigator uses. Add them here before relying on them.
// createNavigatorFactory is typed as returning `any`, so an annotation, not a
// cast, gives it the stock signature.
export const createSheetTabNavigator: typeof createBottomTabNavigator =
  createNavigatorFactory(SheetTabNavigator);

const styles = StyleSheet.create({
  root: { flex: 1 },
  scenes: { flex: 1, overflow: "hidden" },
  tabBarSlot: { position: "absolute", left: 0, right: 0, bottom: 0 },
  coachButtonSlot: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 3,
  },
  coachButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    minHeight: 48,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.chip,
  },
  coachButtonText: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
