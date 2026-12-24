import React, { useEffect, useRef } from "react";
import { StyleSheet, Platform } from "react-native";
import { announceTogether } from "@/lib/announce-together";
import Animated, {
  useSharedValue,
  withTiming,
  useAnimatedStyle,
} from "react-native-reanimated";
import { FontFamily } from "@/constants/theme";

interface Props {
  message: string;
  /** False when the screen speaks this step itself. */
  announce?: boolean;
}

export function CoachHint({ message, announce = true }: Props) {
  const opacity = useSharedValue(message ? 1 : 0);
  const displayedMessage = useRef(message);
  const isFirstRenderRef = useRef(true);
  const [rendered, setRendered] = React.useState(message);

  useEffect(() => {
    if (message === displayedMessage.current) return;

    opacity.value = withTiming(0, { duration: 180 });

    const swapTimer = setTimeout(() => {
      displayedMessage.current = message;
      setRendered(message);
      opacity.value = withTiming(message ? 1 : 0, { duration: 220 });
    }, 100);

    return () => clearTimeout(swapTimer);
  }, [message, opacity]);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (message && announce && Platform.OS === "ios") {
      // Batched with the step tabs / cards changing in the same commit
      // (VoiceOver cuts off a second announcement made in the same tick).
      // The hint is content, so it leads; tab state follows.
      announceTogether(message, { first: true });
    }
  }, [message, announce]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  if (!rendered) return null;

  return (
    <Animated.Text
      style={[styles.hint, animatedStyle]}
      accessibilityLiveRegion={announce ? "polite" : "none"}
    >
      {rendered}
    </Animated.Text>
  );
}

const styles = StyleSheet.create({
  hint: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 15,
    fontFamily: FontFamily.medium,
    textAlign: "center",
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
