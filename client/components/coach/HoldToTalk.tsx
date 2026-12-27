/**
 * Coach v2 hold-to-talk (Phase 3, PR 7). Hold the mic and talk: the words
 * show as they are heard and the mic swells (TalkBloom); let go to send. Slide up to
 * lock the mic on (hands-free), slide left to throw the words away. A tap
 * (and a screen reader's double tap) starts it locked, with Cancel beside
 * the words. Reuses today's speech recognizer (useSpeechToText); no realtime
 * voice. Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { Feather } from "@expo/vector-icons";

import { useKitHaptics } from "@/components/kit";
import { useSpeechToText } from "@/hooks/useSpeechToText";
import { useTheme } from "@/hooks/useTheme";
import {
  dragPhase,
  releaseOutcome,
  volumeLevel,
  type HoldPhase,
} from "./hold-to-talk-utils";

export type TalkMode = "off" | "hold" | "locked";

/** How long the mic must be held before it listens (ms). */
const HOLD_DELAY_MS = 180;

export function useHoldToTalk({
  onSend,
  onError,
  disabled,
}: {
  /** False: the words were used here, and nothing was sent. */
  onSend: (text: string) => boolean | void;
  /** A failure worth telling the user (the mic permission was refused). */
  onError?: (message: string) => void;
  disabled: boolean;
}) {
  const speech = useSpeechToText();
  const haptic = useKitHaptics();
  const [mode, setModeState] = useState<TalkMode>("off");
  const [phase, setPhaseState] = useState<HoldPhase>("hold");
  // The gesture's callbacks hop threads, so a flick can lock and let go
  // before React renders: they read these refs, not render values.
  const modeRef = useRef<TalkMode>("off");
  const phaseRef = useRef<HoldPhase>("hold");
  const transcriptRef = useRef("");
  const listeningRef = useRef(false);
  // Set when the user sent: the words go once the recognizer has the last.
  const pendingSend = useRef(false);
  // Bumped by every start, send and cancel: a start still waiting on the
  // permission prompt aborts if the user has moved on.
  const generation = useRef(0);

  const setMode = (next: TalkMode) => {
    modeRef.current = next;
    setModeState(next);
  };
  const setPhase = (next: HoldPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  };

  const {
    isListening,
    isFinal,
    transcript,
    errorKind,
    startListening,
    stopListening,
    cancelListening,
  } = speech;
  useEffect(() => {
    transcriptRef.current = transcript;
    listeningRef.current = isListening && !isFinal;
  }, [transcript, isListening, isFinal]);

  const deliver = () => {
    pendingSend.current = false;
    setMode("off");
    const text = transcriptRef.current.trim();
    // The recognizer can also finish with no words and no error at all.
    if (!text) onError?.("Didn't catch that. Try again.");
    else if (onSend(text) !== false) {
      AccessibilityInfo.announceForAccessibility("Sent");
    }
  };

  useEffect(() => {
    if (!pendingSend.current || (isListening && !isFinal)) return;
    // Nothing was heard: the error below ends the turn and says so.
    if (errorKind === "no-speech" && !transcriptRef.current.trim()) return;
    deliver();
  });

  const cancel = () => {
    generation.current += 1;
    const wasOn = modeRef.current !== "off";
    pendingSend.current = false;
    cancelListening();
    setMode("off");
    if (wasOn) {
      // A slide warned already, as the finger crossed the line.
      if (phaseRef.current !== "cancel") haptic("warning");
      AccessibilityInfo.announceForAccessibility("Cancelled");
    }
  };

  // A refused permission or a failed recognizer ends the turn, said once.
  useEffect(() => {
    if (!errorKind || modeRef.current === "off") return;
    generation.current += 1;
    pendingSend.current = false;
    setMode("off");
    if (errorKind === "not-allowed") {
      onError?.("Allow the microphone in Settings to talk to the Coach.");
    } else if (errorKind === "failed") {
      onError?.("Couldn't hear that. Try again.");
    } else {
      onError?.("Didn't catch that. Try again.");
    }
  }, [errorKind, onError]);

  // Leaving the screen or opening the menu stops the mic.
  useEffect(() => {
    if (disabled && modeRef.current !== "off") cancel();
  });

  const start = (next: TalkMode) => {
    if (disabled || modeRef.current !== "off") return;
    generation.current += 1;
    const mine = generation.current;
    setMode(next);
    setPhase("hold");
    haptic("confirm");
    AccessibilityInfo.announceForAccessibility("Listening");
    void startListening().then(() => {
      if (generation.current !== mine && modeRef.current === "off") {
        cancelListening();
      }
    });
  };

  const send = () => {
    if (modeRef.current === "off" || pendingSend.current) return;
    generation.current += 1;
    haptic("success");
    if (listeningRef.current) {
      pendingSend.current = true;
      stopListening();
      return;
    }
    cancelListening();
    deliver();
  };

  const move = (next: HoldPhase) => {
    if (modeRef.current !== "hold" || next === phaseRef.current) return;
    setPhase(next);
    haptic(next === "cancel" ? "warning" : "detent");
    if (next === "lock") setMode("locked");
  };

  const release = (canceled = false) => {
    if (modeRef.current !== "hold") return;
    const outcome = canceled
      ? "cancel"
      : releaseOutcome(phaseRef.current, transcriptRef.current);
    // Let go before the first words showed, with the mic already on: they
    // may still be on their way, so wait for the recognizer's last result.
    if (outcome === "send" || (outcome === "nothing" && listeningRef.current))
      send();
    else if (outcome !== "keep") cancel();
  };

  return {
    mode,
    phase,
    transcript,
    /** False once the recognizer stopped by itself (a pause, locked). */
    hearing: isListening && !isFinal,
    level: volumeLevel(speech.volume),
    /** The press-and-hold began (the gesture's long press). */
    begin: () => start("hold"),
    /** A tap or a screen reader's double tap: listen hands-free. */
    startLocked: () => start("locked"),
    move,
    release,
    send,
    cancel,
  };
}

export type HoldToTalk = ReturnType<typeof useHoldToTalk>;

/** The mic, filling the message line's round button: hold to talk, or tap to listen hands-free. */
export function HoldToTalkMic({
  talk,
  disabled,
  listen,
}: {
  talk: HoldToTalk;
  disabled: boolean;
  /** At a cooking step a tap listens for its words instead. */
  listen?: { on: boolean; toggle: () => void };
}) {
  const { theme } = useTheme();
  const { begin, move, release, startLocked, send, mode, phase } = talk;
  const lastPhase = useSharedValue<HoldPhase>("hold");
  // The hold just ended: the press that lifts it isn't a tap.
  const held = useRef(false);
  const onBegin = () => {
    held.current = true;
    begin();
  };
  const pan = usePanGesture({
    enabled: !disabled,
    activateAfterLongPress: HOLD_DELAY_MS,
    onActivate: () => {
      lastPhase.set("hold");
      scheduleOnRN(onBegin);
    },
    onUpdate: (e) => {
      const next = dragPhase(e.translationY, e.translationX);
      if (next === lastPhase.get()) return;
      lastPhase.set(next);
      scheduleOnRN(move, next);
    },
    onDeactivate: (e) => {
      scheduleOnRN(release, e.canceled);
    },
  });
  const on = mode !== "off";
  const listening = !on && listen?.on === true;
  // About to be thrown away.
  const leaving = on && phase === "cancel";
  return (
    <GestureDetector gesture={pan}>
      <Pressable
        disabled={disabled && !on}
        onPress={() => {
          if (held.current) {
            held.current = false;
            return;
          }
          if (on) send();
          else if (listen) listen.toggle();
          else startLocked();
        }}
        onPressIn={() => {
          held.current = false;
        }}
        accessibilityRole="button"
        accessibilityLabel={
          on
            ? "Send what you said"
            : listening
              ? "Listening. Tap to stop"
              : listen
                ? "Listen for next and repeat"
                : "Talk to the Coach"
        }
        accessibilityHint={
          on
            ? undefined
            : listen
              ? "Or hold and talk to ask the Coach."
              : "Starts listening. Or hold, talk, and let go to send."
        }
        style={[
          styles.mic,
          {
            backgroundColor: leaving
              ? theme.text
              : listening
                ? theme.successSolid
                : "transparent",
            opacity: disabled && !on ? 0.4 : 1,
          },
        ]}
      >
        <Feather
          name={mode === "locked" ? "arrow-up" : "mic"}
          size={24}
          color={
            leaving
              ? theme.backgroundRoot
              : listening
                ? theme.buttonText
                : theme.onAccent
          }
          accessible={false}
        />
      </Pressable>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  mic: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
