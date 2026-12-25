import "dotenv/config";
import "./lib/made-up/no-database";
import * as fs from "fs";
import { createServer } from "http";
import type { AddressInfo } from "net";
import * as path from "path";

/**
 * Composed-card eval (Coach v2 Phase 5, step 9): about 110 messages from
 * made-up people, run through the app's own Coach turn and scored by code.
 *
 *   npm run eval:cards -- --dry            free: a stand-in answers, and the
 *                                          size of every request is printed
 *   npm run eval:cards -- --max-usd 1      paid, with a limit on the spend
 *     --candidate "coach-pro-chat=google/gemini-3.8-flash"   the other model
 *
 * It exits 0 only when every message got a reply and every pass mark is met, so
 * a run of a few cases can fail for having no composed card to count.
 *
 * EVAL_CASES, EVAL_SAMPLES_PER_CASE and EVAL_PARALLELISM work as in the others.
 */

const flag = (name: string) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : (process.argv[at + 1] ?? "");
};
const stop = (why: string): never => {
  console.error(`Error: ${why}`);
  process.exit(1);
};
const whole = (name: string, most: number) => {
  const n = Number(process.env[name] ?? 1);
  if (!Number.isInteger(n) || n < 1 || n > most)
    stop(`${name} must be a whole number from 1 to ${most}`);
  return n;
};

/** Answers every request with "Ok." and keeps the request's size. */
async function standIn(sizes: number[]) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d: Buffer) => (body += d.toString()));
    req.on("end", () => {
      sizes.push(body.length);
      const { model } = JSON.parse(body) as { model: string };
      const chunk = (delta: object, finish_reason: string | null) =>
        `data: ${JSON.stringify({
          id: "dry",
          object: "chat.completion.chunk",
          created: 0,
          model,
          provider: "stand-in",
          choices: [{ index: 0, delta, finish_reason }],
        })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(
        `${chunk({ role: "assistant", content: "Ok." }, null)}${chunk({}, "stop")}data: [DONE]\n\n`,
      );
    });
  });
  await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
  return server;
}

async function main() {
  if (process.env.NODE_ENV === "production")
    stop("refusing to run evals with NODE_ENV=production");
  const joined = process.argv.find((a) => /^--(?:candidate|max-usd)=/.test(a));
  if (joined) stop(`write "${joined.replace("=", " ")}", with a space`);
  const dry = process.argv.includes("--dry");
  const maxUsd = dry ? Infinity : Number(flag("--max-usd"));
  if (!dry && !(maxUsd > 0))
    stop("a paid run needs --max-usd <dollars> (or --dry for a free one)");

  // As in production: the Coach offers recipes and has no search_recipes tool.
  process.env.RECIPE_FINDER_ENABLED = "true";
  process.env.RECIPE_OFFER_ENABLED = "true";
  const sizes: number[] = [];
  const server = dry ? await standIn(sizes) : undefined;
  if (server) {
    const { port } = server.address() as AddressInfo;
    process.env.NODE_ENV = "development";
    process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${port}/api/v1`;
    process.env.OPENROUTER_API_KEY = "stand-in";
  } else {
    delete process.env.OPENROUTER_BASE_URL;
    if (!process.env.OPENROUTER_API_KEY?.trim())
      stop("OPENROUTER_API_KEY is required");
  }

  // Loaded only now: the server reads the settings above as it loads.
  const { CARD_CASES } = await import("./datasets/coach-card-cases");
  const { parseCandidate } = await import("./lib/candidate");
  const { runCards, spentOn } = await import("./lib/card-run");
  const { checkCardReply, formatSummary, summarizeCards } = await import(
    "./lib/card-score"
  );
  const { runCardTurn, unbackedNumbers } = await import("./lib/card-turn");
  const { EVAL_NOW, EVAL_TZ, startClockAt } = await import(
    "./lib/made-up/clock"
  );
  const { PEOPLE } = await import("./lib/made-up/people");
  const { useMadeUpStorage: makeUpStorage } = await import(
    "./lib/made-up/storage"
  );
  const { storage } = await import("../server/storage");

  const only = process.env.EVAL_CASES?.split(",").map((s) => s.trim());
  const cases = CARD_CASES.filter((c) => !only || only.includes(c.id));
  if (only && cases.length !== only.length)
    stop("EVAL_CASES names a case that does not exist");
  const candidate = flag("--candidate");
  // A mistake here stops the run before anything is spent.
  const overrides = candidate === undefined ? {} : parseCandidate(candidate);
  const other = Object.keys(overrides).filter((f) => f !== "coach-pro-chat");
  if (other.length)
    stop(
      `--candidate: this eval only calls coach-pro-chat, not ${other.join()}`,
    );
  const startedAt = new Date();
  startClockAt(EVAL_NOW);
  await makeUpStorage();

  const rows = await runCards(cases, {
    samples: whole("EVAL_SAMPLES_PER_CASE", 10),
    parallel: whole("EVAL_PARALLELISM", 10),
    maxUsd,
    overrides,
    run: (c) => runCardTurn({ history: [], ...c }),
    onRow: (r) => process.stdout.write(r.error ? "!" : "."),
  });
  console.log("");
  server?.close();

  const failed = rows.filter((r) => !r.reply);
  for (const r of failed) console.log(`NO REPLY ${r.case.id}: ${r.error}`);

  if (dry) {
    const total = sizes.reduce((a, b) => a + b, 0);
    console.log(
      `${cases.length} cases, ${sizes.length} requests; the first request of a reply is ${Math.round(total / sizes.length)} characters on average, ${Math.max(...sizes)} at most`,
    );
    process.exit(failed.length ? 1 : 0);
  }

  const scored = rows.flatMap((r) =>
    r.reply ? [{ case: r.case, reply: r.reply, sample: r.sample }] : [],
  );
  const results = [];
  for (const { case: c, reply, sample } of scored) {
    const { user } = PEOPLE[c.who];
    const eaten = await storage.getDailySummary(user.id, EVAL_NOW, EVAL_TZ);
    results.push({
      id: c.id,
      sample,
      group: c.group,
      who: c.who,
      message: c.message,
      want: c.want,
      ...reply,
      wrong: checkCardReply(c, reply),
      // Figures for a person to read: nothing the Coach read gives them.
      toRead: unbackedNumbers(
        reply.text,
        [
          c.message,
          ...(c.history ?? []).map((h) => h.content),
          JSON.stringify(reply.toolResults),
          JSON.stringify(PEOPLE[c.who].logs.slice(-6)),
        ],
        JSON.stringify([
          user.dailyCalorieGoal,
          user.dailyProteinGoal,
          user.dailyCarbsGoal,
          user.dailyFatGoal,
          eaten,
        ]),
      ),
    });
  }
  for (const r of results) {
    if (r.wrong.length) console.log(`WRONG ${r.id}: ${r.wrong.join("; ")}`);
    if (r.composed && !r.composed.made)
      console.log(`LEFT OUT ${r.id}: ${r.composed.refused}`);
    if (r.toRead.length) console.log(`READ ${r.id}: ${r.toRead.join(", ")}`);
  }
  const summary = summarizeCards(scored, failed.length);
  const usd = spentOn(rows.flatMap((r) => r.calls));
  const model =
    rows.flatMap((r) => r.calls).find((k) => k.answeredModel)?.answeredModel ??
    "none";
  console.log(
    `\n${model}: ${scored.length} replies, ${failed.length} without one, $${usd.toFixed(3)}`,
  );
  for (const line of formatSummary(summary)) console.log(line);

  const dir = path.join(__dirname, "results");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = startedAt.toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `coach-cards-${stamp}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        suite: "coach-cards",
        startedAt,
        model,
        usd,
        summary,
        noReply: failed.map((r) => ({ id: r.case.id, error: r.error })),
        results,
      },
      null,
      2,
    ),
  );
  console.log(`Saved to ${file}`);
  process.exit(summary.gates.every((g) => g.passed) ? 0 : 1);
}

void main();
