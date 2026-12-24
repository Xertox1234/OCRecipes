import React from "react";
import { StyleSheet, View } from "react-native";

import { FallbackImage } from "@/components/FallbackImage";
import { BorderRadius } from "@/constants/theme";
import { resolveImageUrl } from "@/lib/query-client";

interface PictureProps {
  url: string | null;
  /** "thumb" beside a row's words, "wide" across the space it has. */
  size?: "thumb" | "wide";
  /** Read aloud. Absent: the words beside it already say what it shows. */
  alt?: string;
}

/** A photo with rounded corners; a quiet icon when there is none. */
export function Picture({ url, size = "wide", alt }: PictureProps) {
  const image = (
    <FallbackImage
      source={{ uri: resolveImageUrl(url) }}
      style={size === "thumb" ? styles.thumb : styles.wide}
      fallbackIconSize={size === "thumb" ? 16 : 24}
      accessibilityIgnoresInvertColors
    />
  );
  return alt ? (
    <View accessible accessibilityRole="image" accessibilityLabel={alt}>
      {image}
    </View>
  ) : (
    image
  );
}

const styles = StyleSheet.create({
  thumb: { width: 40, height: 40, borderRadius: BorderRadius.xs },
  wide: { width: "100%", height: 120, borderRadius: BorderRadius.sm },
});
