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
});
