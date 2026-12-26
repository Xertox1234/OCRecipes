import { nextOpen, savesAreSeen, type OpenState } from "../expand-card-utils";

const CLOSED: OpenState = { rowOpen: false, partId: null };

describe("nextOpen", () => {
  it("opens the row with every part closed", () => {
    expect(nextOpen(CLOSED, { type: "row" })).toEqual({
      rowOpen: true,
      partId: null,
    });
  });

  it("has one part open at a time", () => {
    const first = nextOpen(
      { rowOpen: true, partId: null },
      { type: "part", id: "a" },
    );
    expect(first).toEqual({ rowOpen: true, partId: "a" });
    expect(nextOpen(first, { type: "part", id: "b" }).partId).toBe("b");
    expect(nextOpen(first, { type: "part", id: "a" })).toEqual({
      rowOpen: true,
      partId: null,
    });
  });

  it("closes the part with the row", () => {
    expect(nextOpen({ rowOpen: true, partId: "a" }, { type: "row" })).toEqual(
      CLOSED,
    );
  });
});

describe("savesAreSeen", () => {
  it("needs every part it names, and nothing when it names none", () => {
    expect(savesAreSeen(["a", "b"], new Set(["a"]))).toBe(false);
    expect(savesAreSeen(["a", "b"], new Set(["a", "b"]))).toBe(true);
    expect(savesAreSeen([], new Set())).toBe(true);
  });
});
