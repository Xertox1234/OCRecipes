/**
 * Takes a picture of every card in a saved card-eval run, light and dark
 * (Coach v2 Phase 5, step 9). Free: it draws what was saved and asks no AI.
 *
 *   npm run eval:cards:pictures -- --run evals/results/<file>.json \
 *     --out <folder> (--ios <simulator id> | --android <adb serial>)
 *
 * Then open Settings > Card results in a development build. On Android first
 * run: adb -s <serial> reverse tcp:3190 tcp:3190
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import { createServer } from "http";
import * as os from "os";
import * as path from "path";
import { parseArgs } from "util";

import {
  CARD_PICTURES_PORT,
  scrollStops,
  type PictureStep,
} from "../shared/lib/card-pictures";
import { CARD_CASES } from "./datasets/coach-card-cases";
import { picturesOf, type SavedCardRun } from "./lib/card-pictures";
import { EVAL_NOW, EVAL_TZ } from "./lib/made-up/clock";

type Look = "light" | "dark";
const LOOKS: Look[] = ["light", "dark"];
/** The app has redrawn in the other look by then. */
const LOOK_MS = 2000;
/** "2027-02-10T15:30:00": the eval's own day, whatever the device's zone. */
const NOW = EVAL_NOW.toLocaleString("sv-SE", { timeZone: EVAL_TZ }).replace(
  " ",
  "T",
);

const { values } = parseArgs({
  options: {
    run: { type: "string" },
    out: { type: "string" },
    ios: { type: "string" },
    android: { type: "string" },
    only: { type: "string" },
  },
});
const { run: runFile, out, ios, android } = values;
if (!runFile || !out || !ios === !android) {
  console.error("Needs --run, --out, and one of --ios or --android");
  process.exit(1);
}

const run = JSON.parse(fs.readFileSync(runFile, "utf8")) as SavedCardRun;
const only = values.only?.split(",");
const pictures = picturesOf(
  run,
  (id) => CARD_CASES.find((c) => c.id === id)?.message ?? id,
).filter((p) => !only || only.includes(p.id));
if (pictures.length === 0) {
  console.error("Nothing to draw");
  process.exit(1);
}

// Names go by the reply's place in this run, so old ones would stay among them.
for (const look of LOOKS) {
  const dir = path.join(out, look);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
    console.error(`${dir} is not empty. Give --out a new folder.`);
    process.exit(1);
  }
}

const adb = (...args: string[]) =>
  execFileSync("adb", ["-s", android!, ...args], { maxBuffer: 1 << 26 });

function setLook(look: Look) {
  if (ios) execFileSync("xcrun", ["simctl", "ui", ios, "appearance", look]);
  else adb("shell", "cmd", "uimode", "night", look === "dark" ? "yes" : "no");
}

function takePicture(file: string) {
  if (!ios) {
    fs.writeFileSync(file, adb("exec-out", "screencap", "-p"));
    return;
  }
  // The simulator may not write to an external drive, so by way of a temporary file.
  const temp = path.join(os.tmpdir(), `card-picture-${process.pid}.png`);
  execFileSync("xcrun", ["simctl", "io", ios, "screenshot", temp], {
    stdio: "ignore",
  });
  fs.copyFileSync(temp, file);
  fs.unlinkSync(temp);
}

let look = 0;
let index = 0;
let stop = 0;
let taken = 0;

const current = (y: number): PictureStep =>
  look < LOOKS.length
    ? {
        done: false,
        now: NOW,
        picture: pictures[index],
        y,
      }
    : { done: true };

/** Takes what is on screen, then moves on to the next thing to draw. */
async function advance(height: number, view: number): Promise<PictureStep> {
  const stops = scrollStops(height, view);
  const dir = path.join(out!, LOOKS[look]);
  fs.mkdirSync(dir, { recursive: true });
  const number = String(index + 1).padStart(3, "0");
  const part = stops.length > 1 ? `-${stop + 1}` : "";
  takePicture(path.join(dir, `${number}-${pictures[index].id}${part}.png`));
  taken += 1;

  stop += 1;
  if (stop < stops.length) return current(stops[stop]);
  stop = 0;
  index += 1;
  if (index === pictures.length) {
    index = 0;
    look += 1;
    setLook(LOOKS[look] ?? "light");
    await new Promise((r) => setTimeout(r, LOOK_MS));
  }
  return current(0);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/step") {
    res.writeHead(404).end();
    return;
  }
  const height = Number(url.searchParams.get("height"));
  const view = Number(url.searchParams.get("view"));
  const drawn = url.searchParams.get("look");
  if (drawn && drawn !== LOOKS[look]) {
    console.error(
      `The app draws ${drawn}, not ${LOOKS[look]}. Set its theme to System.`,
    );
    process.exit(1);
  }
  // No size: the screen was just opened and shows no reply yet.
  if (!(height > 0 && view > 0)) stop = 0;
  void (
    height > 0 && view > 0 ? advance(height, view) : Promise.resolve(current(0))
  )
    .then((step) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(step), () => {
        if (!step.done) return;
        console.log(`${taken} pictures in ${out}`);
        process.exit(0);
      });
    })
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
});

setLook(LOOKS[0]);
server.listen(CARD_PICTURES_PORT, "127.0.0.1", () => {
  console.log(
    `${pictures.length} replies from ${run.model}. Open Settings > Card results.`,
  );
});
