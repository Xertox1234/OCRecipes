/**
 * Storage layer -- domain-specific modules composed into a single object.
 *
 * Other files continue to import as before:
 *   import { storage } from "../storage";
 *
 * The `escapeLike` and `getDayBounds` helpers are also re-exported for any
 * consumer that needs them.
 */

import * as users from "./users";
import * as subscriptions from "./subscriptions";
import * as passwordReset from "./password-reset";
import * as passwordChange from "./password-change";
import * as identities from "./identities";
import * as mfa from "./mfa";
import * as mfaEmail from "./mfa-email";
import * as accountImages from "./account-images";
import * as dishImagesStorage from "./dish-images";
import * as loggedFood from "./logged-food";
import * as nutrition from "./nutrition";
import * as mealPlans from "./meal-plans";
import * as mealPlanWeek from "./meal-plan-week";
import * as groceryLists from "./grocery-lists";
import * as groceryListRemovals from "./grocery-list-removals";
import * as groceryListAmounts from "./grocery-list-amounts";
import * as pantry from "./pantry";
import * as familyProfiles from "./family-profiles";
import * as chat from "./chat";
import * as coachTimeline from "./coach-timeline";
import * as coachDays from "./coach-days";
import * as chatSearch from "./chat-search";
import * as chatQuota from "./chat-quota";
import * as chatUndelivered from "./chat-undelivered";
import * as cache from "./cache";
import * as community from "./community";
import * as menu from "./menu";
import * as receipt from "./receipt";
import * as cookbooksStorage from "./cookbooks";
import * as coverCandidates from "./cookbook-cover-candidates";
import * as favouriteRecipesStorage from "./favourite-recipes";
import * as verification from "./verification";
import * as apiKeysStorage from "./api-keys";
import * as batch from "./batch";
import * as reformulation from "./reformulation";
import * as sessions from "./sessions";
import * as carousel from "./carousel";
import * as profileHub from "./profile-hub";
import * as coachNotebook from "./coach-notebook";
import * as coachNotebookMemory from "./coach-notebook-memory";
import * as coachWriteCards from "./coach-write-cards";
import * as composedCardSaves from "./composed-card-saves";
import * as loggedFoodCards from "./logged-food-cards";
import * as recipeFromChat from "./recipe-from-chat";
import * as pushTokensStorage from "./push-tokens";
import * as remindersStorage from "./reminders";
import * as aiSendsStorage from "./ai-sends";
import * as dayNotes from "./day-notes";
import * as notificationSendsStorage from "./notification-sends";
import * as weeklyReportsStorage from "./weekly-reports";
import * as schedulerRunsStorage from "./scheduler-runs";
import * as canonicalRecipesStorage from "./canonical-recipes";
import * as tastePicksStorage from "./taste-picks";
import * as recipeTriesStorage from "./recipe-tries";
import * as recipeTakedownStorage from "./recipe-takedown";
import * as exportStorage from "./export";
import * as inspired from "./inspired-suggestions";
import * as aiSharing from "./ai-sharing";

export { escapeLike, getDayBounds, getMonthBounds } from "./helpers";
export type { UpdatableUserFields } from "./users";
// `RESERVED_USERNAMES` is deliberately NOT re-exported here — nothing consumes
// it through the barrel (users.ts uses it internally; the test imports it from
// "../users" directly). These two ARE load-bearing: server/routes/auth.ts
// imports both from "../storage", matching the BatchStorageError precedent below.
export { ReservedUsernameError, isReservedUsername } from "./users";
// The link routes map it to "this sign-in expired" (auth-mfa.ts, auth-social.ts).
export { TokenVersionChangedError } from "./identities";
export type {
  NoncePurpose,
  ProviderName,
  SignInMethods,
  PendingSignInInput,
} from "./identities";
export type { FeaturedRecipe } from "./community";
export type { PersonalRecipeBrief } from "./meal-plans";
export { BatchStorageError } from "./batch";
export { MAX_IMAGE_SIZE_BYTES, warmUpStore } from "./sessions";
export type { CookingSession } from "./sessions";

export const storage = {
  // Users & profiles
  getUser: users.getUser,
  getUserGoals: users.getUserGoals,
  setUserGoals: users.setUserGoals,
  getUserByUsername: users.getUserByUsername,
  getUserByEmail: users.getUserByEmail,
  getUserForAuth: users.getUserForAuth,
  touchLastActive: users.touchLastActive,
  getUserByUsernameForAuth: users.getUserByUsernameForAuth,
  getUserByEmailForAuth: users.getUserByEmailForAuth,
  issuePasswordResetCode: passwordReset.issuePasswordResetCode,
  reservePasswordResetAttempt: passwordReset.reservePasswordResetAttempt,
  completePasswordReset: passwordReset.completePasswordReset,
  issuePasswordChangeCode: passwordChange.issuePasswordChangeCode,
  reservePasswordChangeAttempt: passwordChange.reservePasswordChangeAttempt,
  changePassword: passwordChange.changePassword,
  // Google / Apple identities
  issueNonce: identities.issueNonce,
  consumeNonce: identities.consumeNonce,
  createPendingSignIn: identities.createPendingSignIn,
  sweepExpiredPendingSignIns: identities.sweepExpiredPendingSignIns,
  getPendingSignIn: identities.getPendingSignIn,
  reservePendingLinkAttempt: identities.reservePendingLinkAttempt,
  reserveLinkPasswordGuess: identities.reserveLinkPasswordGuess,
  refundLinkPasswordGuess: identities.refundLinkPasswordGuess,
  completeLinkFromTicket: identities.completeLinkFromTicket,
  completeLinkByTicketHash: identities.completeLinkByTicketHash,
  createUserWithIdentity: identities.createUserWithIdentity,
  findIdentity: identities.findIdentity,
  listIdentities: identities.listIdentities,
  insertIdentity: identities.insertIdentity,
  deleteIdentity: identities.deleteIdentity,
  appleGrantInUse: identities.appleGrantInUse,
  takeAppleTokensOnTicketsTargeting:
    identities.takeAppleTokensOnTicketsTargeting,
  setAppleRefreshToken: identities.setAppleRefreshToken,
  touchIdentity: identities.touchIdentity,
  getSignInMethods: identities.getSignInMethods,
  // Second factor
  issueMfaEmailCode: mfaEmail.issueMfaEmailCode,
  reserveMfaEmailAttempt: mfaEmail.reserveMfaEmailAttempt,
  enableEmailMfa: mfaEmail.enableEmailMfa,
  getMfaState: mfaEmail.getMfaState,
  acceptMfaEmailCode: mfaEmail.acceptMfaEmailCode,
  getLiveMfaChallenge: mfaEmail.getLiveMfaChallenge,
  recordMfaFailure: mfa.recordMfaFailure,
  disableMfa: mfa.disableMfa,
  createMfaChallenge: mfa.createMfaChallenge,
  reserveMfaChallengeAttempt: mfa.reserveMfaChallengeAttempt,
  consumeMfaChallenge: mfa.consumeMfaChallenge,
  trustDevice: mfa.trustDevice,
  isTrustedDevice: mfa.isTrustedDevice,
  forgetTrustedDevices: mfa.forgetTrustedDevices,
  collectUserImageUrls: accountImages.collectUserImageUrls,
  filterUnreferencedImageUrls: accountImages.filterUnreferencedImageUrls,
  getDishImageUrl: dishImagesStorage.getDishImageUrl,
  recordDishImage: dishImagesStorage.recordDishImage,
  createUser: users.createUser,
  updateUser: users.updateUser,
  setUserTimezoneIfUnset: users.setUserTimezoneIfUnset,
  updateUserEmail: users.updateUserEmail,
  stagePendingEmail: users.stagePendingEmail,
  applyEmailVerification: users.applyEmailVerification,
  incrementTokenVersion: users.incrementTokenVersion,
  upgradePasswordHash: users.upgradePasswordHash,
  deleteUser: users.deleteUser,
  getUserIdPage: users.getUserIdPage,
  getUserTimezones: users.getUserTimezones,
  getReminderMutes: users.getReminderMutes,
  getUserProfile: users.getUserProfile,
  createUserProfile: users.createUserProfile,
  updateUserProfile: users.updateUserProfile,
  saveReminderMutes: users.saveReminderMutes,
  setFamilyPlanningEnabled: users.setFamilyPlanningEnabled,
  upsertProfileWithOnboarding: users.upsertProfileWithOnboarding,
  withdrawHealthConsent: users.withdrawHealthConsent,
  getAiSharingStatus: aiSharing.getAiSharingStatus,
  isAiSharingAllowed: aiSharing.isAiSharingAllowed,
  setAiSharing: aiSharing.setAiSharing,
  updateUserGoalsAndProfile: users.updateUserGoalsAndProfile,
  getSubscriptionStatus: users.getSubscriptionStatus,
  getEffectiveTierForUser: users.getEffectiveTierForUser,
  updateSubscription: users.updateSubscription,
  getTransaction: subscriptions.getTransaction,
  createTransaction: subscriptions.createTransaction,
  claimTransactionAndUpgrade: subscriptions.claimTransactionAndUpgrade,
  revokeSubscriptionByTransactionId:
    subscriptions.revokeSubscriptionByTransactionId,
  expireSubscriptionByTransactionId:
    subscriptions.expireSubscriptionByTransactionId,
  reinstateSubscriptionByTransactionId:
    subscriptions.reinstateSubscriptionByTransactionId,
  extendSubscriptionByTransactionId:
    subscriptions.extendSubscriptionByTransactionId,

  // Nutrition (scanned items, daily logs, saved items)
  getScannedItems: nutrition.getScannedItems,
  getScannedItem: nutrition.getScannedItem,
  getScannedItemsByIds: nutrition.getScannedItemsByIds,
  getScannedItemWithFavourite: nutrition.getScannedItemWithFavourite,
  createScannedItem: nutrition.createScannedItem,
  softDeleteScannedItem: nutrition.softDeleteScannedItem,
  toggleFavouriteScannedItem: nutrition.toggleFavouriteScannedItem,
  getFrequentItems: nutrition.getFrequentItems,
  getDailyLogs: nutrition.getDailyLogs,
  getDailyLogItems: nutrition.getDailyLogItems,
  findLoggedFood: loggedFood.findLoggedFood,
  getDailyLogsInRange: nutrition.getDailyLogsInRange,
  getMostEatenFoods: nutrition.getMostEatenFoods,
  createDailyLog: nutrition.createDailyLog,
  createScannedItemWithLog: nutrition.createScannedItemWithLog,
  getScannedItemByIdempotencyKey: nutrition.getScannedItemByIdempotencyKey,
  getDailySummary: nutrition.getDailySummary,
  getDailyScanCount: nutrition.getDailyScanCount,
  getSavedItems: nutrition.getSavedItems,
  getSavedItemCount: nutrition.getSavedItemCount,
  createSavedItem: nutrition.createSavedItem,
  saveRecipeToSavedItems: nutrition.saveRecipeToSavedItems,
  deleteSavedItem: nutrition.deleteSavedItem,

  // Meal plans (recipes and items)
  getMealPlanRecipe: mealPlans.getMealPlanRecipe,
  getMealPlanRecipeWithIngredients: mealPlans.getMealPlanRecipeWithIngredients,
  getMealPlanRecipesByIds: mealPlans.getMealPlanRecipesByIds,
  getUserMealPlanRecipes: mealPlans.getUserMealPlanRecipes,
  getRecipeIdsWithIngredients: mealPlans.getRecipeIdsWithIngredients,
  createMealPlanRecipe: mealPlans.createMealPlanRecipe,
  createMealPlanFromSuggestions: mealPlans.createMealPlanFromSuggestions,
  updateMealPlanRecipe: mealPlans.updateMealPlanRecipe,
  deleteMealPlanRecipe: mealPlans.deleteMealPlanRecipe,
  getUnifiedRecipes: mealPlans.getUnifiedRecipes,
  getMealPlanItems: mealPlans.getMealPlanItems,
  getMealPlanItemSummaries: mealPlans.getMealPlanItemSummaries,
  getMealPlanItemById: mealPlans.getMealPlanItemById,
  addMealPlanItem: mealPlans.addMealPlanItem,
  removeMealPlanItem: mealPlans.removeMealPlanItem,
  reorderMealPlanItems: mealPlans.reorderMealPlanItems,
  updateMealPlanItemAudience: mealPlans.updateMealPlanItemAudience,
  changeMealPlanItemSource: mealPlans.changeMealPlanItemSource,
  moveMealPlanItem: mealPlans.moveMealPlanItem,
  createMealPlanConfirmLog: mealPlans.createMealPlanConfirmLog,
  deleteMealPlanConfirmLog: mealPlans.deleteMealPlanConfirmLog,
  getUneatenPlannedMeals: mealPlans.getUneatenPlannedMeals,
  getPlannedMealsInRange: mealPlanWeek.getPlannedMealsInRange,
  // Grocery lists
  createGroceryList: groceryLists.createGroceryList,
  getGroceryListCount: groceryLists.getGroceryListCount,
  getGroceryLists: groceryLists.getGroceryLists,
  getGroceryListsWithOpenItems: groceryLists.getGroceryListsWithOpenItems,
  getGroceryListWithItems: groceryLists.getGroceryListWithItems,
  verifyGroceryListOwnership: groceryLists.verifyGroceryListOwnership,
  deleteGroceryList: groceryLists.deleteGroceryList,
  createGroceryListWithLimitCheck: groceryLists.createGroceryListWithLimitCheck,
  insertGroceryListItemsUnderCap: groceryLists.insertGroceryListItemsUnderCap,
  updateGroceryListItemChecked: groceryLists.updateGroceryListItemChecked,
  deleteGroceryListItem: groceryLists.deleteGroceryListItem,
  removeGroceryListItemForUser:
    groceryListRemovals.removeGroceryListItemForUser,
  clearGroceryListItemsForUser:
    groceryListRemovals.clearGroceryListItemsForUser,
  restoreGroceryListItemsForUser:
    groceryListRemovals.restoreGroceryListItemsForUser,
  updateGroceryListItemPantryFlag: groceryLists.updateGroceryListItemPantryFlag,
  addGroceryItemWithBump: groceryListAmounts.addGroceryItemWithBump,
  updateGroceryListItemAmountForUser:
    groceryListAmounts.updateGroceryListItemAmountForUser,

  // Family profiles
  getFamilyProfiles: familyProfiles.getFamilyProfiles,
  getFamilyProfile: familyProfiles.getFamilyProfile,
  countFamilyProfiles: familyProfiles.countFamilyProfiles,
  createFamilyProfile: familyProfiles.createFamilyProfile,
  updateFamilyProfile: familyProfiles.updateFamilyProfile,
  deleteFamilyProfile: familyProfiles.deleteFamilyProfile,
  clearFamilyHealthData: familyProfiles.clearFamilyHealthData,

  // Pantry
  getPantryItems: pantry.getPantryItems,
  getPantryItem: pantry.getPantryItem,
  createPantryItemsUnderCap: pantry.createPantryItemsUnderCap,
  addGroceryItemToPantryAtomically: pantry.addGroceryItemToPantryAtomically,
  addTickedGroceryItemsToPantry: pantry.addTickedGroceryItemsToPantry,
  updatePantryItem: pantry.updatePantryItem,
  deletePantryItem: pantry.deletePantryItem,
  getExpiringPantryItems: pantry.getExpiringPantryItems,
  getPantryItemsExpiringBetween: pantry.getPantryItemsExpiringBetween,
  getConfirmedMealPlanItemIds: mealPlans.getConfirmedMealPlanItemIds,
  getPlannedNutritionSummary: mealPlans.getPlannedNutritionSummary,
  getMealPlanIngredientsForDateRange:
    mealPlans.getMealPlanIngredientsForDateRange,
  getFrequentRecipesForMealType: mealPlans.getFrequentRecipesForMealType,
  getPopularPicksByMealType: mealPlans.getPopularPicksByMealType,
  getRecipesWithEmptyMealTypes: mealPlans.getRecipesWithEmptyMealTypes,
  batchUpdateMealTypes: mealPlans.batchUpdateMealTypes,
  getAllMealPlanRecipes: mealPlans.getAllMealPlanRecipes,
  getAllRecipeIngredients: mealPlans.getAllRecipeIngredients,

  // Chat
  getChatConversation: chat.getChatConversation,
  getChatConversations: chat.getChatConversations,
  createChatConversation: chat.createChatConversation,
  createConversationWithAssistantMessage:
    chat.createConversationWithAssistantMessage,
  getChatMessages: chat.getChatMessages,
  getChatMessageById: chat.getChatMessageById,
  createChatMessage: chat.createChatMessage,
  getChatMessageByTurnKey: chat.getChatMessageByTurnKey,
  deleteChatConversation: chat.deleteChatConversation,
  deleteChatMessage: chat.deleteChatMessage,
  reportChatMessage: chat.reportChatMessage,
  setChatMessageFeedback: chat.setChatMessageFeedback,
  clearChatMessageFeedback: chat.clearChatMessageFeedback,
  updateChatConversationTitle: chat.updateChatConversationTitle,
  pinChatConversation: chat.pinChatConversation,
  getChatMessageCount: chat.getChatMessageCount,
  getOrCreateMainCoachConversation:
    coachTimeline.getOrCreateMainCoachConversation,
  deleteCoachChat: coachTimeline.deleteCoachChat,
  getCoachTimeline: coachTimeline.getCoachTimeline,
  getCoachDays: coachDays.getCoachDays,
  searchCoachChat: chatSearch.searchCoachChat,
  findInCoachChat: chatSearch.findInCoachChat,
  createChatMessageWithLimitCheck: chat.createChatMessageWithLimitCheck,
  createFinderUserMessage: chatQuota.createFinderUserMessage,
  claimRecipeGeneration: chatQuota.claimRecipeGeneration,
  refundUndeliveredMessage: chatUndelivered.refundUndeliveredMessage,
  settleRegenerate: chatUndelivered.settleRegenerate,
  claimSpoonacularSearch: chatQuota.claimSpoonacularSearch,
  saveRecipeFromChat: recipeFromChat.saveRecipeFromChat,
  getCoachCachedResponse: chat.getCoachCachedResponse,
  setCoachCachedResponse: chat.setCoachCachedResponse,

  // Cache (suggestions, instructions, meal suggestions, micronutrients)
  getSuggestionCache: cache.getSuggestionCache,
  createSuggestionCache: cache.createSuggestionCache,
  incrementSuggestionCacheHit: cache.incrementSuggestionCacheHit,
  getInstructionCache: cache.getInstructionCache,
  createInstructionCache: cache.createInstructionCache,
  incrementInstructionCacheHit: cache.incrementInstructionCacheHit,
  invalidateSuggestionCacheForUser: cache.invalidateSuggestionCacheForUser,
  getMealSuggestionCache: cache.getMealSuggestionCache,
  createMealSuggestionCache: cache.createMealSuggestionCache,
  createMealSuggestionCacheWithLimitCheck:
    cache.createMealSuggestionCacheWithLimitCheck,
  incrementMealSuggestionCacheHit: cache.incrementMealSuggestionCacheHit,
  getDailyMealSuggestionCount: cache.getDailyMealSuggestionCount,
  getMicronutrientCache: cache.getMicronutrientCache,
  setMicronutrientCache: cache.setMicronutrientCache,
  getNutritionCacheBatch: cache.getNutritionCacheBatch,
  setNutritionCache: cache.setNutritionCache,
  setNutritionCacheIfAbsent: cache.setNutritionCacheIfAbsent,

  // Community recipes
  getDailyRecipeGenerationCount: community.getDailyRecipeGenerationCount,
  logRecipeGeneration: community.logRecipeGeneration,
  logRecipeGenerationWithLimitCheck:
    community.logRecipeGenerationWithLimitCheck,
  claimDailyAiCall: community.claimDailyAiCall,
  countDailyAiCalls: community.countDailyAiCalls,
  releaseDailyAiCall: community.releaseDailyAiCall,
  getCommunityRecipes: community.getCommunityRecipes,
  createCommunityRecipe: community.createCommunityRecipe,
  createRecipeWithLimitCheck: community.createRecipeWithLimitCheck,
  updateRecipePublicStatus: community.updateRecipePublicStatus,
  updateCommunityRecipeImageUrl: community.updateCommunityRecipeImageUrl,
  getCommunityRecipe: community.getCommunityRecipe,
  getCommunityRecipeTitlesByIds: community.getCommunityRecipeTitlesByIds,
  getVisibleCommunityRecipesByIds: community.getVisibleCommunityRecipesByIds,
  getFeaturedRecipes: community.getFeaturedRecipes,
  getAllPublicCommunityRecipes: community.getAllPublicCommunityRecipes,
  getCommunityRecipesWithEmptyMealTypes:
    community.getCommunityRecipesWithEmptyMealTypes,
  batchUpdateCommunityMealTypes: community.batchUpdateCommunityMealTypes,
  deleteCommunityRecipe: community.deleteCommunityRecipe,
  getUserRecipes: community.getUserRecipes,
  getTrendingSearchTerms: community.getTrendingSearchTerms,

  // Menu scans
  getMenuScans: menu.getMenuScans,
  createMenuScan: menu.createMenuScan,
  deleteMenuScan: menu.deleteMenuScan,

  // Receipt scans
  createReceiptScan: receipt.createReceiptScan,
  getMonthlyReceiptScanCount: receipt.getMonthlyReceiptScanCount,

  // Cookbooks
  createCookbook: cookbooksStorage.createCookbook,
  getUserCookbooks: cookbooksStorage.getUserCookbooks,
  getCookbook: cookbooksStorage.getCookbook,
  updateCookbook: cookbooksStorage.updateCookbook,
  deleteCookbook: cookbooksStorage.deleteCookbook,
  addRecipeToCookbook: cookbooksStorage.addRecipeToCookbook,
  removeRecipeFromCookbook: cookbooksStorage.removeRecipeFromCookbook,
  getCookbookRecipes: cookbooksStorage.getCookbookRecipes,
  getResolvedCookbookRecipes: cookbooksStorage.getResolvedCookbookRecipes,
  storeCoverCandidateSet: coverCandidates.storeCoverCandidateSet,
  claimCoverCandidate: coverCandidates.claimCoverCandidate,
  countCoverSetsSince: coverCandidates.countCoverSetsSince,

  // Favourite recipes
  toggleFavouriteRecipe: favouriteRecipesStorage.toggleFavouriteRecipe,
  getUserFavouriteRecipeIds: favouriteRecipesStorage.getUserFavouriteRecipeIds,
  isRecipeFavourited: favouriteRecipesStorage.isRecipeFavourited,
  getFavouriteRecipeCount: favouriteRecipesStorage.getFavouriteRecipeCount,
  getResolvedFavouriteRecipes:
    favouriteRecipesStorage.getResolvedFavouriteRecipes,
  getRecipeSharePayload: community.getRecipeSharePayload,

  // Public API (API keys + barcode nutrition)
  createApiKey: apiKeysStorage.createApiKey,
  getApiKeyByPrefix: apiKeysStorage.getApiKeyByPrefix,
  getApiKey: apiKeysStorage.getApiKey,
  revokeApiKey: apiKeysStorage.revokeApiKey,
  updateApiKeyTier: apiKeysStorage.updateApiKeyTier,
  listApiKeys: apiKeysStorage.listApiKeys,
  incrementApiKeyUsage: apiKeysStorage.incrementUsage,
  getApiKeyUsage: apiKeysStorage.getUsage,
  getApiKeyUsageStats: apiKeysStorage.getUsageStats,
  insertBarcodeNutritionIfAbsent: apiKeysStorage.insertBarcodeNutritionIfAbsent,
  getBarcodeNutrition: apiKeysStorage.getBarcodeNutrition,

  // Batch scan
  batchCreateScannedItemsWithLogs: batch.batchCreateScannedItemsWithLogs,
  batchCreatePantryItems: batch.batchCreatePantryItems,
  batchCreateGroceryItems: batch.batchCreateGroceryItems,

  // Barcode verification
  getVerification: verification.getVerification,
  getVerificationByBarcodes: verification.getVerificationByBarcodes,
  getVerificationHistory: verification.getVerificationHistory,
  hasUserVerified: verification.hasUserVerified,
  getUserVerificationStats: verification.getUserVerificationStats,
  submitVerification: verification.submitVerification,
  hasUserFrontLabelScanned: verification.hasUserFrontLabelScanned,
  confirmFrontLabelData: verification.confirmFrontLabelData,
  getUserCompositeScore: verification.getUserCompositeScore,

  // Reformulation detection
  getReformulationFlag: reformulation.getReformulationFlag,
  getReformulationFlags: reformulation.getReformulationFlags,
  flagReformulation: reformulation.flagReformulation,
  resolveReformulationFlag: reformulation.resolveReformulationFlag,
  getReformulationFlagCount: reformulation.getReformulationFlagCount,

  // Sessions (in-memory photo analysis workflow state)
  canCreateAnalysisSession: sessions.canCreateAnalysisSession,
  createAnalysisSessionIfAllowed: sessions.createAnalysisSessionIfAllowed,
  createAnalysisSession: sessions.createAnalysisSession,
  getAnalysisSession: sessions.getAnalysisSession,
  updateAnalysisSession: sessions.updateAnalysisSession,
  clearAnalysisSession: sessions.clearAnalysisSession,
  canCreateLabelSession: sessions.canCreateLabelSession,
  createLabelSessionIfAllowed: sessions.createLabelSessionIfAllowed,
  createLabelSession: sessions.createLabelSession,
  getLabelSession: sessions.getLabelSession,
  clearLabelSession: sessions.clearLabelSession,
  cookingSessionStore: sessions.cookingSessionStore,
  frontLabelSessionStore: sessions.frontLabelSessionStore,

  // Carousel (recipe discovery)
  getDismissedRecipeIds: carousel.getDismissedRecipeIds,
  getRecentDismissedRecipeIds: carousel.getRecentDismissedRecipeIds,
  dismissRecipe: carousel.dismissRecipe,
  getRecentCommunityRecipes: carousel.getRecentCommunityRecipes,

  // Profile hub (aggregated counts)
  getLibraryCounts: profileHub.getLibraryCounts,

  // Coach Notebook
  getActiveNotebookEntries: coachNotebook.getActiveNotebookEntries,
  areCoachNotesPaused: coachNotebook.areCoachNotesPaused,
  createNotebookEntry: coachNotebook.createNotebookEntry,
  createNotebookEntries: coachNotebook.createNotebookEntries,
  acceptCommitment: coachNotebookMemory.acceptCommitment,
  confirmNotebookEntries: coachNotebookMemory.confirmNotebookEntries,
  rejectNotebookEntries: coachNotebookMemory.rejectNotebookEntries,
  markNotebookEntriesShown: coachNotebookMemory.markNotebookEntriesShown,
  getUnseenNotebookSaves: coachNotebookMemory.getUnseenNotebookSaves,

  // Coach write cards (spec 2026-11-09)
  createWriteCard: coachWriteCards.createWriteCard,
  getWriteCard: coachWriteCards.getWriteCard,
  getLiveWriteCard: coachWriteCards.getLiveWriteCard,
  setWriteCardEdits: coachWriteCards.setWriteCardEdits,
  saveWriteCard: coachWriteCards.saveWriteCard,
  undoWriteCard: coachWriteCards.undoWriteCard,
  createLoggedWriteCard: loggedFoodCards.createLoggedWriteCard,
  withdrawLoggedWriteCard: loggedFoodCards.withdrawLoggedWriteCard,
  getLatestLoggedFoodCard: loggedFoodCards.getLatestLoggedFoodCard,
  getWriteCardsByIds: coachWriteCards.getWriteCardsByIds,
  withdrawWriteCard: coachWriteCards.withdrawWriteCard,
  getOwnReply: composedCardSaves.getOwnReply,
  getComposedSave: composedCardSaves.getComposedSave,
  getComposedSaves: composedCardSaves.getComposedSaves,
  saveFromComposedCard: composedCardSaves.saveFromComposedCard,
  getEntriesToLogAgain: composedCardSaves.getEntriesToLogAgain,
  logEntriesAgain: composedCardSaves.logEntriesAgain,
  getConfirmedNotebookEntries: coachNotebookMemory.getConfirmedNotebookEntries,
  clearNotebook: coachNotebookMemory.clearNotebook,
  updateMoodScore: coachNotebookMemory.updateMoodScore,
  getNotebookEntryById: coachNotebook.getNotebookEntryById,
  getGroceryListItemForUser: groceryLists.getGroceryListItemForUser,
  getNotebookEntriesByIds: coachNotebook.getNotebookEntriesByIds,
  updateNotebookEntryStatus: coachNotebook.updateNotebookEntryStatus,
  getCommitmentsWithDueFollowUp: coachNotebook.getCommitmentsWithDueFollowUp,
  archiveOldEntries: coachNotebook.archiveOldEntries,
  getNotebookEntryCount: coachNotebook.getNotebookEntryCount,
  getNotebookEntryTotal: coachNotebook.getNotebookEntryTotal,
  getNotebookEntries: coachNotebook.getNotebookEntries,
  updateNotebookEntry: coachNotebook.updateNotebookEntry,
  deleteNotebookEntry: coachNotebook.deleteNotebookEntry,
  getDueCommitmentsAllUsers: coachNotebook.getDueCommitmentsAllUsers,

  // Push tokens (server-driven push notifications)
  upsertPushToken: pushTokensStorage.upsertPushToken,
  getPushTokensForUser: pushTokensStorage.getPushTokensForUser,
  getPushTokensForUsers: pushTokensStorage.getPushTokensForUsers,
  deletePushToken: pushTokensStorage.deletePushToken,

  // The log of what was sent to AI companies
  recordAiSend: aiSendsStorage.recordAiSend,
  listAiSends: aiSendsStorage.listAiSends,
  claimNextDayNote: dayNotes.claimNextDayNote,
  finishDayNote: dayNotes.finishDayNote,
  getDayNotesForCoach: dayNotes.getDayNotesForCoach,
  getDayNotes: dayNotes.getDayNotes,
  setDayNotesEnabled: dayNotes.setDayNotesEnabled,
  forgetDayNote: dayNotes.forgetDayNote,
  forgetDayNotes: dayNotes.forgetDayNotes,

  // Notification governance ledger
  recordNotificationSend: notificationSendsStorage.recordNotificationSend,
  claimNotificationSend: notificationSendsStorage.claimNotificationSend,
  getLastNotificationSend: notificationSendsStorage.getLastNotificationSend,

  // Coach weekly report
  getWeeklyReportInputs: weeklyReportsStorage.getWeeklyReportInputs,
  getFeatureUsage: weeklyReportsStorage.getFeatureUsage,
  insertWeeklyReport: weeklyReportsStorage.insertWeeklyReport,
  weeklyReportExists: weeklyReportsStorage.weeklyReportExists,
  listWeeklyReports: weeklyReportsStorage.listWeeklyReports,
  getWeeklyReport: weeklyReportsStorage.getWeeklyReport,
  getRecentWeeklyFacts: weeklyReportsStorage.getRecentWeeklyFacts,
  markWeeklyReportSeen: weeklyReportsStorage.markWeeklyReportSeen,
  markCelebrationShown: weeklyReportsStorage.markCelebrationShown,
  claimWeeklyReportDelivery: weeklyReportsStorage.claimWeeklyReportDelivery,
  releaseWeeklyReportDelivery: weeklyReportsStorage.releaseWeeklyReportDelivery,
  markWeeklyReportPushSent: weeklyReportsStorage.markWeeklyReportPushSent,
  cancelWeeklyReportPush: weeklyReportsStorage.cancelWeeklyReportPush,
  releaseStrandedPushClaims: weeklyReportsStorage.releaseStrandedPushClaims,
  getDuePushes: weeklyReportsStorage.getDuePushes,
  getPendingPopup: weeklyReportsStorage.getPendingPopup,
  getWeeklyReportSettings: weeklyReportsStorage.getWeeklyReportSettings,
  setWeeklyReportSettings: weeklyReportsStorage.setWeeklyReportSettings,

  // Scheduler run claims (multi-instance cron dedup)
  claimSchedulerRun: schedulerRunsStorage.claimSchedulerRun,

  // Pending reminders
  createPendingReminder: remindersStorage.createPendingReminder,
  hasPendingReminderToday: remindersStorage.hasPendingReminderToday,
  acknowledgeReminders: remindersStorage.acknowledgeReminders,
  acknowledgeReminderType: remindersStorage.acknowledgeReminderType,
  hasReminderSince: remindersStorage.hasReminderSince,
  getTodaysPendingReminders: remindersStorage.getTodaysPendingReminders,

  // Canonical recipes
  incrementRecipePopularity: canonicalRecipesStorage.incrementRecipePopularity,
  markCanonical: canonicalRecipesStorage.markCanonical,
  markEnriched: canonicalRecipesStorage.markEnriched,
  getEligibleForPromotion: canonicalRecipesStorage.getEligibleForPromotion,
  getCuratedRecipes: canonicalRecipesStorage.getCuratedRecipes,
  getCuratedRecipeById: canonicalRecipesStorage.getCuratedRecipeById,
  getRecipeById: canonicalRecipesStorage.getRecipeById,
  // Taste Picks
  getTastePicks: tastePicksStorage.getTastePicks,
  setTastePicks: tastePicksStorage.setTastePicks,
  getTastePickCandidates: tastePicksStorage.getTastePickCandidates,
  // Recipe "I tried it" + community stats
  isPublicCommunityRecipe: recipeTriesStorage.isPublicCommunityRecipe,
  setRecipeTried: recipeTriesStorage.setRecipeTried,
  getRecipeCommunityStats: recipeTriesStorage.getRecipeCommunityStats,
  getRecipeVariants: recipeTriesStorage.getRecipeVariants,
  reportRecipe: recipeTriesStorage.reportRecipe,
  // Acting on a reported recipe
  getRecipeForReview: recipeTakedownStorage.getRecipeForReview,
  takeDownRecipe: recipeTakedownStorage.takeDownRecipe,
  putBackRecipe: recipeTakedownStorage.putBackRecipe,
  getUnalertedRecipeReports: recipeTakedownStorage.getUnalertedRecipeReports,
  markRecipeReportsAlerted: recipeTakedownStorage.markRecipeReportsAlerted,

  // Data export (CCPA/PIPEDA portability)
  getUserDataExport: exportStorage.getUserDataExport,

  // Inspired recipes (suggestions)
  createInspiredSuggestions: inspired.createInspiredSuggestions,
  countInspiredSuggestionsSince: inspired.countInspiredSuggestionsSince,
  getInspiredSuggestions: inspired.getInspiredSuggestions,
  getInspiredSuggestion: inspired.getInspiredSuggestion,
  startMakingSuggestion: inspired.startMakingSuggestion,
  abandonMakingSuggestion: inspired.abandonMakingSuggestion,
  claimInspiredSuggestionMade: inspired.claimInspiredSuggestionMade,
  listExpiredUnmadeSuggestions: inspired.listExpiredUnmadeSuggestions,
  deleteInspiredSuggestions: inspired.deleteInspiredSuggestions,
};
