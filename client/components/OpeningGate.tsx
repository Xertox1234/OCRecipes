import { useEffect } from "react";

import { useAuthContext } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";

/** Tells the opening that the first screen is ready, and in which colour. */
export function OpeningGate({
  onReady,
}: {
  onReady: (pageColour: string) => void;
}) {
  const { isLoading } = useAuthContext();
  const { theme } = useTheme();
  useEffect(() => {
    if (!isLoading) onReady(theme.backgroundRoot);
  }, [isLoading, theme.backgroundRoot, onReady]);
  return null;
}
