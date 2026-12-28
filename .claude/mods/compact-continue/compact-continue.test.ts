import { expect, test, type TestBody } from "claude-code/testing";

type On = Parameters<TestBody>[1];

// Stands in for the engine: registers the command, records the built-in /compact run, the
// prompt submitted after it, and any toast. `compact` and `submit` decide how /compact and
// the follow-up prompt answer.
function world(
  on: On,
  log: string[],
  answers: { compact?: "ok" | "rejects"; submit?: "ok" | "rejects" } = {},
) {
  on("command.register", (_, e) => ({ value: { command: e.name } }));
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  // the timer fires at once
  on("clock.after", () => ({ value: undefined }));
  on("command.run", { command: "compact" }, (_, e) => {
    log.push(`compact:${e.args}`);
    if (answers.compact === "rejects") throw new Error("a turn is running");
    return { text: "Compacted" };
  });
  on("prompt.submit", (_, e) => {
    const asOwner = "asUser" in e.origin && e.origin.asUser === true;
    log.push(`submit:${e.text}${asOwner ? " (as owner)" : ""}`);
    if (answers.submit === "rejects") throw new Error("the session closed");
    return { text: e.text };
  });
  on("ui.toast", (_, e) => {
    log.push(`toast:${e.text}`);
    return { value: undefined };
  });
}

// The mod does its work from a timer after /cc returns, so give that work a few
// microtask turns to land.
async function settle(log: string[], n: number) {
  for (let i = 0; i < 500 && log.length < n; i++) await Promise.resolve();
}

// What the person typing `/cc <args>` sends.
const typed = (args: string) => ({
  command: "cc",
  args,
  origin: { kind: "composer" } as const,
  presentation: { isFullscreen: false, columns: 100 },
});

const start = { cwd: "/", surface: "terminal", isInteractive: true } as const;

test("/cc alone runs a plain /compact, then sends 'please continue' as the owner", async ($, on) => {
  const log: string[] = [];
  world(on, log);
  await $.session.start(start);

  const out = await $.command.run(typed(""));
  expect(out.text).toBe("Compacting, then continuing.");

  await settle(log, 2);
  expect(log).toEqual(["compact:", "submit:please continue (as owner)"]);
});

test("the words after /cc are sent as the follow-up, and /compact gets none of them", async ($, on) => {
  const log: string[] = [];
  world(on, log);
  await $.session.start(start);

  const out = await $.command.run(typed("run the tests"));
  expect(out.text).toBe("Compacting, then sending your follow-up.");

  await settle(log, 2);
  expect(log).toEqual(["compact:", "submit:run the tests (as owner)"]);
});

test("spaces around the follow-up are dropped; lines inside it are kept", async ($, on) => {
  const log: string[] = [];
  world(on, log);
  await $.session.start(start);

  await $.command.run(typed("  run the tests\nthen open the PR \n"));
  await settle(log, 2);
  expect(log).toEqual([
    "compact:",
    "submit:run the tests\nthen open the PR (as owner)",
  ]);
});

test("/cc followed only by spaces sends 'please continue'", async ($, on) => {
  const log: string[] = [];
  world(on, log);
  await $.session.start(start);

  const out = await $.command.run(typed("   \n "));
  expect(out.text).toBe("Compacting, then continuing.");

  await settle(log, 2);
  expect(log).toEqual(["compact:", "submit:please continue (as owner)"]);
});

test("when /compact is refused, the follow-up is not sent and a toast says so", async ($, on) => {
  const log: string[] = [];
  world(on, log, { compact: "rejects" });
  await $.session.start(start);

  await $.command.run(typed("run the tests"));
  await settle(log, 2);
  expect(log[0]).toBe("compact:");
  expect(log.some((l) => l.startsWith("submit:"))).toBe(false);
  expect(log[1]).toMatch(
    /^toast:\/cc: compaction did not run .*nothing was sent/,
  );
});

test("when the follow-up cannot be sent, the toast shows the words that were lost", async ($, on) => {
  const log: string[] = [];
  world(on, log, { submit: "rejects" });
  await $.session.start(start);

  await $.command.run(typed("run the tests"));
  await settle(log, 3);
  expect(log.slice(0, 2)).toEqual([
    "compact:",
    "submit:run the tests (as owner)",
  ]);
  expect(log[2]).toMatch(
    /^toast:\/cc: compacted, but "run the tests" was not sent/,
  );
});
