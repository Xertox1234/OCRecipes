import React, { useState } from "react";
import { StyleSheet, View } from "react-native";

import { FallbackImage } from "@/components/FallbackImage";
import { useTheme } from "@/hooks/useTheme";
import { resolveImageUrl } from "@/lib/query-client";

const SIZE = 44;
/** How much of each one the next covers. */
const OVER = 20;

/**
 * Round pictures, each over the one before it, for a card's row. Pictures
 * only: the row says what they are of. One that fails to load is left out.
 */
export function PicturePile({ uris }: { uris: readonly string[] }) {
  const { theme } = useTheme();
  const [failed, setFailed] = useState<readonly string[]>([]);
  const shown = uris.filter((uri) => !failed.includes(uri));
  if (shown.length === 0) return null;
  return (
    <View testID="picture-pile" style={styles.pile}>
      {shown.map((uri, i) => (
        <View
          key={uri}
          style={[
            styles.ring,
            // The page's own colour, so it reads as a gap between two.
            { backgroundColor: theme.backgroundRoot },
            i > 0 && styles.over,
          ]}
        >
          <FallbackImage
            source={{ uri: resolveImageUrl(uri) }}
            style={styles.picture}
            onError={() => setFailed((before) => [...before, uri])}
            accessibilityIgnoresInvertColors
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pile: { flexDirection: "row" },
  ring: { padding: 2, borderRadius: SIZE / 2 },
  over: { marginLeft: -OVER },
  picture: { width: SIZE - 4, height: SIZE - 4, borderRadius: SIZE / 2 },
});
