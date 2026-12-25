/**
 * Dev-only realtime voice test (Coach roadmap V3, step 1). A throwaway proof
 * that the phone can hold a spoken conversation with OpenAI Realtime over
 * WebRTC and be interrupted on the speaker without the model hearing itself.
 * No Coach features. Reached from Settings in a development build only; the
 * server route answers 404 unless REALTIME_VOICE_TEST_ENABLED is "true".
 *
 * The native modules are required when a test starts, never at import: an
 * installed binary built before they were added has no such modules, and an
 * import-time require would crash it.
 */
import React, {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { switchColors } from "@/components/switch-utils";
import { useTheme } from "@/hooks/useTheme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { apiRequest } from "@/lib/query-client";
import { announceTogether } from "@/lib/announce-together";
import { hasNativeVoiceModules } from "@/lib/native-voice";
import { BorderRadius, Spacing } from "@/constants/theme";
import {
  INITIAL_REALTIME_TEST_STATE,
  buildStoryRequestEvents,
  getConnectionAnnouncement,
  getConnectionStatusLine,
  reduceRealtimeEvent,
  type RealtimeTestState,
  type RealtimeTestStatus,
} from "./realtime-voice-test-utils";

type WebRTC = typeof import("react-native-webrtc");
type InCall = typeof import("react-native-incall-manager").default;
type PeerConnection = InstanceType<WebRTC["RTCPeerConnection"]>;
type MediaStream = InstanceType<WebRTC["MediaStream"]>;
type DataChannel = ReturnType<PeerConnection["createDataChannel"]>;

const CALLS_URL = "https://api.openai.com/v1/realtime/calls";

type Status = RealtimeTestStatus;

type Action = { kind: "event"; event: unknown } | { kind: "reset" };

function reducer(state: RealtimeTestState, action: Action): RealtimeTestState {
  if (action.kind === "reset") return INITIAL_REALTIME_TEST_STATE;
  return reduceRealtimeEvent(state, action.event);
}

function loadNativeModules(): { webrtc: WebRTC; inCall: InCall } | null {
  // A try/catch does not stop Metro reporting a failed module load as
  // fatal in a release build, so check for the native halves first.
  if (!hasNativeVoiceModules()) return null;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const webrtc: WebRTC = require("react-native-webrtc");
    const inCall: InCall = require("react-native-incall-manager").default;
    /* eslint-enable @typescript-eslint/no-require-imports */
    return { webrtc, inCall };
  } catch {
    return null;
  }
}

async function hasMicPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true; // iOS asks on first use.
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export default function RealtimeVoiceTestScreen() {
  const { theme } = useTheme();
  const headerInset = useHeaderContentInset(Spacing.lg);
  const bottomBudget = useBottomBudget();

  const [status, setStatus] = useState<Status>("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const [speaker, setSpeaker] = useState(true);
  // Read when a session starts: a flip made while connecting must win, and the
  // state value start() closed over would be stale by then.
  const speakerRef = useRef(true);
  const [state, dispatch] = useReducer(reducer, INITIAL_REALTIME_TEST_STATE);

  const pcRef = useRef<PeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<DataChannel | null>(null);
  const inCallRef = useRef<InCall | null>(null);
  // Bumped by every Start and every Stop: a start() whose number is no longer
  // current was cancelled while it awaited, and must not bring a session back.
  const runRef = useRef(0);
  const mountedRef = useRef(true);

  const teardown = useCallback(() => {
    channelRef.current?.close();
    channelRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    inCallRef.current?.stop();
    inCallRef.current = null;
  }, []);

  const stop = useCallback(() => {
    runRef.current += 1;
    teardown();
    if (mountedRef.current) {
      setStatus((current) => (current === "error" ? current : "idle"));
    }
  }, [teardown]);

  // Leaving the screen ends the session (and its billing), including one
  // still connecting: the bumped run number makes that start() give up.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stop();
    };
  }, [stop]);

  const start = useCallback(async () => {
    const run = ++runRef.current;
    const cancelled = () => run !== runRef.current;
    // Set at once, so the Start button is gone before the first await.
    setStatus("connecting");
    setProblem(null);
    dispatch({ kind: "reset" });
    const fail = (message: string) => {
      teardown();
      setStatus("error");
      setProblem(message);
    };

    const modules = loadNativeModules();
    if (!modules) {
      fail(
        "This build has no WebRTC module. Rebuild the development client (npx expo run:ios or run:android).",
      );
      return;
    }
    const permitted = await hasMicPermission();
    if (cancelled()) return;
    if (!permitted) {
      fail("Microphone permission was not given.");
      return;
    }
    const { webrtc, inCall } = modules;
    // Which step failed, shown as fixed copy (no provider text in the UI).
    let step =
      "Could not get a session from the server. Is REALTIME_VOICE_TEST_ENABLED on?";
    try {
      const res = await apiRequest("POST", "/api/realtime-voice-test/session");
      const { clientSecret } = (await res.json()) as { clientSecret: string };
      if (cancelled()) return;

      // A call-style audio session: iOS voice processing (echo cancelling)
      // only runs in this mode. Then route to the loudspeaker, the hard case.
      // The ref is set first so a throw below still stops it.
      inCallRef.current = inCall;
      inCall.start({ media: "audio" });
      inCall.setForceSpeakerphoneOn(speakerRef.current);

      step = "Could not open the microphone.";
      const pc = new webrtc.RTCPeerConnection();
      pcRef.current = pc;
      const stream = await webrtc.mediaDevices.getUserMedia({ audio: true });
      if (cancelled()) {
        // stop() ran before this stream existed: release it here.
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      // The voice's audio track plays by itself once it arrives.

      const channel = pc.createDataChannel("oai-events");
      channelRef.current = channel;
      channel.addEventListener("message", (message) => {
        try {
          dispatch({ kind: "event", event: JSON.parse(String(message.data)) });
        } catch {
          // Not JSON: ignore.
        }
      });
      // A dropped connection ends the test instead of showing "Live".
      pc.addEventListener("connectionstatechange", () => {
        if (cancelled()) return;
        if (pc.connectionState === "failed") {
          fail("The connection dropped.");
        } else if (pc.connectionState === "closed") {
          stop();
        }
      });

      step = "OpenAI did not accept the connection.";
      const offer = await pc.createOffer({});
      await pc.setLocalDescription(offer);
      const answer = await fetch(CALLS_URL, {
        method: "POST",
        body: offer.sdp,
        headers: {
          Authorization: `Bearer ${clientSecret}`,
          "Content-Type": "application/sdp",
        },
      });
      if (cancelled()) return;
      if (!answer.ok) {
        fail(`OpenAI did not accept the connection (status ${answer.status}).`);
        return;
      }
      const sdp = await answer.text();
      if (cancelled()) return;
      await pc.setRemoteDescription({ type: "answer", sdp });
      if (cancelled()) return;
      setStatus("live");
    } catch {
      // A cancelled run's error is not news, and a newer run owns the refs.
      if (cancelled()) return;
      fail(step);
    }
  }, [stop, teardown]);

  const toggleSpeaker = useCallback((value: boolean) => {
    speakerRef.current = value;
    setSpeaker(value);
    inCallRef.current?.setForceSpeakerphoneOn(value);
  }, []);

  const askForStory = useCallback(() => {
    const channel = channelRef.current;
    if (!channel || channel.readyState !== "open") return;
    buildStoryRequestEvents().forEach((event) =>
      channel.send(JSON.stringify(event)),
    );
  }, []);

  const live = status === "live";

  // Each connection change is announced in code on both platforms (VoiceOver
  // has no live regions), the status and any problem together. Silent on
  // mount: "Not started." is already on screen.
  const announcement = getConnectionAnnouncement(status, problem);
  const lastAnnouncementRef = useRef(announcement);
  useEffect(() => {
    if (announcement === lastAnnouncementRef.current) return;
    lastAnnouncementRef.current = announcement;
    announceTogether(announcement);
  }, [announcement]);

  return (
    <ScrollView
      style={{ backgroundColor: theme.backgroundRoot }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: headerInset, paddingBottom: bottomBudget + Spacing.lg },
      ]}
    >
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        Development builds only. Start, ask for a story, then talk over it with
        the phone on the speaker. A &quot;You&quot; line you never said means
        the model heard itself.
      </ThemedText>

      <View style={styles.row}>
        <ThemedText type="body">Loudspeaker</ThemedText>
        <Switch
          value={speaker}
          onValueChange={toggleSpeaker}
          accessibilityLabel="Loudspeaker"
          {...switchColors(theme, speaker)}
        />
      </View>

      {live || status === "connecting" ? (
        <Button variant="secondary" onPress={stop}>
          Stop
        </Button>
      ) : (
        <Button onPress={() => void start()}>Start</Button>
      )}
      <Button
        variant="outline"
        onPress={askForStory}
        disabled={!live}
        accessibilityHint="Asks the voice for a long story to talk over"
      >
        Tell a long story
      </Button>

      {/* Only the connection status is announced (the effect above); the
          speaking state changes too often during a barge-in test. */}
      <ThemedText type="body">{getConnectionStatusLine(status)}</ThemedText>
      {live ? (
        <ThemedText type="body">
          {`${state.voiceSpeaking ? "Voice speaking." : "Listening."} Interruptions: ${state.interruptions}`}
        </ThemedText>
      ) : null}
      {problem ? (
        <ThemedText type="small" style={{ color: theme.error }}>
          {problem}
        </ThemedText>
      ) : null}

      <View
        style={[styles.log, { backgroundColor: theme.backgroundSecondary }]}
      >
        {state.log.length === 0 ? (
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            The conversation shows here.
          </ThemedText>
        ) : (
          state.log.map((line) => (
            <ThemedText
              key={line.id}
              type="small"
              style={
                line.who === "note" ? { color: theme.textSecondary } : undefined
              }
            >
              {line.who === "you"
                ? `You: ${line.text}`
                : line.who === "voice"
                  ? `Voice: ${line.text}`
                  : `· ${line.text}`}
            </ThemedText>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  log: {
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
});
