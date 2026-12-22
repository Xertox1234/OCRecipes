import React from "react";
import { Alert, Linking, Pressable, StyleSheet } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { DATA_SOURCES_URL } from "@/constants/legal";
import { logger } from "@/lib/logger";

const CREDIT_TEXT =
  "Product data may include information from Open Food Facts, under the Open Database License.";

async function openDataSources() {
  try {
    await Linking.openURL(DATA_SOURCES_URL);
  } catch (error) {
    logger.warn("Failed to open the data sources page", { error });
    Alert.alert(
      "Unable to open link",
      `Please visit this address in your browser: ${DATA_SOURCES_URL}`,
    );
  }
}

/**
 * The credit the Open Database License asks for wherever Open Food Facts data
 * is shown. Worded "may include" because a barcode lookup mixes sources: the
 * nutrition values can come from USDA or CNF while the name, brand and photo
 * are still Open Food Facts'.
 */
export function DataSourceCredit() {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={() => void openDataSources()}
      accessibilityRole="link"
      accessibilityLabel={CREDIT_TEXT}
      accessibilityHint="Opens our data sources in your browser"
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <ThemedText type="caption" style={{ color: theme.link }}>
        {CREDIT_TEXT}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: "center" },
  pressed: { opacity: 0.6 },
});
