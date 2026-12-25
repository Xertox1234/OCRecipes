import { countPlaces, rollingDigits } from "../rolling-number-utils";

const digits = (value: number, places: number) =>
  rollingDigits(value, places).map((d) => d.digit);
const shifts = (value: number, places: number) =>
  rollingDigits(value, places).map((d) => d.shift);

describe("rollingDigits", () => {
  it("shows a whole number still, biggest place first", () => {
    expect(digits(1170, 4)).toEqual([1, 1, 7, 0]);
    expect(shifts(1170, 4)).toEqual([0, 0, 0, 0]);
  });

  it("turns the bigger places only while the ones pass 9", () => {
    expect(rollingDigits(199.5, 3)).toEqual([
      { digit: 1, next: 2, shift: 0.5, hidden: false },
      { digit: 9, next: 0, shift: 0.5, hidden: false },
      { digit: 9, next: 0, shift: 0.5, hidden: false },
    ]);
    expect(shifts(195, 3)).toEqual([0, 0, 0]);
    expect(shifts(195.5, 3)).toEqual([0, 0, 0.5]);
  });

  it("hides the places a small number doesn't have, until one rolls in", () => {
    const hidden = (v: number) => rollingDigits(v, 4).map((d) => d.hidden);
    expect(hidden(42)).toEqual([true, true, false, false]);
    expect(hidden(99.5)).toEqual([true, false, false, false]);
    expect(hidden(0)).toEqual([true, true, true, false]);
  });

  it("shows a negative number as 0", () => {
    expect(digits(-12, 2)).toEqual([0, 0]);
    expect(shifts(-0.5, 2)).toEqual([0, 0]);
  });
});

describe("countPlaces", () => {
  it("counts digits, with at least a 0 before the point", () => {
    expect(countPlaces(0, 0)).toBe(1);
    expect(countPlaces(9, 0)).toBe(1);
    expect(countPlaces(10, 0)).toBe(2);
    expect(countPlaces(1000, 0)).toBe(4);
    expect(countPlaces(5, 1)).toBe(2); // 0.5
  });
});
