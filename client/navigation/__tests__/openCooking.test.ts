// @vitest-environment jsdom
import { Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearChatCook,
  getChatCook,
  isCookStepOpen,
  setCookCard,
  setCookStepOpen,
  takeCookFromPage,
  tapCookTimer,
} from "@/lib/chat-cook-session";
import { openCookingInChat, startCooking } from "../openCooking";

const { navigationRef } = vi.hoisted(() => ({
  navigationRef: { isReady: vi.fn(() => true), navigate: vi.fn() },
}));
vi.mock("@/navigation/navigationRef", () => ({ navigationRef }));

const CHILI = {
  recipeId: 7,
  recipeType: "community" as const,
  title: "Bean chili",
  servings: null,
};
const SOUP = { ...CHILI, recipeId: 8, title: "Soup" };
const EIGHT = { seconds: 480, label: "8 min" };

describe("cooking from outside the chat", () => {
  const ask = vi.spyOn(Alert, "alert");
  beforeEach(async () => {
    vi.clearAllMocks();
    ask.mockImplementation(() => {});
    await AsyncStorage.clear();
    await clearChatCook();
  });
  const press = (text: string) =>
    ask.mock.lastCall?.[2]?.find((b) => b.text === text)?.onPress?.();

  it("starts the recipe and closes what is over the chat", async () => {
    await openCookingInChat("41", CHILI);
    expect(getChatCook()).toMatchObject(CHILI);
    expect(isCookStepOpen()).toBe(true);
    expect(navigationRef.navigate).toHaveBeenCalledExactlyOnceWith(
      "Main",
      { screen: "CoachTab", params: { screen: "CoachPro", pop: true } },
      { pop: true },
    );
    // The page is still over the chat.
    expect(takeCookFromPage()).toBe(true);
    // Saved for this person, also when the chat was never opened before.
    const saved = await AsyncStorage.getItem("@ocrecipes/chat_cook");
    expect(JSON.parse(saved ?? "")).toMatchObject({ owner: "41" });
  });

  it("carries on at the step the phone remembers", async () => {
    await openCookingInChat("41", CHILI);
    setCookCard(3);
    const saved = await AsyncStorage.getItem("@ocrecipes/chat_cook");
    await clearChatCook();
    await AsyncStorage.setItem("@ocrecipes/chat_cook", saved ?? "");
    await openCookingInChat("41", CHILI);
    expect(getChatCook()?.card).toBe(3);
  });

  it("asks before another recipe's timers are lost", async () => {
    await openCookingInChat("41", CHILI);
    navigationRef.navigate.mockClear();
    tapCookTimer("1:0", EIGHT, 1);
    setCookStepOpen(false);
    await openCookingInChat("41", SOUP);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.lastCall?.[0]).toBe("Stop cooking Bean chili?");
    expect(getChatCook()?.recipeId).toBe(7);
    expect(navigationRef.navigate).not.toHaveBeenCalled();
    press("Start this one");
    expect(getChatCook()).toMatchObject({ recipeId: 8, timers: [] });
    expect(navigationRef.navigate).toHaveBeenCalledTimes(1);
  });

  it("does not ask without timers, or for the same recipe", () => {
    startCooking(CHILI);
    startCooking(SOUP);
    tapCookTimer("1:0", EIGHT, 1);
    startCooking(SOUP);
    expect(ask).not.toHaveBeenCalled();
    expect(getChatCook()).toMatchObject({ recipeId: 8 });
    expect(getChatCook()?.timers).toHaveLength(1);
  });
});
