import { describe, expect, it } from "vitest";

import { serializeUser } from "../serialize-user";

const user = {
  id: "u1",
  username: "sam",
  email: "sam@example.com",
  emailVerified: true,
  displayName: null,
  avatarUrl: null,
  dailyCalorieGoal: 2000,
  onboardingCompleted: true,
  subscriptionTier: null,
  measurementUnit: "metric" as const,
};

describe("serializeUser", () => {
  it.each([
    [14, true],
    [17, true],
    [18, false],
    [40, false],
    [null, false],
  ])("age %s: under18 is %s", (age, under18) => {
    expect(serializeUser({ ...user, age }).under18).toBe(under18);
  });

  it("never sends the age itself", () => {
    expect(serializeUser({ ...user, age: 16 })).not.toHaveProperty("age");
  });
});
