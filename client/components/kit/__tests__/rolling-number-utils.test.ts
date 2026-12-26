import { countPlaces, openPlace, rollingDigit } from "../rolling-number-utils";

/** Each place of `value`, biggest first. */
const each = <T>(places: number, of: (place: number) => T) =>
  Array.from({ length: places }, (_, i) => of(places - 1 - i));
const digits = (value: number, places: number) =>
  each(places, (p) => rollingDigit(value, p).digit);
const shifts = (value: number, places: number) =>
  each(places, (p) => rollingDigit(value, p).shift);

describe("rollingDigit", () => {
  it("shows a whole number still", () => {
    expect(digits(1170, 4)).toEqual([1, 1, 7, 0]);
    expect(shifts(1170, 4)).toEqual([0, 0, 0, 0]);
  });

  it("turns the bigger places only while the ones pass 9", () => {
    expect(digits(199.5, 3)).toEqual([1, 9, 9]);
    expect(shifts(199.5, 3)).toEqual([0.5, 0.5, 0.5]);
    expect(shifts(195, 3)).toEqual([0, 0, 0]);
    expect(shifts(195.5, 3)).toEqual([0, 0, 0.5]);
  });

  it("shows a negative number as 0", () => {
    expect(digits(-12, 2)).toEqual([0, 0]);
    expect(shifts(-0.5, 2)).toEqual([0, 0]);
  });
});

describe("openPlace", () => {
  const open = (value: number, decimals = 0) =>
    each(4, (p) => openPlace(value, p, decimals));

  it("shuts the places a small number doesn't have, until one rolls in", () => {
    expect(open(42)).toEqual([0, 0, 1, 1]);
    expect(open(99.5)).toEqual([0, 0.5, 1, 1]);
    expect(open(100)).toEqual([0, 1, 1, 1]);
    expect(open(0)).toEqual([0, 0, 0, 1]);
  });

  it("keeps the 0 before a decimal point", () => {
    expect(open(5, 1)).toEqual([0, 0, 1, 1]); // 0.5
    expect(open(0, 2)).toEqual([0, 1, 1, 1]); // 0.00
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
