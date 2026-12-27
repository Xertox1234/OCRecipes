import { lineButton } from "../message-line-utils";

describe("lineButton", () => {
  it.each([
    ["words to send", "a soup", false, true, "send"],
    ["nothing typed", "", false, true, "mic"],
    ["only spaces", "  \n", false, true, "mic"],
    ["talking", "", true, true, "stop"],
    ["talking after typing", "a soup", true, true, "stop"],
    ["no mic on this phone", "", false, false, "send"],
    ["no mic, with words", "a soup", false, false, "send"],
  ] as const)("%s", (_name, text, talking, micAvailable, button) => {
    expect(lineButton({ text, talking, micAvailable })).toBe(button);
  });
});
