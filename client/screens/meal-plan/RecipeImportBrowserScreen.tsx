import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import {
  useIsFocused,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { NotificationFeedbackType } from "expo-haptics";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useFromHomeBackRedirect } from "@/hooks/useFromHomeBackRedirect";
import { useParseRecipeFromPage } from "@/hooks/useMealPlanRecipes";
import { ApiError, OfflineError } from "@/lib/api-error";
import { OFFLINE_IMPORT_MESSAGE } from "./recipe-import-utils";
import { ImportWebView } from "@/lib/import-browser/ImportWebView";
import type { ImportWebViewHandle } from "@/lib/import-browser/ImportWebView";
import {
  hasRecipeBlock,
  resolveImportedUrl,
} from "@/lib/import-browser/import-browser-utils";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";
import type { RecipeImportBrowserScreenNavigationProp } from "@/types/navigation";

type RouteProps = RouteProp<MealPlanStackParamList, "RecipeImportBrowser">;

/** How long the manual Import waits for the page to answer an extraction. */
const MANUAL_EXTRACT_TIMEOUT_MS = 3_000;

const NO_RECIPE_MESSAGE =
  "No recipe on this page yet — sign in or open the recipe, then try again.";
const ON_ACCENT = "#FFFFFF"; // hardcoded — white on the accent button
const FAILED_MESSAGE = "Couldn't import this page. Please try again.";
const LOAD_FAILED_MESSAGE =
  "This page didn't load. Check your connection, then tap Reload.";

interface PageBlocks {
  blocks: string[];
  currentUrl: string;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export default function RecipeImportBrowserScreen() {
  const navigation = useNavigation<RecipeImportBrowserScreenNavigationProp>();
  const route = useRoute<RouteProps>();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const parsePageMutation = useParseRecipeFromPage();

  const { url: startUrl, returnToMealPlan, fromHome } = route.params;
  useFromHomeBackRedirect(navigation, fromHome);

  const webRef = useRef<ImportWebViewHandle>(null);
  const [currentUrl, setCurrentUrl] = useState(startUrl);
  // Only the latest extraction counts; a ref so Import reads it without a
  // stale closure, plus state to drive the found bar.
  const latestRef = useRef<PageBlocks | null>(null);
  const [recipeFound, setRecipeFound] = useState(false);
  const [message, setMessage] = useState("");
  const [importing, setImporting] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  // The page failed to load or its renderer died; Reload then remounts the
  // WebView (a dead Android renderer can't reload in place).
  const [loadFailed, setLoadFailed] = useState(false);
  const [webKey, setWebKey] = useState(0);
  const isFocused = useIsFocused();

  // One parse-page in flight; a late result after unmount must not navigate.
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  // Set while a manual Import waits for its own extraction.
  const waiterRef = useRef<((page: PageBlocks | null) => void) | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      waiterRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS === "ios" && recipeFound) {
      AccessibilityInfo.announceForAccessibility("Recipe found. Import ready.");
    }
  }, [recipeFound]);

  useEffect(() => {
    if (Platform.OS === "ios" && message) {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, [message]);

  // Announce the press on the idle -> importing edge (silent on mount and on
  // clear). "Importing recipe" is not rendered inside the live region, so this
  // announce runs on both platforms without doubling on Android.
  const prevImportingRef = useRef(false);
  useEffect(() => {
    if (importing && !prevImportingRef.current) {
      AccessibilityInfo.announceForAccessibility("Importing recipe");
    }
    prevImportingRef.current = importing;
  }, [importing]);

  // Android back steps back inside the site (e.g. mid sign-in); only when the
  // page has no history does the default close happen. The header X closes outright.
  useEffect(() => {
    if (Platform.OS !== "android" || !isFocused) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (!canGoBack) return false;
        webRef.current?.goBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [isFocused, canGoBack]);

  const runImport = useCallback(
    async (page: PageBlocks) => {
      if (inFlightRef.current) return;
      // Never call the server with zero blocks. Otherwise it decides: its
      // finder searches deeper than the found-bar hint (a 422 NO_RECIPE_DATA
      // maps to the same message below).
      if (page.blocks.length === 0) {
        setMessage(NO_RECIPE_MESSAGE);
        return;
      }
      inFlightRef.current = true;
      setImporting(true);
      setMessage("");
      // Settled with .then(ok, fail), not try/finally: a `finally` opts the
      // whole component out of React Compiler.
      const outcome = await parsePageMutation
        .mutateAsync({
          url: resolveImportedUrl(page.currentUrl, startUrl),
          ldJson: page.blocks,
        })
        .then(
          (data) => ({ ok: true as const, data }),
          (error: unknown) => ({ ok: false as const, error }),
        );
      inFlightRef.current = false;
      if (!mountedRef.current) return;
      setImporting(false);
      if (outcome.ok) {
        haptics.notification(NotificationFeedbackType.Success);
        navigation.replace("RecipeCreate", {
          prefill: outcome.data,
          returnToMealPlan,
          fromHome,
        });
        return;
      }
      haptics.notification(NotificationFeedbackType.Error);
      if (outcome.error instanceof OfflineError) {
        setMessage(OFFLINE_IMPORT_MESSAGE);
        return;
      }
      const code =
        outcome.error instanceof ApiError ? outcome.error.code : undefined;
      setMessage(
        code === "NO_RECIPE_DATA" || code === "PARSE_ERROR"
          ? NO_RECIPE_MESSAGE
          : FAILED_MESSAGE,
      );
    },
    [
      parsePageMutation,
      startUrl,
      haptics,
      navigation,
      returnToMealPlan,
      fromHome,
    ],
  );

  const handleBlocks = useCallback((blocks: string[], url: string) => {
    // The extractor answers only from a page that loaded (after a failed one,
    // Back or a link can succeed), so this clears an earlier load failure.
    setLoadFailed(false);
    setMessage((m) => (m === LOAD_FAILED_MESSAGE ? "" : m));
    const page = { blocks, currentUrl: url };
    latestRef.current = page;
    setCurrentUrl(url);
    setRecipeFound(hasRecipeBlock(blocks));
    const waiter = waiterRef.current;
    waiterRef.current = null;
    waiter?.(page);
  }, []);

  const handleLoadFailed = useCallback(() => {
    latestRef.current = null;
    setRecipeFound(false);
    setLoadFailed(true);
    setMessage(LOAD_FAILED_MESSAGE);
  }, []);

  const handleNavigationChange = useCallback((url: string, back: boolean) => {
    setCurrentUrl(url);
    setCanGoBack(back);
    // The found bar and blocks belong to the page they came from.
    if (url !== latestRef.current?.currentUrl) {
      latestRef.current = null;
      setRecipeFound(false);
      // The failed URL's own navigation event can arrive after onError (iOS);
      // keep the failure message until a page actually loads.
      setMessage((m) => (m === LOAD_FAILED_MESSAGE ? m : ""));
    }
  }, []);

  const handleFoundImport = useCallback(() => {
    haptics.selection();
    if (latestRef.current) void runImport(latestRef.current);
  }, [haptics, runImport]);

  const handleManualImport = useCallback(async () => {
    if (inFlightRef.current || waiterRef.current) return;
    haptics.selection();
    if (loadFailed) {
      setMessage(LOAD_FAILED_MESSAGE);
      return;
    }
    setMessage("");
    const page = await new Promise<PageBlocks | null>((resolve) => {
      const timer = setTimeout(() => {
        waiterRef.current = null;
        resolve(null);
      }, MANUAL_EXTRACT_TIMEOUT_MS);
      waiterRef.current = (p) => {
        clearTimeout(timer);
        resolve(p);
      };
      webRef.current?.extract();
    });
    if (!mountedRef.current) return;
    if (!page) {
      setMessage(NO_RECIPE_MESSAGE);
      return;
    }
    await runImport(page);
  }, [haptics, runImport, loadFailed]);

  const handleClose = useCallback(() => {
    haptics.selection();
    navigation.goBack();
  }, [haptics, navigation]);

  const handleReload = useCallback(() => {
    haptics.selection();
    if (loadFailed) {
      setLoadFailed(false);
      setMessage("");
      setWebKey((k) => k + 1);
      return;
    }
    webRef.current?.reload();
  }, [haptics, loadFailed]);

  const domain = hostOf(currentUrl) || hostOf(startUrl);
  const secure = currentUrl.toLowerCase().startsWith("https://");
  const divider = withOpacity(theme.text, 0.1);

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + Spacing.sm, borderBottomColor: divider },
        ]}
      >
        <Pressable
          onPress={handleClose}
          hitSlop={8}
          style={styles.iconButton}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Feather name="x" size={22} color={theme.text} />
        </Pressable>
        <View
          style={styles.domainWrap}
          accessible
          accessibilityLabel={`${domain}, ${secure ? "secure" : "not secure"}`}
        >
          <Feather
            name={secure ? "lock" : "unlock"}
            size={13}
            color={theme.textSecondary}
            importantForAccessibility="no"
            accessibilityElementsHidden
          />
          <ThemedText
            numberOfLines={1}
            style={[styles.domain, { color: theme.text }]}
          >
            {domain}
          </ThemedText>
        </View>
        <Pressable
          onPress={handleReload}
          hitSlop={8}
          style={styles.iconButton}
          accessibilityRole="button"
          accessibilityLabel="Reload page"
        >
          <Feather name="refresh-cw" size={20} color={theme.text} />
        </Pressable>
        <Pressable
          onPress={handleManualImport}
          disabled={importing}
          hitSlop={4}
          style={[styles.manualImport, { borderColor: divider }]}
          accessibilityRole="button"
          accessibilityLabel="Import"
          accessibilityState={{ disabled: importing }}
        >
          <ThemedText style={[styles.manualImportText, { color: theme.link }]}>
            Import
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.webWrap}>
        <ImportWebView
          key={webKey}
          ref={webRef}
          url={startUrl}
          onBlocks={handleBlocks}
          onLoadFailed={handleLoadFailed}
          onNavigationChange={handleNavigationChange}
        />
      </View>

      <View
        style={[styles.footer, { paddingBottom: insets.bottom + Spacing.sm }]}
      >
        {/* Stable live-region node covering only the status text; the Import
            button stays outside so Android doesn't re-read it. */}
        <View accessibilityLiveRegion="polite">
          {message ? (
            <ThemedText
              style={[styles.message, { color: theme.textSecondary }]}
            >
              {message}
            </ThemedText>
          ) : null}
        </View>
        {recipeFound ? (
          <Pressable
            onPress={handleFoundImport}
            disabled={importing}
            style={[styles.foundBar, { backgroundColor: theme.accentSolid }]}
            accessibilityRole="button"
            accessibilityLabel="Import this recipe"
            accessibilityState={{ disabled: importing }}
          >
            {importing ? (
              <ActivityIndicator color={ON_ACCENT} />
            ) : (
              <ThemedText style={styles.foundBarText}>
                ✓ Recipe found · Import
              </ThemedText>
            )}
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.sm,
    paddingBottom: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.xs,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  domainWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
  },
  domain: { fontSize: 15, fontFamily: FontFamily.medium, flexShrink: 1 },
  manualImport: {
    minHeight: 44,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  manualImportText: { fontSize: 14, fontFamily: FontFamily.semiBold },
  webWrap: { flex: 1 },
  footer: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  foundBar: {
    minHeight: 48,
    borderRadius: BorderRadius.card,
    alignItems: "center",
    justifyContent: "center",
  },
  foundBarText: {
    color: "#FFFFFF", // hardcoded — always white text on colored button
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
});
