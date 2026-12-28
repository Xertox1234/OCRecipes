// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { useMenuPage, useMenuWidth } from "../useMenuPage";

// Shared values that last from one render to the next, as the real ones do.
vi.mock("react-native-reanimated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("react-native-reanimated")>();
  const { useRef } = await import("react");
  return {
    ...actual,
    useSharedValue: (init: number) => {
      const ref = useRef<unknown>(null);
      ref.current ??= actual.useSharedValue(init);
      return ref.current;
    },
  };
});

describe("useMenuPage", () => {
  const show = () =>
    renderHook(() => ({ width: useMenuWidth(), ...useMenuPage() }));

  it("leaves the page alone while the menu is shut", () => {
    const { result } = show();
    expect(result.current.pageStyle).toEqual({
      borderRadius: 0,
      overflow: "visible",
      transform: [{ translateX: 0 }, { scale: 1 }],
    });
  });

  it("puts the page beside the words when it is open, clipped", () => {
    const { result, rerender } = show();
    result.current.progress.set(1);
    rerender();
    expect(result.current.pageStyle).toEqual({
      borderRadius: 28,
      overflow: "hidden",
      transform: [{ translateX: result.current.width }, { scale: 0.92 }],
    });
  });

  it("brings the page back with the finger", () => {
    const { result, rerender } = show();
    const { width } = result.current;
    result.current.progress.set(1);
    result.current.drag.set(-width / 2);
    rerender();
    expect(result.current.pageStyle).toMatchObject({
      transform: [{ translateX: width / 2 }, { scale: 0.96 }],
    });
  });
});
