import React, { useCallback, useState, type ReactNode } from "react";
import * as SplashScreen from "expo-splash-screen";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Opening } from "@/components/Opening";
import { reportError } from "@/lib/reporter";

const NoFallback = () => null;

/** The app with the opening over it. The opening can't keep anyone out. */
export function OpeningShell({
  fontsSettled,
  page,
  fallbackColour,
  children,
}: {
  /** The fonts loaded, or failed to: the app then uses the system's. */
  fontsSettled: boolean;
  /** The first screen's colour, or `null` until it is ready. */
  page: string | null;
  fallbackColour: string;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const endOpening = useCallback(() => {
    SplashScreen.hide();
    setOpened(true);
  }, []);

  return (
    <>
      {(fontsSettled || opened) && children}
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
            pageColour={page ?? fallbackColour}
            onDone={endOpening}
          />
        </ErrorBoundary>
      )}
    </>
  );
}
