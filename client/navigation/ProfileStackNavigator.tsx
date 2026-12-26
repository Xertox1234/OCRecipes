import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import ProfileScreen from "@/screens/ProfileScreen";
import SettingsScreen from "@/screens/SettingsScreen";
import SignInMethodsScreen from "@/screens/SignInMethodsScreen";
import TwoStepSetupScreen from "@/screens/TwoStepSetupScreen";
import type { TwoStepSetupMode } from "@/screens/TwoStepSetupScreen-utils";
import ChangePasswordScreen from "@/screens/ChangePasswordScreen";
import type { SocialProvider } from "@shared/types/auth";
import type { AiSendEntry } from "@shared/schemas/ai-sends";
import SavedItemsScreen from "@/screens/SavedItemsScreen";
import HistoryScreen from "@/screens/HistoryScreen";
import ItemDetailScreen from "@/screens/ItemDetailScreen";
import FavouriteRecipesScreen from "@/screens/FavouriteRecipesScreen";
import CoachRemindersScreen from "@/screens/CoachRemindersScreen";
import TasteProfileScreen from "@/screens/TasteProfileScreen";
import GroceryListsScreen from "@/screens/meal-plan/GroceryListsScreen";
import GroceryListScreen from "@/screens/meal-plan/GroceryListScreen";
import PantryScreen from "@/screens/meal-plan/PantryScreen";
import CookbookListScreen from "@/screens/meal-plan/CookbookListScreen";
import CookbookDetailScreen from "@/screens/meal-plan/CookbookDetailScreen";
import CookbookCreateScreen from "@/screens/meal-plan/CookbookCreateScreen";
import RecipeBrowserScreen from "@/screens/meal-plan/RecipeBrowserScreen";
import FamilyProfilesScreen from "@/screens/FamilyProfilesScreen";
import FamilyProfileEditScreen from "@/screens/FamilyProfileEditScreen";
import WeeklyReportScreen from "@/screens/WeeklyReportScreen";
import WeeklyReportsScreen from "@/screens/WeeklyReportsScreen";
import AiSendsScreen from "@/screens/AiSendsScreen";
import AiSendScreen from "@/screens/AiSendScreen";
import RealtimeVoiceTestScreen from "@/screens/RealtimeVoiceTestScreen";
import CardResultsScreen from "@/screens/CardResultsScreen";
import KitGalleryScreen from "@/screens/KitGalleryScreen";
import { HeaderTitle } from "@/components/HeaderTitle";
import {
  LIBRARY_SCREEN_OPTIONS,
  cookbookCreateOptions,
  familyProfileEditOptions,
} from "@/navigation/library-screen-options";
import { useScreenOptions } from "@/hooks/useScreenOptions";
import { contentWidthScreenLayout } from "@/navigation/ContentWidthLayout";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";

// The Profile library tiles open these Plan-stack screens INSIDE the Profile
// stack (like FavouriteRecipes), not as root modals: a root-modal copy can't
// reach their Plan-stack-only detail routes (a bare navigate never descends
// into a sibling tab's stack — the tap is silently dropped) and its confirm
// sheet opens behind the native modal. Every route these screens navigate to
// must be registered here or in an ancestor — enforced by
// scripts/__tests__/navigation-route-reachability.test.ts.
type LibraryRoutes = Pick<
  MealPlanStackParamList,
  | "GroceryLists"
  | "GroceryList"
  | "Pantry"
  | "CookbookList"
  | "CookbookDetail"
  | "CookbookCreate"
  | "RecipeBrowser"
  | "FamilyProfiles"
  | "FamilyProfileEdit"
>;

export type ProfileStackParamList = LibraryRoutes & {
  Profile: undefined;
  Settings: undefined;
  SignInMethods: undefined;
  /** Two-step verification: turn on or turn off. */
  TwoStepSetup: { mode: TwoStepSetupMode };
  ChangePassword: {
    hasPassword: boolean;
    providers: SocialProvider[];
    mfaEnabled: boolean;
  };
  SavedItems: undefined;
  ScanHistory: undefined;
  ItemDetail: { itemId: number };
  FavouriteRecipes: undefined;
  CoachReminders: undefined;
  TasteProfile: undefined;
  /** One Coach weekly report. */
  WeeklyReport: { id: number };
  /** Past weekly reports, trends and report settings. */
  WeeklyReports: undefined;
  /** What was sent to AI companies, and one entry of it. */
  AiSends: undefined;
  AiSend: { entry: AiSendEntry };
  /** Dev-only realtime voice test (Coach roadmap V3, step 1). */
  RealtimeVoiceTest: undefined;
  CardResults: undefined;
  KitGallery: undefined;
};

const Stack = createNativeStackNavigator<ProfileStackParamList>();

export default function ProfileStackNavigator() {
  const screenOptions = useScreenOptions();

  return (
    <Stack.Navigator
      screenOptions={screenOptions}
      screenLayout={contentWidthScreenLayout}
    >
      <Stack.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          headerTitle: () => <HeaderTitle title="Settings" showIcon={false} />,
        }}
      />
      <Stack.Screen
        name="SignInMethods"
        component={SignInMethodsScreen}
        options={{
          // Static title too, so iOS never shows the route name in the back
          // button or history menu (function headerTitle alone leaks it).
          title: "Sign-in methods",
          headerTitle: () => (
            <HeaderTitle title="Sign-in methods" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="TwoStepSetup"
        component={TwoStepSetupScreen}
        options={{
          // Static title (a function headerTitle alone leaks the route name).
          title: "Two-step verification",
          headerTitle: () => (
            <HeaderTitle title="Two-step verification" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="ChangePassword"
        component={ChangePasswordScreen}
        options={({ route }) => {
          const title = route.params.hasPassword
            ? "Change password"
            : "Set a password";
          return {
            title,
            headerTitle: () => <HeaderTitle title={title} showIcon={false} />,
          };
        }}
      />
      <Stack.Screen
        name="SavedItems"
        component={SavedItemsScreen}
        options={{
          headerTitle: () => <HeaderTitle title="Saved Items" />,
        }}
      />
      <Stack.Screen
        name="ScanHistory"
        component={HistoryScreen}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Scan History" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="ItemDetail"
        component={ItemDetailScreen}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Item Details" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="FavouriteRecipes"
        component={FavouriteRecipesScreen}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Favourites" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="CoachReminders"
        component={CoachRemindersScreen}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Coach Reminders" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="TasteProfile"
        component={TasteProfileScreen}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Taste Profile" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="WeeklyReports"
        component={WeeklyReportsScreen}
        options={{
          title: "Weekly Reports",
          headerTitle: () => (
            <HeaderTitle title="Weekly Reports" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="WeeklyReport"
        component={WeeklyReportScreen}
        // One screen per report: opening another report (popup, push link)
        // pushes a fresh screen instead of re-using this one's local state.
        getId={({ params }) => String(params.id)}
        options={{
          title: "Weekly report",
          headerTitle: () => (
            <HeaderTitle title="Weekly report" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="AiSends"
        component={AiSendsScreen}
        options={{
          title: "What was sent to AI",
          headerTitle: () => (
            <HeaderTitle title="What was sent to AI" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="AiSend"
        component={AiSendScreen}
        // The screen's own heading says what it was.
        options={{ title: "", headerTitle: "" }}
      />
      <Stack.Screen
        name="GroceryLists"
        component={GroceryListsScreen}
        options={LIBRARY_SCREEN_OPTIONS.GroceryLists}
      />
      <Stack.Screen
        name="GroceryList"
        component={GroceryListScreen}
        options={LIBRARY_SCREEN_OPTIONS.GroceryList}
      />
      <Stack.Screen
        name="Pantry"
        component={PantryScreen}
        options={LIBRARY_SCREEN_OPTIONS.Pantry}
      />
      <Stack.Screen
        name="CookbookList"
        component={CookbookListScreen}
        options={LIBRARY_SCREEN_OPTIONS.CookbookList}
      />
      <Stack.Screen
        name="CookbookDetail"
        component={CookbookDetailScreen}
        options={LIBRARY_SCREEN_OPTIONS.CookbookDetail}
      />
      <Stack.Screen
        name="CookbookCreate"
        component={CookbookCreateScreen}
        options={cookbookCreateOptions}
      />
      <Stack.Screen
        name="RecipeBrowser"
        component={RecipeBrowserScreen}
        initialParams={{}}
        options={{
          headerTitle: () => (
            <HeaderTitle title="Browse Recipes" showIcon={false} />
          ),
        }}
      />
      <Stack.Screen
        name="FamilyProfiles"
        component={FamilyProfilesScreen}
        options={LIBRARY_SCREEN_OPTIONS.FamilyProfiles}
      />
      <Stack.Screen
        name="FamilyProfileEdit"
        component={FamilyProfileEditScreen}
        options={familyProfileEditOptions}
      />
      {__DEV__ ? (
        <Stack.Screen
          name="RealtimeVoiceTest"
          component={RealtimeVoiceTestScreen}
          options={{
            title: "Realtime voice test",
            headerTitle: () => (
              <HeaderTitle title="Realtime voice test" showIcon={false} />
            ),
          }}
        />
      ) : null}
      {__DEV__ ? (
        <Stack.Screen
          name="CardResults"
          component={CardResultsScreen}
          options={{
            title: "Card results",
            // Over the floating Coach button, which would hide part of a card.
            presentation: "fullScreenModal",
            headerTitle: () => (
              <HeaderTitle title="Card results" showIcon={false} />
            ),
          }}
        />
      ) : null}
      {/* Always registered: Settings decides who sees the row (internal
          builds, or the hidden unlock on a store build). No deep link. */}
      <Stack.Screen
        name="KitGallery"
        component={KitGalleryScreen}
        options={{
          title: "Kit gallery",
          headerTitle: () => (
            <HeaderTitle title="Kit gallery" showIcon={false} />
          ),
        }}
      />
    </Stack.Navigator>
  );
}
