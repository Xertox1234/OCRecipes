import React, { useCallback, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { MAX_CONTENT_WIDTH } from "@/constants/theme";
import { ContentWidthContext } from "@/hooks/useContentWidth";
import { isFullBleedRoute } from "./content-width-utils";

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

/** `screenLayout` for every stack navigator; camera screens and nested navigators stay full width. */
export function contentWidthScreenLayout({
  route,
  children,
}: {
  route: { name: string };
  children: React.ReactElement;
}): React.ReactElement {
  if (isFullBleedRoute(route.name)) return children;
  return <ContentWidthColumn>{children}</ContentWidthColumn>;
}

const styles = StyleSheet.create({
  column: {
    flex: 1,
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
  },
});
