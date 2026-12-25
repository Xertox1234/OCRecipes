import { slideFinishes } from "../slide-to-log-utils";

describe("slideFinishes", () => {
  it.each([
    ["just past halfway", 101, 0, true],
    ["just short of it", 99, 0, false],
    ["a flick from near the start", 40, 400, true],
    ["thrown back from near the end", 160, -400, false],
  ])("%s", (_name, x, velocity, done) => {
    expect(slideFinishes(x, velocity, 200)).toBe(done);
  });

  it("never finishes on a rail with no room", () => {
    expect(slideFinishes(0, 5000, 0)).toBe(false);
  });
});
