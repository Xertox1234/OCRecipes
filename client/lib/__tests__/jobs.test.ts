// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import {
  clearJobs,
  coverPages,
  dropJob,
  dropJobs,
  getJobs,
  pillFor,
  putAway,
  sayJob,
  settleJob,
  startJob,
  takeNews,
  useJobs,
  usePagesCovered,
  watchTopic,
} from "../jobs";

const recipe = { kind: "recipe", recipeId: 7 } as const;
const start = (words = "Making your recipe", more = {}) =>
  startJob({ kind: "recipe", words, ...more });
const ready = (id: string, words = "Your recipe is ready") =>
  settleJob(id, { state: "ready", words, target: recipe });
const shown = () => {
  const pill = pillFor(getJobs());
  return pill && [pill.job.words, pill.more];
};

describe("jobs", () => {
  beforeEach(() => clearJobs());

  it("says what is being done, then what is ready, and what that opens", () => {
    const id = start();
    expect(shown()).toEqual(["Making your recipe", 0]);
    ready(id);
    expect(shown()).toEqual(["Your recipe is ready", 0]);
    expect(pillFor(getJobs())?.job.target).toEqual(recipe);
  });

  it("puts ready before failed, failed before running, and the newest first", () => {
    start("running, old");
    start("running, new");
    expect(shown()).toEqual(["running, new", 1]);
    settleJob(start(), { state: "failed", words: "failed" });
    start("running, newest");
    expect(shown()).toEqual(["failed", 3]);
    const first = start();
    const second = start();
    ready(second, "ready first");
    ready(first, "ready last");
    expect(shown()).toEqual(["ready last", 5]);
  });

  it("doesn't show a job whose page is in front", () => {
    const leave = watchTopic("reply:5");
    start("Coach is answering", { topic: "reply:5" });
    expect(shown()).toBeNull();
    leave();
    expect(shown()).toEqual(["Coach is answering", 0]);
    const leaveAgain = watchTopic("reply:5");
    expect(shown()).toBeNull();
    // Leaving twice is leaving once.
    leave();
    expect(shown()).toBeNull();
    leaveAgain();
    expect(shown()).toEqual(["Coach is answering", 0]);
  });

  it("drops a job that ends while its page is in front, or whose page is opened after", () => {
    const leave = watchTopic("reply:5");
    ready(start("a", { topic: "reply:5" }));
    leave();
    expect(getJobs()).toEqual([]);
    ready(start("b", { topic: "reply:5" }));
    expect(getJobs()).toHaveLength(1);
    watchTopic("reply:5")();
    expect(getJobs()).toEqual([]);
  });

  it("keeps one job for a topic: the newest", () => {
    ready(start("old", { topic: "draft" }));
    start("new", { topic: "draft" });
    expect(getJobs().map((job) => job.words)).toEqual(["new"]);
    dropJobs((job) => job.topic === "draft");
    expect(getJobs()).toEqual([]);
  });

  it("ignores the end of a job that is gone", () => {
    const id = start();
    dropJob(id);
    ready(id);
    expect(getJobs()).toEqual([]);
  });

  it("brings a running job that was put away back when it ends", () => {
    const id = start();
    putAway(id);
    expect(shown()).toBeNull();
    ready(id);
    expect(shown()).toEqual(["Your recipe is ready", 0]);
    putAway(id);
    expect(getJobs()).toEqual([]);
  });

  it("says something else about a running job, also one that was put away", () => {
    const id = start("waiting");
    putAway(id);
    sayJob(id, "reading");
    expect(shown()).toBeNull();
    const other = start("waiting");
    sayJob(other, "reading");
    expect(shown()).toEqual(["reading", 0]);
    ready(other, "done");
    sayJob(other, "reading");
    expect(shown()).toEqual(["done", 0]);
  });

  it("gives the news of everything that ended, once", () => {
    const first = start();
    const second = start();
    expect(takeNews()).toEqual([]);
    ready(first, "one");
    settleJob(second, { state: "failed", words: "two" });
    expect(takeNews().map((job) => job.words)).toEqual(["one", "two"]);
    expect(takeNews()).toEqual([]);
  });

  it("keeps the news of a job whose page is in front to itself", () => {
    const leave = watchTopic("reply:5");
    ready(start("a", { topic: "reply:5" }));
    expect(takeNews()).toEqual([]);
    leave();
    expect(takeNews()).toEqual([]);
  });

  it("knows while anything covers the pages", () => {
    const { result } = renderHook(() => usePagesCovered());
    expect(result.current).toBe(false);
    let open = [coverPages, coverPages].map((cover) => cover());
    act(() => open[0]());
    expect(result.current).toBe(true);
    act(() => open[1]());
    expect(result.current).toBe(false);
    act(() => void (open = [coverPages()]));
    expect(result.current).toBe(true);
    act(() => open[0]());
  });

  it("stops what is running, and only that, when everything is cleared", () => {
    const running = vi.fn();
    const done = vi.fn();
    start("a", { cancel: running });
    ready(start("b", { cancel: done }));
    clearJobs();
    expect(getJobs()).toEqual([]);
    expect(running).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
  });

  it("lets go of what nobody will open: put away or signed out once it ended", () => {
    const [one, two, three] = [vi.fn(), vi.fn(), vi.fn()];
    const a = start("a", { forget: one });
    putAway(a);
    expect(one).not.toHaveBeenCalled();
    ready(a);
    putAway(a);
    expect(one).toHaveBeenCalledOnce();
    ready(start("b", { forget: two }));
    start("c", { forget: three });
    clearJobs();
    expect(two).toHaveBeenCalledOnce();
    expect(three).not.toHaveBeenCalled();
    expect(one).toHaveBeenCalledOnce();
  });

  it("tells whoever shows it", () => {
    const { result } = renderHook(() => useJobs());
    expect(result.current).toEqual([]);
    act(() => void start());
    expect(result.current).toHaveLength(1);
  });
});
