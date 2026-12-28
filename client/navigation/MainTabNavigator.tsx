import React, { useCallback, useState } from "react";
import { createSheetTabNavigator } from "@/navigation/SheetTabNavigator";
import { StyleSheet, View } from "react-native";
import type { NavigatorScreenParams } from "@react-navigation/native";

import HomeStackNavigator from "@/navigation/HomeStackNavigator";
import MealPlanStackNavigator from "@/navigation/MealPlanStackNavigator";
import ChatStackNavigator from "@/navigation/ChatStackNavigator";
import ProfileStackNavigator from "@/navigation/ProfileStackNavigator";
import { ScanFAB } from "@/components/ScanFAB";
import { useAccessibility } from "@/hooks/useAccessibility";
import { getTabContentA11y } from "@/navigation/MainTabNavigator-utils";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";
import type { ChatStackParamList } from "@/navigation/ChatStackNavigator";
import type { ProfileStackParamList } from "@/navigation/ProfileStackNavigator";
import { WeeklyReportPopupHost } from "@/components/weekly-report/WeeklyReportSheet";

export type MainTabParamList = {
  HomeTab: undefined;
  MealPlanTab: NavigatorScreenParams<MealPlanStackParamList> | undefined;
  CoachTab: NavigatorScreenParams<ChatStackParamList> | undefined;
  ProfileTab: NavigatorScreenParams<ProfileStackParamList> | undefined;
};

// The app's areas, with no tab bar: the Coach is the home, the others open from
// its side menu (see SheetTabNavigator.tsx).
const Tab = createSheetTabNavigator<MainTabParamList>();

export default function MainTabNavigator() {
  const { reducedMotion } = useAccessibility();
  const [menuOpen, setMenuOpen] = useState(false);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <View style={styles.container}>
      {/* `Tab.Navigator` has no prop that reaches `importantForAccessibility` (verified
          against @react-navigation/bottom-tabs' createBottomTabNavigator.d.ts / types.d.ts —
          `screenOptions.sceneStyle` exists but is scene-scoped, ViewStyle-typed, and
          doesn't cover the Coach button this pattern also needs hidden), so some View must
          carry it to mirror ScanFAB/SpeedDial's iOS `accessibilityViewIsModal` trap on
          Android (SpeedDial mounts as a SIBLING of this whole Tab.Navigator, not
          inside it). This wrapper is paint-safe: it's non-positioned with no
          zIndex and doesn't reparent ScanFAB (still a same-level sibling
          below), so it can't flip paint order the way merging multiple
          zIndex'd siblings under one new wrapper would. */}
      <View
        testID="tab-content-a11y-wrapper"
        style={styles.tabContent}
        importantForAccessibility={getTabContentA11y(menuOpen)}
      >
        <Tab.Navigator
          initialRouteName="CoachTab"
          screenOptions={{
            // Cross-fade between areas instead of instant swap. Trade-off (owner
            // ruling 2026-10-19): on iOS 26.1+ this fade stops UIKit from drawing
            // the Liquid Glass pill behind native-stack back buttons, so they
            // render as plain "‹ Back" text; "none" restores the pill. See
            // docs/solutions/logic-errors/tab-fade-strips-ios26-glass-from-back-button-2026-10-19.md
            animation: reducedMotion ? "none" : "fade",
          }}
        >
          <Tab.Screen name="HomeTab" component={HomeStackNavigator} />
          <Tab.Screen name="MealPlanTab" component={MealPlanStackNavigator} />
          <Tab.Screen name="CoachTab" component={ChatStackNavigator} />
          <Tab.Screen name="ProfileTab" component={ProfileStackNavigator} />
        </Tab.Navigator>
      </View>
      <ScanFAB menuOpen={menuOpen} onOpen={openMenu} onClose={closeMenu} />
      <WeeklyReportPopupHost />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  tabContent: {
    flex: 1,
  },
});
