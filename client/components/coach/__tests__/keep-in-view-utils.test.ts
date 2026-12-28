import { scrollToShow } from "../keep-in-view-utils";

const view = { viewTop: 100, viewHeight: 500 };

describe("scrollToShow", () => {
  it("scrolls nothing when the part fits", () => {
    expect(scrollToShow({ headingTop: 200, partBottom: 600, ...view })).toBe(0);
  });

  it("scrolls just far enough to show a part that ends below", () => {
    expect(scrollToShow({ headingTop: 400, partBottom: 680, ...view })).toBe(
      80,
    );
  });

  it("puts the heading of a part taller than the screen at the top, no further", () => {
    expect(scrollToShow({ headingTop: 400, partBottom: 1400, ...view })).toBe(
      300,
    );
  });

  it("brings back a heading that is above the top", () => {
    expect(scrollToShow({ headingTop: 60, partBottom: 300, ...view })).toBe(
      -40,
    );
  });
});
