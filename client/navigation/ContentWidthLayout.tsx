import React, { useCallback, useState } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";

import { MAX_CONTENT_WIDTH } from "@/constants/theme";
import { ContentWidthContext } from "@/hooks/useContentWidth";
import { isFullBleedRoute } from "./content-width-utils";
import { WithPagePill } from "./PagePill";

/**
 * Centres a screen in a column no wider than MAX_CONTENT_WIDTH. On a phone the column
 * is the full width, so nothing moves. The stack's `contentStyle` background still
 * fills the window, so the sides take the screen colour. A plain View on purpose:
 * no position, zIndex or accessibility props, so it can't change paint order or hide
 * anything from VoiceOver/TalkBack.
 */
function ContentWidthColumn({ children }: { children: React.ReactElement }) {
  const [measured, setMeasured] = useState<number | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    setMeasured((prev) => (prev === width ? prev : width));
  }, []);

  return (
    <View style={styles.column} onLayout={onLayout}>
      <ContentWidthContext.Provider value={measured}>
        {children}
      </ContentWidthContext.Provider>
    </View>
  );
}

/**
 * `screenLayout` for every stack navigator: the column, and the pill at its top.
 * Camera screens and nested navigators have neither.
 */
export function contentWidthScreenLayout({
  route,
  options,
  children,
}: {
  route: { name: string };
  options?: { presentation?: string };
  children: React.ReactElement;
}): React.ReactElement {
  if (isFullBleedRoute(route.name)) return children;
  return (
    <ContentWidthColumn>
      <WithPagePill
        card={Platform.OS === "ios" && options?.presentation === "modal"}
      >
        {children}
      </WithPagePill>
    </ContentWidthColumn>
  );
}

const styles = StyleSheet.create({
  column: {
    flex: 1,
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
  },
});
