// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachLiveExchange } from "../CoachLiveExchange";
import { createStreamTextStore } from "@/hooks/useCoachStream";

const exchange = (pendingReply: string | null, questionSaved = false) => (
  <CoachLiveExchange
    sentText="None of these"
    questionSaved={questionSaved}
    photoKind={null}
    isStreaming={false}
    textStore={createStreamTextStore()}
    pendingReply={pendingReply}
  />
);

describe("CoachLiveExchange", () => {
  it("holds a finished reply's words until they are saved", () => {
    renderComponent(exchange("Here you go"));
    expect(screen.getByText("Here you go")).toBeTruthy();
    expect(screen.queryByLabelText("Your Coach is thinking")).toBeNull();
  });

  it("draws the reply as its saved copy will be, first sentence first", () => {
    const { rerender } = renderComponent(
      streaming(createStreamTextStore({ content: "Good choice. Add ri" })),
    );
    expect(screen.getByText("Good choice.")).toBeTruthy();
    expect(screen.getByText("Add ri")).toBeTruthy();
    expect(screen.queryByTestId("coach-mark")).toBeNull();
    rerender(exchange("Good choice. Add rice."));
    expect(screen.getByText("Good choice.")).toBeTruthy();
    expect(screen.getByText("Add rice.")).toBeTruthy();
  });

  it("leaves the question to the timeline once it is saved", () => {
    const { rerender } = renderComponent(exchange("Here you go"));
    expect(screen.getByText("None of these")).toBeTruthy();
    rerender(exchange("Here you go", true));
    expect(screen.queryByText("None of these")).toBeNull();
    expect(screen.getByText("Here you go")).toBeTruthy();
  });

  it("keeps the waiting card up for a reply that is only a card", () => {
    renderComponent(exchange(""));
    expect(screen.getByLabelText("Your Coach is thinking")).toBeTruthy();
  });

  const streaming = (store: ReturnType<typeof createStreamTextStore>) => (
    <CoachLiveExchange
      sentText="What can I cook?"
      questionSaved
      photoKind={null}
      isStreaming
      textStore={store}
      pendingReply={null}
    />
  );

  it("shows the step the Coach is on", () => {
    renderComponent(
      streaming(createStreamTextStore({ status: "Checking your pantry" })),
    );
    expect(screen.getByText("Checking your pantry")).toBeTruthy();
    expect(screen.getByLabelText("Checking your pantry")).toBeTruthy();
  });

  it("shows a step taken after the words began, under them", () => {
    renderComponent(
      streaming(
        createStreamTextStore({
          content: "Let me look.",
          status: "Checking your pantry",
        }),
      ),
    );
    expect(screen.getByText("Let me look.")).toBeTruthy();
    expect(screen.getByText("Checking your pantry")).toBeTruthy();
  });

  it("holds the place of each card that is coming until it is saved", () => {
    const store = createStreamTextStore({
      content: "Here is your day",
      pendingSlots: ["trail", "tall", null, "short"],
    });
    const { rerender } = renderComponent(streaming(store));
    expect(screen.getAllByTestId("pending-card-outline")).toHaveLength(2);
    rerender(
      <CoachLiveExchange
        sentText="What can I cook?"
        questionSaved
        photoKind={null}
        isStreaming={false}
        textStore={store}
        pendingReply="Here is your day"
      />,
    );
    expect(screen.getAllByTestId("pending-card-outline")).toHaveLength(2);
  });

  it("holds none for a photo, whose own steps are up", () => {
    renderComponent(
      <CoachLiveExchange
        sentText="A photo"
        questionSaved
        photoKind="photo"
        isStreaming={false}
        textStore={createStreamTextStore({ pendingSlots: ["tall"] })}
        pendingReply={null}
      />,
    );
    expect(screen.queryByTestId("pending-card-outline")).toBeNull();
  });
});
