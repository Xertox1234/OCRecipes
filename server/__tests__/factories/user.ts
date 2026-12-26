import type { User, UserProfile } from "@shared/schema";

const userDefaults: User = {
  id: "1",
  username: "testuser",
  email: "testuser@example.com",
  emailVerified: false,
  pendingEmail: null,
  password: "$2b$10$hashedpassword",
  displayName: null,
  avatarUrl: null,
  dailyCalorieGoal: 2000,
  dailyProteinGoal: null,
  dailyCarbsGoal: null,
  dailyFatGoal: null,
  weight: null,
  height: null,
  age: null,
  gender: null,
  goalWeight: null,
  goalsCalculatedAt: null,
  onboardingCompleted: false,
  measurementUnit: "metric",
  tokenVersion: 0,
  mfaEnabledAt: null,
  resetCodeHash: null,
  resetCodeExpiresAt: null,
  resetCodeAttempts: 0,
  resetIssueCount: 0,
  resetIssueWindowStart: null,
  subscriptionTier: "free",
  subscriptionExpiresAt: null,
  timezone: null,
  lastActiveAt: null,
  aiSharingAllowedAt: null,
  aiSharingVersion: null,
  aiSharingHistory: [],
  createdAt: new Date("2024-01-01"),
};

export function createMockUser(overrides: Partial<User> = {}): User {
  return { ...userDefaults, ...overrides };
}

const userProfileDefaults: UserProfile = {
  id: 1,
  userId: "1",
  allergies: [],
  moodScore: 0,
  moodUpdatedAt: null,
  notebookClearedAt: null,
  healthConditions: [],
  dietType: null,
  foodDislikes: [],
  primaryGoal: null,
  activityLevel: null,
  householdSize: 1,
  cuisinePreferences: [],
  cookingSkillLevel: null,
  cookingTimeAvailable: null,
  glp1Mode: false,
  glp1Medication: null,
  glp1StartDate: null,
  healthDataConsentAt: null,
  healthDataConsentVersion: null,
  healthDataConsentWithdrawnAt: null,
  healthDataConsentHistory: [],
  familyPlanningEnabled: false,
  dayNotesEnabled: true,
  reminderMutes: {},
  notificationPrefs: {
    categories: {},
    quietHours: { start: "21:00", end: "08:00" },
    ambientPush: false,
    transactionalEnabled: true,
  },
  createdAt: new Date("2024-01-01"),
  updatedAt: new Date("2024-01-01"),
};

export function createMockUserProfile(
  overrides: Partial<UserProfile> = {},
): UserProfile {
  return { ...userProfileDefaults, ...overrides };
}
