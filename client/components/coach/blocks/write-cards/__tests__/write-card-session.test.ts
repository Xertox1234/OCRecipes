import { describe, it, expect, beforeEach } from "vitest";
import {
  clearAllFormAnswers,
  getFormAnswers,
  resetWriteCardSessions,
  setFormAnswers,
} from "../write-card-session";

describe("clearAllFormAnswers", () => {
  beforeEach(() => resetWriteCardSessions());

  // Sign-out sweep: a form has no id, so the next account getting an identical
  // form in the same app run would be pre-filled with these answers.
  it("forgets every form's answers in progress", () => {
    setFormAnswers("form-a", ["Peanuts"]);
    setFormAnswers("form-b", [3]);
    clearAllFormAnswers();
    expect(getFormAnswers("form-a")).toBeUndefined();
    expect(getFormAnswers("form-b")).toBeUndefined();
  });
});
