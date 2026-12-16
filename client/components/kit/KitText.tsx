import React from "react";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";

export type KitTextVariant = "title" | "body" | "secondary" | "caption";

interface KitTextProps {
  variant?: KitTextVariant;
  children: React.ReactNode;
  numberOfLines?: number;
}

const TYPE = {
  title: "h4",
  body: "body",
  secondary: "small",
  caption: "caption",
} as const;

/** Text in one of four roles; colours and fonts come from today's theme. */
export function KitText({
  variant = "body",
  children,
  numberOfLines,
}: KitTextProps) {
  const { theme } = useTheme();
  const muted = variant === "secondary" || variant === "caption";
  return (
    <ThemedText
      type={TYPE[variant]}
      numberOfLines={numberOfLines}
      accessibilityRole={variant === "title" ? "header" : undefined}
      style={muted ? { color: theme.textSecondary } : undefined}
    >
      {children}
    </ThemedText>
  );
}
