import type { EngineInterface, Register } from "claude-code";

// Compact and continue (harness diagnosis 2026-10-30, N9; owner approved 2026-11-02). In 20
// days the owner typed /compact 158 times and followed about 140 of them with "please
// continue". `/cc [follow-up]` does both:
//   - it runs the built-in /compact as if typed, rather than $.session.compact(), so the
//     PreCompact ledger and the SessionStart payload see an ordinary manual compaction;
//   - then it sends the follow-up as the owner's words (asUser): typing /cc is the owner
//     saying it. The transcript still names this plugin.
// The follow-up is everything typed after /cc, or "please continue" when that is empty
// (owner ruling 2026-12-28). /compact gets no instructions from /cc: until that ruling the
// words after /cc were the summary's instructions, and plain /compact still takes those.
// If /compact is refused, nothing is sent and a toast says so. Plain /compact is unchanged,
// for when the next step is the owner's.

const COMMAND = "cc";
const CONTINUE = "please continue";

type Dollar = EngineInterface;

async function compactThenSend($: Dollar, followUp: string): Promise<void> {
  try {
    await $.command.run({ command: "compact", args: "" });
  } catch (err) {
    $.ui.toast(
      `/cc: compaction did not run (${String(err)}); nothing was sent.`,
    );
    return;
  }
  try {
    await $.prompt.submit({ text: followUp, asUser: true });
  } catch (err) {
    $.ui.toast(
      `/cc: compacted, but "${followUp}" was not sent (${String(err)}).`,
    );
  }
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    await $.command.register({
      name: COMMAND,
      description: "Compact the conversation, then continue",
      argumentHint: "[what to send after compacting]",
    });
    return next(e);
  });

  on("command.run", { command: COMMAND }, ($, e) => {
    const typed = e.args.trim();
    const followUp = typed || CONTINUE;
    // From a timer, not from this hook: the host refuses $.command.run made inside a
    // command.run hook (it would wait on the turn the hook holds), awaited or not.
    $.clock.after(0, () => void compactThenSend($, followUp));
    return {
      text: typed
        ? "Compacting, then sending your follow-up."
        : "Compacting, then continuing.",
    };
  });
};
