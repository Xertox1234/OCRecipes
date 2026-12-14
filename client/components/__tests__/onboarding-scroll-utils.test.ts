import { scrollToReveal } from "../onboarding-scroll-utils";

// A list 600pt tall whose bottom 32pt sit under the footer fade, scrolled to
// offset 100: the visible, unfaded band is content y 100..668.
const view = { offset: 100, viewport: 600, bottomInset: 32 };

describe("scrollToReveal", () => {
  it("leaves the list alone when the block is already fully visible", () => {
    expect(scrollToReveal({ top: 200, bottom: 400 }, view)).toBeNull();
  });

  it("scrolls just far enough to lift a block's bottom above the fade", () => {
    // offset = bottom - (viewport - bottomInset - margin) = 800 - 552 = 248
    expect(scrollToReveal({ top: 640, bottom: 800 }, view, 16)).toBe(248);
  });

  it("never scrolls the block's top out of view to show its bottom", () => {
    // A block taller than the band: show its top instead.
    expect(scrollToReveal({ top: 300, bottom: 1200 }, view, 16)).toBe(284);
  });
});
