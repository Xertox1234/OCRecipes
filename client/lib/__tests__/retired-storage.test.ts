// @vitest-environment jsdom
import AsyncStorage from "@react-native-async-storage/async-storage";

import { removeRetiredKeys } from "../retired-storage";

describe("removeRetiredKeys", () => {
  it("clears the old Coach switch and nothing else", async () => {
    await AsyncStorage.setItem("@ocrecipes/coach_v2_enabled", "true");
    await AsyncStorage.setItem("@ocrecipes/other", "kept");
    await removeRetiredKeys();
    expect(
      await AsyncStorage.getItem("@ocrecipes/coach_v2_enabled"),
    ).toBeNull();
    expect(await AsyncStorage.getItem("@ocrecipes/other")).toBe("kept");
  });

  it("never throws", async () => {
    vi.spyOn(AsyncStorage, "removeItem").mockRejectedValueOnce(new Error("no"));
    await expect(removeRetiredKeys()).resolves.toBeUndefined();
  });
});
