import { sayAsOfReply } from "../living-caption-utils";

describe("sayAsOfReply", () => {
  it.each([
    ["2026-12-28", "2026-12-28", false],
    ["2026-12-28", "2026-12-29", true],
    ["2026-12-31", "2027-01-01", true],
    // Flown west since: still not a day old.
    ["2026-12-29", "2026-12-28", false],
  ])("said on %s, read on %s: %s", (saidOn, today, says) => {
    expect(sayAsOfReply(saidOn, today)).toBe(says);
  });
});
