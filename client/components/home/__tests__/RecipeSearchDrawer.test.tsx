// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent, within } from "@testing-library/react";

import { Colors } from "@/constants/theme";
import { renderComponent } from "../../../../test/utils/render-component";
import { RecipeSearchDrawer } from "../RecipeSearchDrawer";
import { LABELLED_INPUT_GEOMETRY } from "../../text-input-utils";

// jsdom cannot read a style array off the DOM, and FocusField hands its root
// Animated.View one — so record every Animated.View's raw props and read the
// style there (same harness as FocusTextInput.test.tsx).
const viewProps = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock("react-native-reanimated", async (importOriginal) => {
  const React = await import("react");
  const actual = await importOriginal<Record<string, unknown>>();
  const Animated = actual.default as Record<string, React.ElementType>;
  const View = React.forwardRef<unknown, Record<string, unknown>>(
    (props, ref) => {
      viewProps.push(props);
      return React.createElement(Animated.View, { ...props, ref });
    },
  );
  View.displayName = "Animated.View";
  return { ...actual, default: { ...Animated, View } };
});

const { mockSpeech, mockStopListening } = vi.hoisted(() => ({
  mockSpeech: {
    value: {
      isListening: false,
      transcript: "",
      isFinal: false,
      volume: 0,
      error: null as string | null,
    },
  },
  mockStopListening: vi.fn(),
}));

vi.mock("@/hooks/useSpeechToText", () => ({
  useSpeechToText: () => ({
    ...mockSpeech.value,
    startListening: vi.fn(),
    stopListening: mockStopListening,
  }),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: vi.fn() }),
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({ selection: vi.fn(), impact: vi.fn() }),
}));

vi.mock("@/hooks/useTrendingSearches", () => ({
  useTrendingSearches: () => ({
    isLoading: false,
    isError: false,
    data: { terms: ["pasta"] },
  }),
}));

const { mockRecent } = vi.hoisted(() => ({
  mockRecent: { value: [] as string[] },
}));

vi.mock("@/lib/recent-recipe-searches-storage", () => ({
  getRecentSearches: () => mockRecent.value,
  pushRecentSearch: vi.fn(),
}));

function flattenDeep(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map(flattenDeep));
  }
  return style && typeof style === "object"
    ? (style as Record<string, unknown>)
    : {};
}

beforeEach(() => {
  viewProps.length = 0;
  mockRecent.value = [];
});

describe("RecipeSearchDrawer open/close", () => {
  it("closing clears the typed search", () => {
    const { rerender } = renderComponent(
      <RecipeSearchDrawer isOpen onUsed={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText("Search recipes"), {
      target: { value: "soup" },
    });

    rerender(<RecipeSearchDrawer isOpen={false} onUsed={vi.fn()} />);
    rerender(<RecipeSearchDrawer isOpen onUsed={vi.fn()} />);

    expect(
      (screen.getByLabelText("Search recipes") as HTMLInputElement).value,
    ).toBe("");
  });

  it("opening shows searches saved while it was closed", () => {
    const { rerender } = renderComponent(
      <RecipeSearchDrawer isOpen={false} onUsed={vi.fn()} />,
    );
    expect(screen.queryByText("tacos")).toBeNull();

    mockRecent.value = ["tacos"];
    rerender(<RecipeSearchDrawer isOpen={false} onUsed={vi.fn()} />);
    expect(screen.queryByText("tacos")).toBeNull();

    rerender(<RecipeSearchDrawer isOpen onUsed={vi.fn()} />);
    expect(screen.getByText("tacos")).toBeTruthy();
  });
});

describe("RecipeSearchDrawer search field", () => {
  it("draws the ring on the rounded field that holds the input", () => {
    renderComponent(<RecipeSearchDrawer isOpen onUsed={vi.fn()} />);
    const input = screen.getByLabelText("Search recipes");
    const ring = screen.getByTestId("focus-field-ring");
    // The ring's container is the field, and the input sits inside it.
    expect(ring.parentElement!.contains(input)).toBe(true);
    // Exactly one ring — no square ring inside the rounded one.
    expect(screen.getAllByTestId("focus-field-ring")).toHaveLength(1);

    // The FocusField root carries the drawer field's fill, and draws the edge.
    const field = viewProps
      .map((p) => flattenDeep(p.style))
      .find((s) => s.minHeight === LABELLED_INPUT_GEOMETRY.containerMinHeight);
    expect(field).toMatchObject({
      backgroundColor: Colors.light.backgroundSecondary,
      borderColor: "transparent",
      borderWidth: 1,
    });
  });

  it('shows the floating label "Search recipes" inside the field', () => {
    renderComponent(<RecipeSearchDrawer isOpen onUsed={vi.fn()} />);
    const ring = screen.getByTestId("focus-field-ring");
    const label = within(ring.parentElement!).getByTestId("focus-field-label");
    expect(label.textContent).toBe("Search recipes");
  });

  it("hides the placeholder while the label rests and shows it once focused", () => {
    renderComponent(<RecipeSearchDrawer isOpen onUsed={vi.fn()} />);
    const input = screen.getByLabelText("Search recipes");
    expect(input.getAttribute("placeholder")).toBeNull();
    fireEvent.focus(input);
    expect(input.getAttribute("placeholder")).toBe(
      "e.g. pasta or high protein",
    );
  });
});

describe("RecipeSearchDrawer voice input", () => {
  beforeEach(() => {
    mockStopListening.mockClear();
    mockSpeech.value = {
      isListening: false,
      transcript: "",
      isFinal: false,
      volume: 0,
      error: null,
    };
  });

  it("a closed drawer does not stop a session another drawer started", () => {
    const { rerender } = renderComponent(
      <RecipeSearchDrawer isOpen={false} onUsed={vi.fn()} />,
    );
    // The shared recognizer turns on for the Generate drawer.
    mockSpeech.value = { ...mockSpeech.value, isListening: true };
    rerender(<RecipeSearchDrawer isOpen={false} onUsed={vi.fn()} />);
    expect(mockStopListening).not.toHaveBeenCalled();
  });

  it("closing the drawer stops a session it started itself", () => {
    const { rerender } = renderComponent(
      <RecipeSearchDrawer isOpen onUsed={vi.fn()} />,
    );
    fireEvent.click(screen.getByLabelText("Start voice input"));
    mockSpeech.value = { ...mockSpeech.value, isListening: true };
    rerender(<RecipeSearchDrawer isOpen onUsed={vi.fn()} />);
    rerender(<RecipeSearchDrawer isOpen={false} onUsed={vi.fn()} />);
    expect(mockStopListening).toHaveBeenCalled();
  });
});
