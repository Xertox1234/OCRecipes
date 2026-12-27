// @vitest-environment jsdom
import React from "react";
import { screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { Colors, withOpacity } from "@/constants/theme";
import { TalkBloom } from "../TalkBloom";

const { motion } = vi.hoisted(() => ({ motion: { reducedMotion: false } }));
vi.mock("@/components/kit/motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/kit/motion")>()),
  useKitMotion: () => motion,
}));

const parts = () => [
  ...(screen.getByTestId("talk-bloom").children as unknown as HTMLElement[]),
];

describe("TalkBloom", () => {
  afterEach(() => {
    motion.reducedMotion = false;
  });

  it("is two circles, out of a screen reader's way", () => {
    renderComponent(<TalkBloom on level={0.5} />);
    const { control } = Colors.light;
    const colour = (value: string) => {
      const probe = document.createElement("i");
      probe.style.backgroundColor = value;
      return probe.style.backgroundColor;
    };
    expect(parts().map((part) => part.style.backgroundColor)).toEqual([
      colour(withOpacity(control, 0.16)),
      colour(withOpacity(control, 0.28)),
    ]);
    expect(screen.getByTestId("talk-bloom").getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("is one still ring with Reduce Motion, only while listening", () => {
    motion.reducedMotion = true;
    const { rerender } = renderComponent(<TalkBloom on level={0.2} />);
    expect(parts()).toHaveLength(1);
    const look = parts()[0].getAttribute("style");
    rerender(<TalkBloom on level={1} />);
    expect(parts()[0].getAttribute("style")).toBe(look);
    rerender(<TalkBloom on={false} level={0} />);
    expect(parts()).toHaveLength(0);
  });
});
