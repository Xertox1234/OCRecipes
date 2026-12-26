import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { type RouteProp, useRoute } from "@react-navigation/native";

import {
  BY_APP,
  companiesOf,
  companyRole,
  entryWhen,
  lookedUpLines,
  noonOf,
  occasionWords,
  sentLines,
} from "@/components/ai-sends/ai-sends-utils";
import { Button } from "@/components/Button";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useCoachV2 } from "@/hooks/useCoachV2";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useTheme } from "@/hooks/useTheme";
import { getDeviceTimezone } from "@/lib/timezone";
import type { ProfileStackParamList } from "@/navigation/ProfileStackNavigator";
import { openCoachAtMessage } from "@/navigation/openCoachConversation";

interface Line {
  text: string;
  detail?: string | null;
}

function Section({ title, lines }: { title: string; lines: Line[] }) {
  const { theme } = useTheme();
  if (lines.length === 0) return null;
  return (
    <View style={styles.section}>
      <ThemedText
        type="small"
        accessibilityRole="header"
        style={[styles.heading, { color: theme.textSecondary }]}
      >
        {title}
      </ThemedText>
      <View
        style={[styles.card, { backgroundColor: theme.backgroundSecondary }]}
      >
        {lines.map(({ text, detail }, i) => (
          <View
            key={text}
            accessible
            accessibilityLabel={detail ? `${text}. ${detail}` : text}
            style={[
              styles.line,
              i > 0 && [styles.divided, { borderTopColor: theme.border }],
            ]}
          >
            <ThemedText type="small">{text}</ThemedText>
            {detail ? (
              <ThemedText type="caption" style={{ color: theme.textSecondary }}>
                {detail}
              </ThemedText>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/** One entry of what was sent to AI. The list hands it over whole. */
export default function AiSendScreen() {
  const { theme } = useTheme();
  const today = useLocalToday();
  const { entry } =
    useRoute<RouteProp<ProfileStackParamList, "AiSend">>().params;
  const headerInset = useHeaderContentInset(Spacing.lg);
  const bottomBudget = useBottomBudget();
  const { title, byApp } = occasionWords(entry);
  // The recipe chat's messages are not in the Coach's chat.
  const { enabled: coachV2 } = useCoachV2();
  const messageId =
    coachV2 && entry.occasion === "coach" ? entry.messageId : null;

  return (
    <ScrollView
      style={{ backgroundColor: theme.backgroundDefault }}
      contentContainerStyle={{
        paddingTop: headerInset,
        paddingHorizontal: Spacing.lg,
        paddingBottom: bottomBudget + Spacing.xl,
      }}
    >
      <ThemedText type="h3">{title}</ThemedText>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        {entryWhen(entry.createdAt, noonOf(today), getDeviceTimezone())}
      </ThemedText>
      {byApp ? (
        <ThemedText type="small" style={styles.byApp}>
          {BY_APP}
        </ThemedText>
      ) : null}
      <Section
        title="What was sent"
        lines={sentLines(entry.sent).map((text) => ({ text }))}
      />
      <Section
        title="What the Coach looked up"
        lines={lookedUpLines(entry.lookedUp).map((text) => ({ text }))}
      />
      <Section
        title="Who received it"
        lines={companiesOf(entry).map((name) => ({
          text: name,
          detail: companyRole(name),
        }))}
      />
      {messageId !== null ? (
        <Button
          variant="secondary"
          onPress={() => openCoachAtMessage(messageId)}
          style={styles.open}
        >
          Open this in the chat
        </Button>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  byApp: { fontFamily: FontFamily.semiBold },
  section: { marginTop: Spacing.xl, gap: Spacing.sm },
  open: { marginTop: Spacing.xl },
  heading: { fontFamily: FontFamily.semiBold },
  card: { borderRadius: BorderRadius.card, paddingHorizontal: Spacing.md },
  line: { paddingVertical: Spacing.md, gap: 2 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
});
