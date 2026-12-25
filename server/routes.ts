import type { Express } from "express";
import { createServer, type Server } from "node:http";
import { handleUploadError } from "./routes/_upload";
import { register as registerAuth } from "./routes/auth";
import { register as registerAuthSocial } from "./routes/auth-social";
import { register as registerAuthMfa } from "./routes/auth-mfa";
import { register as registerAuthPassword } from "./routes/auth-password";
import { register as registerProfile } from "./routes/profile";
import { register as registerAiSharing } from "./routes/ai-sharing";
import { register as registerAiSends } from "./routes/ai-sends";
import { register as registerNutrition } from "./routes/nutrition";
import { register as registerWeekSummary } from "./routes/week-summary";
import { register as registerDayLog } from "./routes/day-log";
import { register as registerProductImages } from "./routes/product-images";
import { register as registerPhotos } from "./routes/photos";
import { register as registerSuggestions } from "./routes/suggestions";
import { register as registerSavedItems } from "./routes/saved-items";
import { register as registerRecipes } from "./routes/recipes";
import { register as registerRecipeSearch } from "./routes/recipe-search";
import { register as registerInspiredRecipes } from "./routes/inspired-recipes";
import { register as registerRecipeImport } from "./routes/recipe-import";
import { register as registerMealPlan } from "./routes/meal-plan";
import { register as registerMealPlanWeek } from "./routes/meal-plan-week";
import { register as registerRecipeGenerate } from "./routes/recipe-generate";
import { register as registerGrocery } from "./routes/grocery";
import { register as registerGroceryItems } from "./routes/grocery-items";
import { register as registerFamily } from "./routes/family";
import { register as registerPantry } from "./routes/pantry";
import { register as registerSubscription } from "./routes/subscription";
import { register as registerGoals } from "./routes/goals";
import { register as registerMealSuggestions } from "./routes/meal-suggestions";
import { register as registerFood } from "./routes/food";
import { register as registerChat } from "./routes/chat";
import { register as registerCoachTimeline } from "./routes/coach-timeline";
import { register as registerCoachDays } from "./routes/coach-days";
import { register as registerChatSearch } from "./routes/chat-search";
import { register as registerCoachWriteCards } from "./routes/coach-write-cards";
import { register as registerCoachComposed } from "./routes/coach-composed";
import { register as registerChatPhoto } from "./routes/chat-photo";
import { register as registerChatBarcode } from "./routes/chat-barcode";
import { register as registerChatBarcodeFront } from "./routes/chat-barcode-front";
import { register as registerCoachContext } from "./routes/coach-context";
import { register as registerNotebook } from "./routes/notebook";
import { register as registerRecipeChat } from "./routes/recipe-chat";
import { register as registerMenu } from "./routes/menu";
import { register as registerMicronutrients } from "./routes/micronutrients";
import { register as registerReceipt } from "./routes/receipt";
import { register as registerCooking } from "./routes/cooking";
import { register as registerAllergenCheck } from "./routes/allergen-check";
import { register as registerCookbooks } from "./routes/cookbooks";
import { register as registerFavouriteRecipes } from "./routes/favourite-recipes";
import { register as registerRecipeCommunity } from "./routes/recipe-community";
import { register as registerRecipeReview } from "./routes/recipe-review";
import { register as registerVerification } from "./routes/verification";
import { register as registerBatchScan } from "./routes/batch-scan";
import { register as registerBeverages } from "./routes/beverages";
import { register as registerCarousel } from "./routes/carousel";
import { register as registerProfileHub } from "./routes/profile-hub";
import { register as registerPublicApi } from "./routes/public-api";
import { register as registerAdminApiKeys } from "./routes/admin-api-keys";
import { register as registerAdminSearchIndex } from "./routes/admin-search-index";
import { register as registerApiDocs } from "./routes/api-docs";
import { register as registerPushTokens } from "./routes/push-tokens";
import { register as registerRealtimeVoiceTest } from "./routes/realtime-voice-test";
import { register as registerCoachVoice } from "./routes/coach-voice";
import { register as registerReminders } from "./routes/reminders";
import { register as registerWeeklyReports } from "./routes/weekly-reports";
import { register as registerCuratedRecipes } from "./routes/curated-recipes";
import { register as registerCoachCommitments } from "./routes/coach-commitments";
import { register as registerTastePicks } from "./routes/taste-picks";
import { register as registerExport } from "./routes/export";
import { register as registerStoreWebhooks } from "./routes/store-webhooks";

export function registerRoutes(app: Express): Server {
  // Public API (separate namespace, registered first to avoid auth conflicts)
  registerApiDocs(app);
  registerPublicApi(app);
  registerAdminApiKeys(app);
  registerAdminSearchIndex(app);
  // Store webhooks (/webhooks/*) — unauthenticated (store-called); register
  // before the auth-bearing modules.
  registerStoreWebhooks(app);

  // Register all route modules
  registerAuth(app);
  registerAuthSocial(app);
  registerAuthMfa(app);
  registerAuthPassword(app);
  registerProfile(app);
  registerAiSharing(app);
  registerAiSends(app);
  registerNutrition(app);
  registerWeekSummary(app);
  registerDayLog(app);
  registerProductImages(app);
  registerPhotos(app);
  registerSuggestions(app);
  registerSavedItems(app);
  // Register recipe-search BEFORE recipes — the `/api/recipes/search` and
  // `/api/recipes/browse` routes must be matched before `/api/recipes/:id`,
  // otherwise Express will try to parse "search"/"browse" as an int id.
  registerRecipeSearch(app);
  registerRecipes(app);
  registerInspiredRecipes(app);
  registerRecipeImport(app);
  registerMealPlan(app);
  registerMealPlanWeek(app);
  registerRecipeGenerate(app);
  registerGrocery(app);
  registerGroceryItems(app);
  registerPantry(app);
  registerFamily(app);
  registerSubscription(app);
  registerGoals(app);
  registerMealSuggestions(app);
  registerFood(app);
  registerChat(app);
  registerCoachTimeline(app);
  registerCoachDays(app);
  registerChatSearch(app);
  registerCoachWriteCards(app);
  registerCoachComposed(app);
  registerChatPhoto(app);
  registerChatBarcode(app);
  registerChatBarcodeFront(app);
  registerCoachContext(app);
  registerNotebook(app);
  registerRecipeChat(app);
  registerMenu(app);
  registerMicronutrients(app);
  registerReceipt(app);
  registerCooking(app);
  registerAllergenCheck(app);
  registerCookbooks(app);
  registerFavouriteRecipes(app);
  registerRecipeCommunity(app);
  registerRecipeReview(app);
  registerVerification(app);
  registerBatchScan(app);
  registerBeverages(app);
  registerCarousel(app);
  registerProfileHub(app);
  registerPushTokens(app);
  registerRealtimeVoiceTest(app);
  registerCoachVoice(app);
  registerReminders(app);
  registerWeeklyReports(app);
  registerCuratedRecipes(app);
  registerCoachCommitments(app);
  registerTastePicks(app);
  registerExport(app);

  // Upload errors (multer limits, rejected file types) -> 400 instead of 500
  app.use(handleUploadError);

  const httpServer = createServer(app);

  return httpServer;
}
