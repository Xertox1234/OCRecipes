// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { AccessibilityInfo } from "react-native";
import { act, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import StreamingBubble, { LiveStreamingBubble } from "../StreamingBubble";
import { createStreamTextStore } from "@/hooks/useCoachStream";
import type { PendingSlot } from "../blocks/pending-card-utils";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

const quickReplies: CoachBlock = {
  type: "quick_replies",
  options: [{ label: "Yes please", message: "Yes, show me more" }],
};

function renderBubble(streamBlocks: CoachBlock[]) {
  return renderComponent(
    <StreamingBubble
      streamingContent=""
      statusText=""
      isStreaming={false}
      streamBlocks={streamBlocks}
      onBlockAction={vi.fn()}
      onQuickReply={vi.fn()}
      ttsSpeak={vi.fn()}
      isSpeaking={false}
      speakingMessageId={null}
    />,
  );
}

describe("StreamingBubble — live blocks", () => {
  // The saved reply takes over from the live blocks in place. Their exit
  // animations (the quick replies' fade) must not play for that swap, or a
  // fading second row shows over the saved one.
  it("skips the blocks' exit animations when the live copy is removed", () => {
    renderBubble([quickReplies]);

    const config = screen.getByTestId("layout-animation-config");
    expect(config.getAttribute("data-skip-exiting")).toBe("true");
    expect(config.textContent).toContain("Yes please");
  });
});

describe("StreamingBubble — paced steps (show-the-work spec 2026-11-09)", () => {
  it("the status row shows under partial text while a step runs", () => {
    renderComponent(
      <StreamingBubble
        streamingContent="Let me see what fits your day."
        statusText="Checking your pantry…"
        isStreaming
        streamBlocks={[]}
        onBlockAction={vi.fn()}
        onQuickReply={vi.fn()}
        ttsSpeak={vi.fn()}
        isSpeaking={false}
        speakingMessageId={null}
      />,
    );
    expect(screen.getByText("Let me see what fits your day.")).toBeDefined();
    expect(screen.getByText("Checking your pantry…")).toBeDefined();
  });
});

describe("StreamingBubble — late step announcement", () => {
  it("a step that appears under partial text is announced once", () => {
    const announce = vi
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => {});
    const props = {
      streamingContent: "Let me see what fits your day.",
      isStreaming: true,
      streamBlocks: [],
      onBlockAction: vi.fn(),
      onQuickReply: vi.fn(),
      ttsSpeak: vi.fn(),
      isSpeaking: false,
      speakingMessageId: null,
    };
    const { rerender } = renderComponent(
      <StreamingBubble {...props} statusText="" />,
    );
    rerender(<StreamingBubble {...props} statusText="Checking your pantry…" />);
    expect(
      announce.mock.calls.filter((c) => c[0] === "Checking your pantry…"),
    ).toHaveLength(1);
    announce.mockRestore();
  });
});

describe("StreamingBubble — card outlines while the reply types (roadmap C4)", () => {
  const dayCard = {
    type: "inline_chart",
    chartType: "stat_row",
    title: "Protein this week",
    data: [{ label: "Mon", value: 80 }],
  } as unknown as CoachBlock;
  const base = {
    statusText: "",
    onBlockAction: vi.fn(),
    onQuickReply: vi.fn(),
    isSpeaking: false,
    speakingMessageId: null,
  };
  const slots: PendingSlot[] = ["trail", "medium", null];

  it("draws one outline per card slot under the text, hidden and inert", () => {
    renderComponent(
      <StreamingBubble
        {...base}
        streamingContent="Here is your week so"
        isStreaming
        streamBlocks={[]}
        pendingSlots={slots}
      />,
    );
    const outlines = screen.getAllByTestId("pending-card-outline");
    expect(outlines).toHaveLength(1);
    expect(outlines[0].getAttribute("aria-hidden")).toBe("true");
    expect(screen.getAllByTestId("pending-trail-space")).toHaveLength(1);
  });

  it("draws none with no slots, before the text starts, or once the reply is over", () => {
    const { rerender } = renderComponent(
      <StreamingBubble
        {...base}
        streamingContent="Here is your week so"
        isStreaming
        streamBlocks={[]}
        pendingSlots={[]}
      />,
    );
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
    rerender(
      <StreamingBubble
        {...base}
        streamingContent=""
        isStreaming
        streamBlocks={[]}
        pendingSlots={slots}
      />,
    );
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
    rerender(
      <StreamingBubble
        {...base}
        streamingContent="Here is your week so far."
        isStreaming={false}
        streamBlocks={[]}
        pendingSlots={slots}
      />,
    );
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
    expect(screen.queryByTestId("pending-trail-space")).toBeNull();
  });

  // The card fades in from nothing: its outline stays behind it and fades
  // out over the same time, so the swap has no empty beat.
  it("keeps a card's outline behind it when the cards arrive, and drops the trail's space", () => {
    const trail = { type: "checked_trail", items: ["this week"] } as CoachBlock;
    renderComponent(
      <StreamingBubble
        {...base}
        streamingContent="Here is your week so far."
        isStreaming={false}
        streamBlocks={[trail, dayCard, quickReplies]}
        pendingSlots={slots}
      />,
    );
    expect(screen.getByText("Protein this week")).toBeDefined();
    expect(screen.getByText("Yes please")).toBeDefined();
    const outlines = screen.getAllByTestId("pending-card-outline");
    expect(outlines).toHaveLength(1);
    expect(outlines[0].getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByTestId("pending-trail-space")).toBeNull();
  });

  // Left mounted it would keep its shimmer running, unseen, behind the card.
  it("unmounts a card's outline once its fade-out is over", () => {
    vi.useFakeTimers();
    try {
      renderComponent(
        <StreamingBubble
          {...base}
          streamingContent="Here is your week so far."
          isStreaming={false}
          streamBlocks={[dayCard]}
          pendingSlots={["medium"]}
        />,
      );
      expect(screen.getAllByTestId("pending-card-outline")).toHaveLength(1);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.queryByTestId("pending-card-outline")).toBeNull();
      expect(screen.getByText("Protein this week")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cards with no slots (a reply whose cards came after the typing) draw no outline", () => {
    renderComponent(
      <StreamingBubble
        {...base}
        streamingContent=""
        isStreaming={false}
        streamBlocks={[dayCard]}
        pendingSlots={[]}
      />,
    );
    expect(screen.getByText("Protein this week")).toBeDefined();
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
  });
});

describe("LiveStreamingBubble — a photo on its way", () => {
  // The store keeps the last reply's text and slots until the next reply
  // starts; a photo or barcode turn has no stream of its own to clear them.
  it("shows neither the last reply's text nor its outlines", () => {
    const store = createStreamTextStore({
      content: "Old reply text",
      pendingSlots: ["medium"],
    });
    renderComponent(
      <LiveStreamingBubble
        textStore={store}
        statusOverride="Looking at your photo..."
        isStreaming
        streamBlocks={[]}
        onBlockAction={vi.fn()}
        onQuickReply={vi.fn()}
        isSpeaking={false}
        speakingMessageId={null}
      />,
    );
    expect(screen.getByText("Looking at your photo...")).toBeDefined();
    expect(screen.queryByText("Old reply text")).toBeNull();
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
  });

  it("shows the live reply's text and outlines when no photo is on its way", () => {
    const store = createStreamTextStore({
      content: "Here is your week so",
      pendingSlots: ["medium"],
    });
    renderComponent(
      <LiveStreamingBubble
        textStore={store}
        statusOverride={null}
        isStreaming
        streamBlocks={[]}
        onBlockAction={vi.fn()}
        onQuickReply={vi.fn()}
        isSpeaking={false}
        speakingMessageId={null}
      />,
    );
    expect(screen.getByText("Here is your week so")).toBeDefined();
    expect(screen.getAllByTestId("pending-card-outline")).toHaveLength(1);
  });
});
