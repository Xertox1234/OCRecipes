import type { AiSentKind } from "@shared/lib/ai-sends";
import type { ChatMessage, UserProfile } from "@shared/schema";
import { AI_SEND_SOURCES, type AiSendSource } from "./ai-send-log";

type Profile = UserProfile | null | undefined;

const filled = (value: unknown) =>
  Array.isArray(value) ? value.length > 0 : !!value;

/** Which of `buildDietaryContext`'s kinds this profile really has. */
export function profileSentKinds(profile: Profile): AiSentKind[] {
  const kinds: AiSentKind[] = [];
  if (filled(profile?.allergies)) kinds.push("allergies");
  if (filled(profile?.dietType) || filled(profile?.foodDislikes)) {
    kinds.push("diet");
  }
  if (
    filled(profile?.cuisinePreferences) ||
    filled(profile?.cookingSkillLevel) ||
    filled(profile?.cookingTimeAvailable)
  ) {
    kinds.push("cooking_habits");
  }
  return kinds;
}

/** A feature's kinds, without those of the profile that this user left empty. */
export function sentWithProfile(
  source: AiSendSource,
  profile: Profile,
): AiSentKind[] {
  const has = profileSentKinds(profile);
  return AI_SEND_SOURCES[source].sent.filter(
    (kind) =>
      (kind !== "allergies" && kind !== "diet" && kind !== "cooking_habits") ||
      has.includes(kind),
  );
}

/** The message being answered, and the chat before it when there is some. */
export function chatSentKinds(earlierCount: number): AiSentKind[] {
  return earlierCount > 0 ? ["message", "earlier_messages"] : ["message"];
}

/** A photo sent to recipe chat is replayed as what the AI read from it. */
export function photoSentKinds(history: ChatMessage[]): AiSentKind[] {
  return history.some(
    ({ metadata }) =>
      !!metadata &&
      typeof metadata === "object" &&
      "imageAnalysis" in metadata &&
      metadata.imageAnalysis === true,
  )
    ? ["photo_result"]
    : [];
}
