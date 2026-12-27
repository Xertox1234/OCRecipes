// @vitest-environment jsdom
// The Coach draws the offer + adjust blocks with the real finder components,
// and their taps go out through its finder action path.
import React from "react";
import { act, screen, fireEvent } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import * as Haptics from "expo-haptics";
import { CoachCardHost } from "@/components/coach/CoachCardHost";
import { useCoachHomeFinder } from "@/hooks/useCoachHomeFinder";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { finderActionSchema } from "@shared/schemas/recipe-finder";

const send = vi.fn(async (_action: unknown, _label: string) => true);

vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: () => true,
}));
vi.mock("@/hooks/usePlanCheck", () => {
  // One object, like the real hook's memoised callback.
  const plan = { planUnknown: false, recheckPlan: () => {} };
  return { usePlanCheck: () => plan };
});
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: vi.fn() }),
}));
vi.mock("@/hooks/useMakeSuggestionFlow", () => ({
  useMakeSuggestionFlow: () => ({ make: vi.fn(), makingId: null }),
}));

type Message = { id: number; content: string; blocks: unknown[] };

function Reply({ reply }: { reply: Message }) {
  const search = useCoachHomeFinder({ send, onUpgrade: vi.fn() });
  return (
    <CoachCardHost
      {...search}
      finderPaused={false}
      messageId={reply.id}
      blocks={reply.blocks as CoachBlock[]}
      content={reply.content}
      live
      liveCardId={null}
      replyInFlight={false}
      usedKeys={new Set()}
      onAction={vi.fn()}
      onQuickReply={vi.fn()}
      cardEdits={{}}
      onWriteCardEdit={vi.fn()}
    />
  );
}

const show = (reply: Message) => renderComponent(<Reply reply={reply} />);
const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

const FLOW = "00000000-0000-4000-8000-000000000000";
const OFFER =
  "I can make this into a recipe right here in the chat. Want me to get started?";
const flow = {
  flowId: FLOW,
  stage: "offer",
  request: "spaghetti and meatballs",
  query: { q: "spaghetti and meatballs" },
  round: 0,
  shownIds: [],
  dish: "Spaghetti & meatballs",
};

const message = (id: number, content: string, blocks: unknown[]): Message => ({
  id,
  content,
  blocks,
});

const offerMessage = message(2, OFFER, [{ type: "recipe_offer", flow }]);
const adjustMessage = message(
  3,
  'Spaghetti & meatballs — 8 servings, mild, 30-60 minutes.\n\nReply "generate" to make it.',
  [
    {
      type: "recipe_adjust",
      prefill: { servings: 8, spice: "mild", time: "moderate" },
      avoiding: [],
      noted: { dietType: "vegetarian", dislikes: [] },
      followUps: [],
      flow: { ...flow, stage: "adjust" },
    },
  ],
);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Coach — offer + adjust", () => {
  it("sends Search through the finder action path", async () => {
    show(offerMessage);
    await tap("Search");
    expect(send).toHaveBeenCalledExactlyOnceWith(
      { type: "offer_search", flowId: FLOW },
      "Search",
    );
  });

  it("renders the adjust card and Generate sends a schema-valid action", async () => {
    show(adjustMessage);
    expect(screen.getByText("Vegetarian")).toBeDefined();
    fireEvent.click(screen.getByRole("radio", { name: "Hot" }));
    await tap("Generate");
    expect(send).toHaveBeenCalledExactlyOnceWith(
      {
        type: "adjust_generate",
        flowId: FLOW,
        settings: { servings: 8, spice: "hot", time: "moderate" },
      },
      "Generate: 8 servings · hot · 30-60 minutes",
    );
    expect(finderActionSchema.safeParse(send.mock.calls[0][0]).success).toBe(
      true,
    );
  });

  it("Cancel sends adjust_cancel", async () => {
    show(adjustMessage);
    await tap("Cancel");
    expect(send).toHaveBeenCalledExactlyOnceWith(
      { type: "adjust_cancel", flowId: FLOW },
      "Cancel",
    );
  });

  it.each([
    [
      "results",
      {
        type: "recipe_results",
        source: "community",
        items: [],
        actions: ["generate"],
        notice: "no_matches",
        flow: { ...flow, stage: "results" },
      },
      "From the community",
    ],
    [
      "questions",
      {
        type: "recipe_questions",
        questions: [{ question: "Diet?", options: ["Vegan", "None"] }],
        flow: { ...flow, stage: "clarifying" },
      },
      "Diet?",
    ],
  ])("still renders an old %s message", (_kind, block, text) => {
    show(message(4, "Here", [block]));
    expect(screen.getByText(text)).toBeDefined();
  });

  it("a finder tap buzzes once, like RecipeChef's", async () => {
    show(offerMessage);
    await tap("Yes");
    expect(Haptics.impactAsync).toHaveBeenCalledExactlyOnceWith(
      Haptics.ImpactFeedbackStyle.Light,
    );
  });
});
