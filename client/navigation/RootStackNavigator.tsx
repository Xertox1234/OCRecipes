import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { NavigatorScreenParams } from "@react-navigation/native";
import { ActivityIndicator, Pressable, View, StyleSheet } from "react-native";
import { Feather } from "@expo/vector-icons";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import type { AllergenId } from "@shared/constants/allergens";

import MainTabNavigator from "@/navigation/MainTabNavigator";
import type { MainTabParamList } from "@/navigation/MainTabNavigator";
import { safeGoBack } from "@/navigation/safeGoBack";
import LoginScreen from "@/screens/LoginScreen";
import VerifyEmailScreen from "@/screens/VerifyEmailScreen";
import ForgotPasswordScreen from "@/screens/ForgotPasswordScreen";
import ChooseUsernameScreen from "@/screens/ChooseUsernameScreen";
import ConnectAccountScreen from "@/screens/ConnectAccountScreen";
import ResetPasswordScreen from "@/screens/ResetPasswordScreen";
import TwoStepCodeScreen from "@/screens/TwoStepCodeScreen";
import ScanScreen from "@/screens/ScanScreen";
import NutritionDetailScreen from "@/screens/NutritionDetailScreen";
import PhotoIntentScreen from "@/screens/PhotoIntentScreen";
import PhotoAnalysisScreen from "@/screens/PhotoAnalysisScreen";
import GoalSetupScreen from "@/screens/GoalSetupScreen";
import EditDietaryProfileScreen from "@/screens/EditDietaryProfileScreen";
import FeaturedRecipeDetailScreen from "@/screens/FeaturedRecipeDetailScreen";
import RecipeVariantsScreen from "@/screens/RecipeVariantsScreen";
import QuickLogScreen from "@/screens/QuickLogScreen";
import DailyNutritionDetailScreen from "@/screens/DailyNutritionDetailScreen";
import MenuScanResultScreen from "@/screens/MenuScanResultScreen";
import LabelAnalysisScreen from "@/screens/LabelAnalysisScreen";
import ReceiptCaptureScreen from "@/screens/ReceiptCaptureScreen";
import { receiptTopic } from "@/lib/jobs";
import ReceiptReviewScreen from "@/screens/ReceiptReviewScreen";
import CookSessionCaptureScreen from "@/screens/CookSessionCaptureScreen";
import CookSessionReviewScreen from "@/screens/CookSessionReviewScreen";
import SubstitutionResultScreen from "@/screens/SubstitutionResultScreen";
import ReceiptMealPlanScreen from "@/screens/meal-plan/ReceiptMealPlanScreen";
import OnboardingNavigator from "@/navigation/OnboardingNavigator";
import AiSharingScreen from "@/screens/AiSharingScreen";
import { useAiSharingReask } from "@/navigation/useAiSharingReask";
import { useScreenOptions } from "@/hooks/useScreenOptions";
import { contentWidthScreenLayout } from "@/navigation/ContentWidthLayout";
import { useAuthContext } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import type { PhotoIntent } from "@shared/constants/preparation";
import type { SignInMethod } from "@shared/types/auth";
import type {
  CookingSessionIngredient,
  SubstitutionResult,
} from "@shared/types/cook-session";
import type { FrontLabelExtractionResult } from "@shared/types/front-label";
import FrontLabelConfirmScreen from "@/screens/FrontLabelConfirmScreen";
import BatchScanScreen from "@/screens/BatchScanScreen";
import BatchSummaryScreen from "@/screens/BatchSummaryScreen";
import CoachBarcodeScanScreen from "@/screens/CoachBarcodeScanScreen";
import CookModeScreen from "@/screens/CookModeScreen";
import CoachChatScreen from "@/screens/CoachChatScreen";
import RecipeChatScreen from "@/screens/RecipeChatScreen";
import AllConversationsScreen from "@/screens/AllConversationsScreen";
import NotebookScreen from "@/screens/NotebookScreen";
import NotebookEntryScreen from "@/screens/NotebookEntryScreen";

export type RootStackParamList = {
  /** The AI-sharing question (privacy audit H3). */
  AiSharing: undefined;
  Login:
    | {
        /** Prefill the identifier (e.g. after a password reset). */
        email?: string;
        /** Set by ResetPassword on success → one-time success toast. */
        passwordReset?: boolean;
      }
    | undefined;
  ForgotPassword: { email?: string } | undefined;
  /** First Google/Apple sign-in: pick a username (ticket from POST /api/auth/social). */
  ChooseUsername: { ticket: string; suggestedUsername: string };
  /** Google/Apple email matches an existing account: prove ownership to connect. */
  ConnectAccount: {
    ticket: string;
    methods: SignInMethod[];
    email: string;
  };
  ResetPassword: { email: string };
  /** A correct password on a 2FA account: enter the code (sign-in or Connect prompt). */
  TwoStepCode: {
    challenge: string;
    purpose: "login" | "link";
    /** The code already went to `emailHint` (masked). */
    emailHint?: string;
    codeSent?: boolean;
  };
  VerifyEmail:
    | {
        token?: string;
        email?: string;
        /**
         * Explicit signal that a verification email was actually sent for this
         * entry — drives the "we've sent a link" copy. Never infer a send from
         * the presence of `email` (a future caller could pass an email without
         * sending). The register path sets `true`; the login → EMAIL_NOT_VERIFIED
         * path omits it (no send happened). A successful in-screen resend flips
         * the copy via `setLinkSent(true)`, not via this param.
         */
        sent?: boolean;
      }
    | undefined;
  Onboarding: undefined;
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Scan:
    | {
        mode?: "label" | "front-label" | "smart";
        /**
         * A barcode already read in-app (snap anything); the barcode flow
         * starts from it. In-app only, validated by ScanScreen, dropped from
         * deep links.
         */
        lockedBarcode?: string;
        /**
         * Photo intent picked on PhotoIntent before a photo existed; the
         * captured photo routes there instead of being auto-classified.
         * Untrusted at runtime (CoachChat casts model params) — ScanScreen
         * validates it with isScanIntent. Dropped from deep links.
         */
        intent?: PhotoIntent | "cook";
        verifyBarcode?: string;
        returnAfterLog?: boolean;
      }
    | undefined;
  LabelAnalysis: {
    imageUri: string;
    barcode?: string;
    verificationMode?: boolean;
    verifyBarcode?: string;
    /** Raw OCR text from on-device snapshot OCR for instant local parsing */
    localOCRText?: string;
  };
  /**
   * Two mutually-exclusive entry modes — barcode scan, manual/image entry —
   * encoded as a discriminated union so an illegal combination (e.g.
   * `{ imageUri, barcode }`) is a compile error rather than a convention
   * `useNutritionLookup`'s dispatching effect had to police at runtime. Every
   * arm declares all five keys: the selector the arm does NOT own, and the
   * three barcode-only companions, are all typed `?: never` so
   * `NutritionDetailScreen` can still destructure every field in one
   * `route.params || {}` statement without narrowing first.
   *
   * A third `itemId`/saved-item arm was removed 2026-09-17. No producer has
   * targeted it since 2026-01-29 at the latest: `d8982797` registered
   * `ItemDetailScreen` in the History stack under the name `NutritionDetail`,
   * and `649af17b` renamed that route to `ItemDetail` and repointed the one
   * call site that sent an `itemId`. Whether that call ever resolved to THIS
   * route beforehand is unresolved, and does not bear on the removal:
   * `ItemDetail` has been the saved-item screen for the ~8 months since. See
   * `todos/archive/P2-2026-08-16-nutritiondetail-itemid-branch-has-no-producer.md`.
   */
  NutritionDetail:
    | {
        barcode: string;
        imageUri?: never;
        // STEP2 nutrition-label OCR, for label-vs-DB override. Three-valued:
        // `undefined` = no label step ran, `null` = a label was photographed
        // but unreadable (surfaced to the user), string = recognised text.
        // These three companions ride ONLY with `barcode` — they are not
        // independent mode selectors, so they exist on this arm alone.
        ocrText?: string | null;
        /** STEP2 capture — shown as evidence beside the values it produced. */
        nutritionImageUri?: string;
        /** STEP3 capture — package front, for identity and the log thumbnail. */
        frontImageUri?: string;
      }
    | {
        imageUri: string;
        barcode?: never;
        ocrText?: never;
        nutritionImageUri?: never;
        frontImageUri?: never;
      };
  PhotoIntent:
    | {
        imageUri: string;
      }
    | undefined;
  PhotoAnalysis: {
    imageUri: string;
    intent: PhotoIntent;
  };
  GoalSetup: undefined;
  // addAllergen: an allergen the Coach offered to add — opens its severity choice.
  EditDietaryProfile: { addAllergen?: AllergenId } | undefined;
  FeaturedRecipeDetail: {
    recipeId: number;
    /**
     * "community" (default) fetches /api/recipes/:id; "mealPlan" fetches
     * /api/meal-plan/recipes/:id.
     */
    recipeType?: "community" | "mealPlan";
    /** Deep link query param — alias for recipeType */
    type?: "community" | "mealPlan";
  };
  /** Public community remixes of a recipe (from the recipe's Community section). */
  RecipeVariants: { recipeId: number; title: string };
  /** `initialText`: a coach "Log this" card's food, filled into the input. */
  QuickLog: { initialText?: string } | undefined;
  DailyNutritionDetail: undefined;
  MenuScanResult: {
    imageUri: string;
    localOCRText?: string;
  };
  ReceiptCapture: undefined;
  ReceiptReview: { photoUris: readonly string[]; ocrTexts?: string[] };
  CookSessionCapture: { initialPhotoUri?: string };
  CookSessionReview: {
    sessionId: string;
    ingredients: CookingSessionIngredient[];
  };
  SubstitutionResult: {
    sessionId: string;
    result: SubstitutionResult;
    ingredients: CookingSessionIngredient[];
  };
  ReceiptMealPlan: {
    startDate?: string;
  };
  FrontLabelConfirm: {
    imageUri: string;
    barcode: string;
    sessionId: string | null;
    data: FrontLabelExtractionResult;
  };
  BatchScan: undefined;
  BatchSummary: undefined;
  /** The live scanner opened from the Coach chat; answers through
   * `settleCoachBarcode` (client/lib/coach-barcode-scan.ts). */
  CoachBarcodeScan: undefined;
  /** Cook mode: a recipe's steps one card at a time, read aloud, with timers. */
  CookMode: {
    recipeId: number;
    /** As on FeaturedRecipeDetail: "community" (default) or "mealPlan". */
    recipeType?: "community" | "mealPlan";
  };
  CoachChat: {
    question: string;
    questionText: string;
    screenContext?: string;
  };
  RecipeChat: {
    conversationId?: number;
    initialMessage?: string;
    /** When set, RecipeChatScreen enters remix mode for this recipe. */
    remixSourceRecipeId?: number;
    remixSourceRecipeTitle?: string;
  };
  /** The Side chats: recipe and remix chats. The Coach's own are in its chat. */
  AllConversations: undefined;
  NotebookScreen: undefined;
  NotebookEntry: { entryId?: number };
};

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * Gives a native-modal screen its own BottomSheetModalProvider. A
 * BottomSheetModal portals to the nearest provider; the app-wide one sits
 * above NavigationContainer (App.tsx), so on iOS a sheet opened from a screen
 * presented as "modal"/"fullScreenModal" renders beneath that modal and can't
 * be seen or tapped. Required on every native-modal screen that can open a
 * sheet — scripts/__tests__/native-modal-sheet-provider.test.ts enforces it.
 * A screen's own `layout` replaces the navigator's `screenLayout`, so this
 * applies the tablet width cap itself.
 */
function withSheetProvider({
  route,
  options,
  children,
}: {
  route: { name: string };
  options: { presentation?: string };
  children: React.ReactElement;
}) {
  return (
    <BottomSheetModalProvider>
      {contentWidthScreenLayout({ route, options, children })}
    </BottomSheetModalProvider>
  );
}

export default function RootStackNavigator() {
  const screenOptions = useScreenOptions();
  const { isAuthenticated, isLoading, user } = useAuthContext();
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const needsOnboarding = isAuthenticated && !user?.onboardingCompleted;
  // Privacy audit H3: a new account answers the AI-sharing question as an
  // onboarding step. Any other account that has not said yes is asked when
  // the server refuses its first AI request; the question screen is only
  // registered next to Main, so the listener stays off until then.
  useAiSharingReask(isAuthenticated && !needsOnboarding);

  if (isLoading) {
    return (
      <View style={[styles.loading, { backgroundColor: theme.backgroundRoot }]}>
        <ActivityIndicator size="large" color={theme.control} />
      </View>
    );
  }

  return (
    <Stack.Navigator
      screenOptions={screenOptions}
      // Caps every root screen to the content column on a tablet, except the camera
      // screens and the nested navigators (content-width-utils FULL_BLEED_ROUTES).
      screenLayout={contentWidthScreenLayout}
      // UNSTABLE_ prefix is the React Navigation 7 backport of routeNamesChangeBehavior
      // (stable in v8). Retries the last unhandled deep link once the authenticated
      // screen set mounts — covers the logged-out → login → onboarding → main flow.
      UNSTABLE_routeNamesChangeBehavior="lastUnhandled"
    >
      {!isAuthenticated ? (
        <>
          <Stack.Screen
            name="Login"
            component={LoginScreen}
            options={{ headerShown: false }}
          />
          {/* Also registered signed in (below). Distinct navigationKeys make an
              auth flip drop the route — otherwise the router keeps a same-named
              route and a session ending on it leaves no Login underneath. */}
          <Stack.Screen
            name="VerifyEmail"
            navigationKey="signed-out"
            component={VerifyEmailScreen}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="ForgotPassword"
            component={ForgotPasswordScreen}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="ChooseUsername"
            component={ChooseUsernameScreen}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="ConnectAccount"
            component={ConnectAccountScreen}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="ResetPassword"
            component={ResetPasswordScreen}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="TwoStepCode"
            component={TwoStepCodeScreen}
            options={{ headerShown: false, title: "Two-step verification" }}
          />
        </>
      ) : needsOnboarding ? (
        <Stack.Screen
          name="Onboarding"
          component={OnboardingNavigator}
          options={{ headerShown: false }}
        />
      ) : (
        <>
          <Stack.Screen
            name="Main"
            component={MainTabNavigator}
            options={{ headerShown: false }}
          />
          {/* Opens when someone without AI sharing uses an AI feature
              (useAiSharingReask), and from Settings. */}
          <Stack.Screen
            name="AiSharing"
            component={AiSharingScreen}
            options={{ headerShown: false, presentation: "modal" }}
          />
          {/* A verify link tapped while signed in — change-email mails one to
              the new address. Same screen and linking path as signed out; its
              exits become Done. */}
          <Stack.Screen
            name="VerifyEmail"
            navigationKey="signed-in"
            component={VerifyEmailScreen}
            options={{ headerShown: false, presentation: "modal" }}
          />
          <Stack.Screen
            name="Scan"
            component={ScanScreen}
            // The help and type-the-number sheets (fullScreenModal).
            layout={withSheetProvider}
            options={{
              headerShown: false,
              // fullScreenModal intentional — transparentModal had rendering issues
              presentation: "fullScreenModal",
              // fade_from_bottom gives a scale-up + fade effect, reinforcing
              // spatial continuity from the FAB position
              animation: reducedMotion ? "none" : "fade_from_bottom",
            }}
          />
          <Stack.Screen
            name="NutritionDetail"
            component={NutritionDetailScreen}
            options={({ navigation }) => ({
              headerTitle: "Nutrition Facts",
              presentation: "modal",
              headerLeft: () => (
                <Pressable
                  onPress={() =>
                    safeGoBack(navigation, () =>
                      navigation.reset({
                        index: 0,
                        routes: [{ name: "Main" }],
                      }),
                    )
                  }
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                >
                  <Feather name="x" size={24} color={theme.text} />
                </Pressable>
              ),
            })}
          />
          <Stack.Screen
            name="PhotoIntent"
            component={PhotoIntentScreen}
            options={{
              headerTitle: "What would you like to do?",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="PhotoAnalysis"
            component={PhotoAnalysisScreen}
            // One page per picture: the pill must not put one photo's meal on
            // the page of another.
            getId={({ params }) => params.imageUri}
            layout={withSheetProvider}
            options={{
              headerTitle: "Meal Analysis",
              presentation: "modal",
              // Cross-fade from PhotoIntent reinforces the "processing" transition
              animation: reducedMotion ? "none" : "fade",
            }}
          />
          <Stack.Screen
            name="GoalSetup"
            component={GoalSetupScreen}
            layout={withSheetProvider}
            options={{
              headerTitle: "Set Goals",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="EditDietaryProfile"
            component={EditDietaryProfileScreen}
            layout={withSheetProvider}
            options={{
              headerTitle: "Edit Preferences",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="FeaturedRecipeDetail"
            component={FeaturedRecipeDetailScreen}
            options={{
              headerShown: false,
              presentation: "modal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
              gestureEnabled: true,
              fullScreenGestureEnabled: true,
            }}
          />
          <Stack.Screen
            name="RecipeVariants"
            component={RecipeVariantsScreen}
            options={{
              headerTitle: "Community variants",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="QuickLog"
            component={QuickLogScreen}
            options={{
              headerTitle: "Quick Log",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="DailyNutritionDetail"
            component={DailyNutritionDetailScreen}
            options={{
              headerTitle: "Today's Nutrition",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="MenuScanResult"
            component={MenuScanResultScreen}
            options={{
              headerTitle: "Menu Analysis",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="LabelAnalysis"
            component={LabelAnalysisScreen}
            options={{
              headerTitle: "Label Analysis",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="ReceiptCapture"
            component={ReceiptCaptureScreen}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="ReceiptReview"
            component={ReceiptReviewScreen}
            // One page per receipt, as for a photo.
            getId={({ params }) => receiptTopic(params.photoUris)}
            options={{
              headerTitle: "Review Items",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="CookSessionCapture"
            component={CookSessionCaptureScreen}
            layout={withSheetProvider}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="CookSessionReview"
            component={CookSessionReviewScreen}
            layout={withSheetProvider}
            options={{
              headerTitle: "Review Ingredients",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="SubstitutionResult"
            component={SubstitutionResultScreen}
            options={{
              headerTitle: "Substitution Suggestions",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="ReceiptMealPlan"
            component={ReceiptMealPlanScreen}
            options={{
              headerTitle: "Plan Meals",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="FrontLabelConfirm"
            component={FrontLabelConfirmScreen}
            options={{
              headerTitle: "Product Details",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="CookMode"
            component={CookModeScreen}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="CoachBarcodeScan"
            component={CoachBarcodeScanScreen}
            // The help and type-the-number sheets (fullScreenModal).
            layout={withSheetProvider}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="BatchScan"
            component={BatchScanScreen}
            layout={withSheetProvider}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="BatchSummary"
            component={BatchSummaryScreen}
            options={{
              headerTitle: "Batch Summary",
              presentation: "modal",
            }}
          />
          <Stack.Screen
            name="CoachChat"
            component={CoachChatScreen}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="RecipeChat"
            component={RecipeChatScreen}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />

          <Stack.Screen
            name="AllConversations"
            component={AllConversationsScreen}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="NotebookScreen"
            component={NotebookScreen}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
          <Stack.Screen
            name="NotebookEntry"
            component={NotebookEntryScreen}
            layout={withSheetProvider}
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: reducedMotion ? "none" : "slide_from_bottom",
            }}
          />
        </>
      )}
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});
