import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, useColorScheme } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { NavigationContainer } from "@react-navigation/native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
// One weight's folder each: the package's index ships every weight it has.
import { useFonts } from "expo-font";
import { FamiljenGrotesk_400Regular } from "@expo-google-fonts/familjen-grotesk/400Regular";
import { FamiljenGrotesk_500Medium } from "@expo-google-fonts/familjen-grotesk/500Medium";
import { FamiljenGrotesk_600SemiBold } from "@expo-google-fonts/familjen-grotesk/600SemiBold";
import { FamiljenGrotesk_700Bold } from "@expo-google-fonts/familjen-grotesk/700Bold";
import { Lexend_600SemiBold } from "@expo-google-fonts/lexend/600SemiBold";

import {
  focusManager,
  onlineManager,
  defaultShouldDehydrateQuery,
} from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { queryClient, asyncStoragePersister } from "@/lib/query-client";
import {
  handleQueryCacheRestored,
  handleQueryCacheRestoreFailed,
  shouldDehydrateResumableMutation,
} from "@/lib/query-client-persistence";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";

import RootStackNavigator from "@/navigation/RootStackNavigator";
import { linking, flushPendingNotificationUrl } from "@/navigation/linking";
import { navigationRef } from "@/navigation/navigationRef";
import { navigationThemeFor } from "@/navigation/navigation-theme";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Opening } from "@/components/Opening";
import { Colors } from "@/constants/theme";
import { AuthProvider, useAuthContext } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { PremiumProvider } from "@/context/PremiumContext";
import { ThemeProvider, useThemePreference } from "@/context/ThemeContext";
import { ToastProvider } from "@/context/ToastContext";
import { BatchScanProvider } from "@/context/BatchScanContext";
import { OfflineBanner } from "@/components/OfflineBanner";
import { QueryErrorToastBridge } from "@/components/QueryErrorToastBridge";
import { SessionExpiryBridge } from "@/components/SessionExpiryBridge";
import { OfflineQueueBridge } from "@/components/OfflineQueueBridge";
import { initOfflineQueue } from "@/lib/offline-queue";
import { drainQueue } from "@/lib/offline-queue-drain";
import { QUERY_KEYS } from "@/lib/query-keys";
import {
  installForegroundNotificationHandler,
  setupNotificationChannel,
} from "@/lib/notifications";
import { initReporter, reportError } from "@/lib/reporter";
import { logger } from "@/lib/logger";

// The still picture stays until the moving opening is on screen in its place.
SplashScreen.preventAutoHideAsync().catch(() => {});
// Android would fade it out over the opening, which has already begun to move.
SplashScreen.setOptions({ duration: 0 });

initReporter();
installForegroundNotificationHandler();

// Persist ONLY the small, offline-critical reads — the centralized QUERY_KEYS
// (food log, daily summary, frequent items, daily budget, dietary profile,
// subscription status; see client/lib/query-keys.ts). Large/ephemeral
// payloads (recipe browse/search, chat histories, carousel — all ad-hoc keys) are
// excluded so the single AsyncStorage cache row can't blow the Android
// CursorWindow ~2MB limit (M5). Pairs with defaultShouldDehydrateQuery to keep
// the library's success-only default.
// Invariant: every QUERY_KEYS value is a tuple, so we match on its first element
// (`k[0]`). A future plain-string key would need its own handling here.
const PERSISTED_QUERY_KEYS = new Set<unknown>(
  Object.values(QUERY_KEYS).map((k) => k[0]),
);

// Bump when a persisted query's data SHAPE changes incompatibly, so a stale
// old-shape cache is discarded on restore instead of served as fresh (M6).
const PERSIST_BUSTER = "1";

// Eager init — must be ready before any mutation surface mounts. After the
// persisted queue loads, drain once if already online (M7): onlineManager only
// notifies its subscriber on connectivity *transitions*, so a cold start while
// online synthesizes no event — a queue from a prior session (offline-log →
// force-quit → reopen-online) would otherwise sit unsynced until the next blip.
// drainQueue's isDraining guard makes the cold-start drain and any near-coincident
// transition drain safe to both fire.
void initOfflineQueue().then(() => {
  if (onlineManager.isOnline()) void drainQueue();
});

// Wire drain to fire on every subsequent reconnect transition.
onlineManager.subscribe((isOnline) => {
  if (isOnline) {
    void drainQueue();
  }
});

// Also drain on app foreground (focusManager is wired to AppState in
// query-client.ts). A drain halted by a transient 5xx/429 leaves its items
// queued (R15); without this trigger they would wait for the next connectivity
// blip or cold start even though the server has long since recovered.
focusManager.subscribe((isFocused) => {
  if (isFocused && onlineManager.isOnline()) void drainQueue();
});

function AppContent() {
  const { isDark } = useThemePreference();

  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <ToastProvider>
          <BottomSheetModalProvider>
            <BatchScanProvider>
              <NavigationContainer
                ref={navigationRef}
                linking={linking}
                theme={navigationThemeFor(isDark)}
                onReady={flushPendingNotificationUrl}
              >
                <RootStackNavigator />
              </NavigationContainer>
            </BatchScanProvider>
          </BottomSheetModalProvider>
          <OfflineBanner />
          <QueryErrorToastBridge />
          <SessionExpiryBridge />
          <OfflineQueueBridge />
        </ToastProvider>
        <StatusBar style={isDark ? "light" : "dark"} />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

/** Tells the opening that the first screen is ready, and in which colour. */
function OpeningGate({ onReady }: { onReady: (pageColour: string) => void }) {
  const { isLoading } = useAuthContext();
  const { theme } = useTheme();
  useEffect(() => {
    if (!isLoading) onReady(theme.backgroundRoot);
  }, [isLoading, theme.backgroundRoot, onReady]);
  return null;
}

const NoFallback = () => null;

export default function App() {
  // Set up the Android notification channel once at app startup (no-op on
  // iOS). Coach reminder taps are routed through the `linking` config's
  // getInitialURL/subscribe (client/navigation/linking.ts) instead of a
  // separate listener here — see that file for why.
  useEffect(() => {
    setupNotificationChannel().catch((err) =>
      logger.error("Failed to set up notification channels:", err),
    );
  }, []);

  const [fontsLoaded, fontError] = useFonts({
    FamiljenGrotesk_400Regular,
    FamiljenGrotesk_500Medium,
    FamiljenGrotesk_600SemiBold,
    FamiljenGrotesk_700Bold,
    Lexend_600SemiBold,
  });

  useEffect(() => {
    if (fontError) logger.error("Font loading failed:", fontError);
  }, [fontError]);

  const systemPage =
    Colors[useColorScheme() === "dark" ? "dark" : "light"].backgroundRoot;
  const [page, setPage] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const endOpening = useCallback(() => {
    SplashScreen.hide();
    setOpened(true);
  }, []);

  // A failed or endless font load must not keep anyone out: continue with the
  // system fonts.
  const showApp = fontsLoaded || fontError !== null || opened;

  const app = (
    <SafeAreaProvider>
      <ErrorBoundary
        onError={(err) => {
          reportError(err, "ErrorBoundary");
          // The error screen is what there is to show.
          setPage(systemPage);
        }}
      >
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{
            persister: asyncStoragePersister,
            maxAge: 24 * 60 * 60 * 1000,
            buster: PERSIST_BUSTER,
            dehydrateOptions: {
              shouldDehydrateQuery: (query) =>
                defaultShouldDehydrateQuery(query) &&
                PERSISTED_QUERY_KEYS.has(query.queryKey[0]),
              // Only paused mutations that can resume after a restart (a
              // default mutationFn is registered for their key) — see N4.
              shouldDehydrateMutation: shouldDehydrateResumableMutation,
            },
          }}
          // Release the durable-sweep restore gate once the persisted cache has
          // settled — on BOTH success and failure. A session teardown awaits this
          // before queryClient.clear() so an in-flight restore can't rehydrate the
          // prior user's data after the clear (cross-user leak on a shared device).
          // onError covers a corrupt/oversized blob so a failed restore can't wedge
          // teardown. (These are provider props, NOT persistOptions fields.)
          // onSuccess also resumes the restored paused mutations (N4).
          onSuccess={handleQueryCacheRestored}
          onError={handleQueryCacheRestoreFailed}
        >
          <AuthProvider>
            <PremiumProvider>
              <ThemeProvider>
                <AppContent />
                <OpeningGate onReady={setPage} />
              </ThemeProvider>
            </PremiumProvider>
          </AuthProvider>
        </PersistQueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );

  return (
    <>
      {showApp && app}
      {!opened && (
        <ErrorBoundary
          FallbackComponent={NoFallback}
          onError={(err) => {
            reportError(err, "Opening");
            endOpening();
          }}
        >
          <Opening
            ready={page !== null}
            pageColour={page ?? systemPage}
            onDone={endOpening}
          />
        </ErrorBoundary>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
