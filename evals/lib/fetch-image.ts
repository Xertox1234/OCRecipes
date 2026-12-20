import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import sharp from "sharp";

/** The upload bound and JPEG quality (1–100) one app scan path applies. */
export interface UploadSize {
  maxEdge: number;
  quality: number;
}

/**
 * How patiently photos are fetched. Wikimedia answers 429 to bursts, and from
 * a CI runner six retries a few seconds apart were not enough (evals-nightly
 * run 50583960198 lost 6 of 46 photos that way). So requests to one host go
 * one at a time with a pause between them, and a 429 waits as long as its
 * Retry-After header asks. Tests replace `sleep` and the gap.
 */
export const fetchPacing = {
  /** Pause after each request to a host before the next one starts. */
  minGapMs: 1000,
  /** Requests per photo before giving up on a host that keeps answering 429. */
  maxAttempts: 8,
  sleep: (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms)),
};

const MAX_WAIT_MS = 120_000;

const cache = new Map<string, Promise<string>>();
/** Per host: settles when that host may be asked again. */
const hostTurn = new Map<string, Promise<void>>();

/**
 * Fetch a public image once per process and return it as base64 JPEG, sized
 * the way the app sizes that scan's upload. `compressImage` in
 * `client/lib/image-compression.ts` bounds both edges and re-encodes at the
 * path's quality, so the caller passes that path's values (see
 * `client/lib/photo-upload.ts`). The app's further quality step-down for
 * files over its `targetSizeKB` is not reproduced. EXIF orientation is
 * applied (phone photos arrive sideways otherwise). A PNG source is flattened
 * onto white. Wikimedia asks for a descriptive User-Agent.
 */
export function fetchImageAsJpegBase64(
  url: string,
  size: UploadSize,
): Promise<string> {
  const key = `${url}|${size.maxEdge}|${size.quality}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = load(url, size);
    cache.set(key, hit);
    hit.catch(() => cache.delete(key));
  }
  return hit;
}

/** Run `task` when no other request to the url's host is in flight. */
function inHostTurn<T>(url: string, task: () => Promise<T>): Promise<T> {
  const host = new URL(url).host;
  const previous = hostTurn.get(host) ?? Promise.resolve();
  const result = previous.then(task);
  hostTurn.set(
    host,
    result.then(
      () => fetchPacing.sleep(fetchPacing.minGapMs),
      () => fetchPacing.sleep(fetchPacing.minGapMs),
    ),
  );
  return result;
}

function waitAfter429(response: Response, attempt: number): number {
  const seconds = Number(response.headers.get("retry-after"));
  const asked =
    Number.isFinite(seconds) && seconds > 0
      ? seconds * 1000
      : 5000 * (attempt + 1);
  return Math.min(asked, MAX_WAIT_MS);
}

/**
 * Where EVAL_IMAGE_CACHE_DIR keeps the bytes a url served, or null when it is
 * unset. The 40 scan photos take about 25 minutes to fetch at the pace
 * Wikimedia allows, so evals-nightly keeps this folder between runs.
 */
function diskPath(url: string): string | null {
  const dir = process.env.EVAL_IMAGE_CACHE_DIR;
  if (!dir) return null;
  return path.join(dir, createHash("sha256").update(url).digest("hex"));
}

async function download(url: string): Promise<Buffer> {
  const kept = diskPath(url);
  if (kept && fs.existsSync(kept)) return fs.readFileSync(kept);
  const bytes = await downloadFromHost(url);
  if (kept) {
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    // Write then rename, so a run killed mid-write leaves no half photo.
    fs.writeFileSync(`${kept}.part`, bytes);
    fs.renameSync(`${kept}.part`, kept);
  }
  return bytes;
}

async function downloadFromHost(url: string): Promise<Buffer> {
  let lastStatus = 0;
  for (let attempt = 0; attempt < fetchPacing.maxAttempts; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": "OCRecipes-eval/1.0 (dev eval fixtures)" },
    });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    lastStatus = response.status;
    if (response.status !== 429) break;
    if (attempt < fetchPacing.maxAttempts - 1) {
      await fetchPacing.sleep(waitAfter429(response, attempt));
    }
  }
  throw new Error(`Failed to fetch image from ${url}: HTTP ${lastStatus}`);
}

async function load(url: string, size: UploadSize): Promise<string> {
  // The host's turn covers the retries too, so a throttled photo is not
  // joined by three more requests to the same host.
  const input = await inHostTurn(url, () => download(url));
  const jpeg = await sharp(input)
    .rotate() // apply EXIF orientation first, as the app's compressImage does
    .flatten({ background: "#ffffff" })
    .resize({
      width: size.maxEdge,
      height: size.maxEdge,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: size.quality })
    .toBuffer();
  return jpeg.toString("base64");
}
