// @vitest-environment jsdom
import React from "react";
import { Text } from "react-native";
import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderComponent } from "../../../test/utils/render-component";
import { OpeningShell } from "../OpeningShell";

type OpeningProps = {
  ready: boolean;
  pageColour: string;
  onDone: () => void;
};
const opening = vi.hoisted(() => ({
  props: undefined as OpeningProps | undefined,
  breaks: false,
}));
vi.mock("../Opening", () => ({
  Opening: (props: OpeningProps) => {
    if (opening.breaks) throw new Error("no opening");
    opening.props = props;
    return <Text>opening</Text>;
  },
}));

// The error screen loads Expo's own code, which needs a phone.
vi.mock("@/components/ErrorFallback", () => ({ ErrorFallback: () => null }));
const splash = vi.hoisted(() => ({ hide: vi.fn() }));
vi.mock("expo-splash-screen", () => splash);
const reportError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reporter", () => ({ reportError }));

const shell = (props: { fontsSettled: boolean; page: string | null }) => (
  <OpeningShell {...props} fallbackColour="#111111">
    <Text>the app</Text>
  </OpeningShell>
);

describe("OpeningShell", () => {
  beforeEach(() => {
    opening.props = undefined;
    opening.breaks = false;
    splash.hide.mockClear();
    reportError.mockClear();
  });

  it("starts the app behind the opening once the fonts are settled", () => {
    const view = renderComponent(shell({ fontsSettled: false, page: null }));
    expect(screen.queryByText("the app")).toBeNull();
    view.rerender(shell({ fontsSettled: true, page: null }));
    expect(screen.getByText("the app")).toBeTruthy();
    expect(screen.getByText("opening")).toBeTruthy();
  });

  it("tells the opening when the page is there, and its colour", () => {
    const view = renderComponent(shell({ fontsSettled: true, page: null }));
    expect(opening.props).toMatchObject({
      ready: false,
      pageColour: "#111111",
    });
    view.rerender(shell({ fontsSettled: true, page: "#EEEEEE" }));
    expect(opening.props).toMatchObject({ ready: true, pageColour: "#EEEEEE" });
  });

  it("shows the app when the opening gives up, even with no fonts", () => {
    renderComponent(shell({ fontsSettled: false, page: null }));
    act(() => opening.props?.onDone());
    expect(screen.getByText("the app")).toBeTruthy();
    expect(screen.queryByText("opening")).toBeNull();
    expect(splash.hide).toHaveBeenCalled();
  });

  it("shows the app at once, and reports it, when the opening breaks", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    opening.breaks = true;
    renderComponent(shell({ fontsSettled: false, page: null }));
    expect(screen.getByText("the app")).toBeTruthy();
    expect(splash.hide).toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), "Opening");
  });
});
