import { Alert } from "react-native";

import { endChatCook, getChatCook } from "@/lib/chat-cook-session";

/** Done, or the bar's cross: a timer still set is only given up on a yes. */
export function stopCooking(name: string): void {
  if (!getChatCook()?.timers.length) return endChatCook();
  Alert.alert(`Stop cooking ${name}?`, "Its timers will be cancelled.", [
    { text: "Keep cooking", style: "cancel" },
    { text: "Stop cooking", style: "destructive", onPress: endChatCook },
  ]);
}
