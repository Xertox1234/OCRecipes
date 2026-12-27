import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { FinderAction } from "@shared/schemas/recipe-finder";
import type { CoachChatUser } from "../coach-context-builder";
import type { FinderFeatures } from "../recipe-finder";
import type { AiCallContext } from "../../lib/ai-call-context";
import type { ReplacedExchange } from "../../storage/chat-quota";

/** SSE event yielded by the coach chat service. */
export type CoachChatEvent =
  | { type: "content"; content: string }
  | { type: "blocks"; blocks: CoachBlock[] }
  | { type: "status"; label: string }
  // A specific step label (show-the-work spec 2026-11-09). `status` stays the
  // plain label for runtime 5.1.0 clients, which have no pacing queue.
  | { type: "step"; label: string; tool: string }
  | { type: "safety_override"; message: string };

export interface CoachChatParams {
  /**
   * Coach v2 step 1: the turn's record-only AI call context. The route makes
   * it so its stopped-turn save (outside this generator) can read the calls;
   * left out, handleCoachChat opens its own.
   */
  aiCallContext?: AiCallContext;
  conversationId: number;
  userId: string;
  content: string;
  /**
   * The message as the user sent it, for the safety checks only. `content`
   * has been through the injection filter, which replaces the very words
   * the classifier looks for (audit 2026-11-24, L102). Never sent to a model.
   */
  safetyText?: string;
  /**
   * Coach v2: this is the user's one main coach conversation, which never
   * ends. The model then reads only the current sitting (recent-window.ts).
   * Absent → today's behavior exactly.
   */
  mainConversation?: boolean;
  screenContext?: string;
  warmUpId?: string;
  /** Regenerate: the exchange this turn replaces, which the Coach never sees. */
  replaced?: ReplacedExchange;
  isCoachPro: boolean;
  turnKey?: string;
  user: CoachChatUser;
  /** Called each iteration to check if the client disconnected. */
  isAborted: () => boolean;
  /**
   * AbortSignal wired to the HTTP close event. Passed to the OpenAI SDK so
   * in-flight generation is cancelled when the client disconnects, stopping
   * token consumption immediately. (M8 — 2026-04-18)
   */
  abortSignal?: AbortSignal;
  /** IANA timezone of the requesting user, e.g. "America/Los_Angeles". Defaults to UTC. */
  tz?: string;
  /**
   * Recipe finder (spec 2026-09-28). The route passes this ONLY when
   * RECIPE_FINDER_ENABLED is on and the user is Coach Pro; absent → today's
   * behavior exactly.
   */
  /**
   * Coach write cards (spec 2026-11-09): the app sent `writeCards: true`, so it
   * can show a write card. Absent → today's behavior exactly.
   */
  writeCards?: boolean;
  /**
   * Pantry card (spec 2026-11-16): the app declared it can draw the card AND
   * the user's plan includes the pantry. The caller decides both.
   */
  pantryCard?: boolean;
  /** Goals card (Coach roadmap T1): the app declared it can draw the card. */
  goalsCard?: boolean;
  /** Reminders card (Coach roadmap A3): the app declared it can draw it. */
  remindersCard?: boolean;
  /** Family card (Coach roadmap A3): the app can draw it and the plan has
   *  family profiles. */
  familyCard?: boolean;
  /** Add-an-allergy card (A4): the app can draw it and the plan has family
   *  profiles. */
  familyAllergyCard?: boolean;
  /** The Coach may read the family (A4): the plan has family profiles and the
   *  user's family-planning switch is on. A read tool, not a card. */
  familyRead?: boolean;
  /** The Coach may look back at earlier messages and meals: the user's AI
   *  permission names them. A read tool, and the notes about past days in the
   *  main chat's prompt; never set for a voice call. */
  historySearch?: boolean;
  /** Plan card's shopping section (Coach roadmap A1): the app can draw it. */
  planShopCard?: boolean;
  /** Allergy card (Coach roadmap T1): the app declared it can draw the card. */
  allergyCard?: boolean;
  /**
   * Coach roadmap T2: the app can show a food card that arrives already
   * logged, with Undo. A small typed food log is then applied at once.
   */
  quickLog?: boolean;
  /**
   * Coach roadmap T3: the app can draw a day progress card, which names a
   * day and re-reads its numbers.
   */
  dayProgressCard?: boolean;
  /**
   * Coach v2 Phase 4: the app can draw the day log, which it then gets in
   * place of the day progress card.
   */
  dayLogCard?: boolean;
  /** Coach roadmap T3: the app can draw the week progress card. */
  weekProgressCard?: boolean;
  /** Coach v2 Phase 4: the app can draw the week plan card. */
  weekPlanCard?: boolean;
  /** Coach v2 Phase 4: the app can draw the grocery list card. */
  groceryListCard?: boolean;
  /** Coach v2 Phase 4: the app can draw the user's own recipe. */
  myRecipeCard?: boolean;
  /** Coach roadmap T4: the app draws ring, sparkline and heatmap charts. */
  moreCharts?: boolean;
  /** Coach roadmap T4: the app can draw the label compare card. */
  labelCompareCard?: boolean;
  /** Coach roadmap A3: the app can draw the weekly report card. */
  weeklyReportCard?: boolean;
  /** Coach roadmap C5: the app can draw the layout panel. */
  layoutPanelCard?: boolean;
  /** Coach v2 Phase 5: the app can draw a card the Coach composed. */
  composedCard?: boolean;
  /** The app can open the chat's barcode scanner from a card. */
  scanButton?: boolean;
  /** The card on screen and the user's edits to it, sent with this message. */
  liveCard?: { cardId: string; edits: Record<string, unknown> };
  finder?: {
    action?: FinderAction;
    /** This turn's user row — Generate/Spoonacular claims mark it. */
    userMessageId: number;
    features: FinderFeatures;
  };
}
