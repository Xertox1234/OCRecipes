import { liftStart, samePlace } from "../send-lift-utils";

const at = (x: number, y: number, width = 80, height = 24) => ({
  x,
  y,
  width,
  height,
});

describe("send-lift-utils", () => {
  it("starts as far from the landing place as the words are", () => {
    expect(liftStart(at(16, 700), at(280, 520))).toEqual({ x: -264, y: 180 });
    expect(liftStart(at(16, 700), at(16, 700))).toEqual({ x: 0, y: 0 });
  });

  it.each([
    ["held still", at(280, 520), at(280, 520.3), true],
    ["still moving", at(280, 520), at(280, 510), false],
    ["still growing", at(280, 520), at(280, 520, 80, 48), false],
    ["not laid out yet", at(0, 0, 0, 0), at(0, 0, 0, 0), false],
    ["no earlier look", null, at(280, 520), false],
  ])("%s", (_name, before, now, same) => {
    expect(samePlace(before, now)).toBe(same);
  });
});
