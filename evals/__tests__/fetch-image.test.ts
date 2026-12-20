import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fetchImageAsJpegBase64, fetchPacing } from "../lib/fetch-image";

async function pngOf(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: "#ff0000" },
  })
    .png()
    .toBuffer();
}

function stubFetch(body: Buffer) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new Uint8Array(body), { status: 200 })),
  );
}

const realPacing = { ...fetchPacing };
let slept: number[] = [];

beforeEach(() => {
  slept = [];
  fetchPacing.minGapMs = 0;
  fetchPacing.sleep = async (ms: number) => {
    slept.push(ms);
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  Object.assign(fetchPacing, realPacing);
});

describe("fetchImageAsJpegBase64", () => {
  it("bounds the longer edge to the app's upload size, keeping the aspect ratio", async () => {
    stubFetch(await pngOf(3000, 1500));
    const b64 = await fetchImageAsJpegBase64("https://example.test/wide.png", {
      maxEdge: 1536,
      quality: 85,
    });
    const meta = await sharp(Buffer.from(b64, "base64")).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1536);
    expect(meta.height).toBe(768);
  });

  it("never enlarges a photo smaller than the bound", async () => {
    stubFetch(await pngOf(800, 600));
    const b64 = await fetchImageAsJpegBase64("https://example.test/small.png", {
      maxEdge: 1024,
      quality: 80,
    });
    const meta = await sharp(Buffer.from(b64, "base64")).metadata();
    expect(meta.width).toBe(800);
    expect(meta.height).toBe(600);
  });

  it("caches per url and size, so two upload sizes of one photo stay distinct", async () => {
    stubFetch(await pngOf(2000, 2000));
    const url = "https://example.test/square.png";
    const big = await fetchImageAsJpegBase64(url, {
      maxEdge: 1536,
      quality: 85,
    });
    const small = await fetchImageAsJpegBase64(url, {
      maxEdge: 1024,
      quality: 80,
    });
    expect((await sharp(Buffer.from(big, "base64")).metadata()).width).toBe(
      1536,
    );
    expect((await sharp(Buffer.from(small, "base64")).metadata()).width).toBe(
      1024,
    );
  });

  it("applies the EXIF orientation, as the app's image manipulator does", async () => {
    // A landscape 600x300 JPEG tagged "rotate 90 degrees" is a portrait photo.
    const tagged = await sharp({
      create: { width: 600, height: 300, channels: 3, background: "#00ff00" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    stubFetch(tagged);
    const b64 = await fetchImageAsJpegBase64("https://example.test/exif.jpg", {
      maxEdge: 1536,
      quality: 85,
    });
    const meta = await sharp(Buffer.from(b64, "base64")).metadata();
    expect(meta.width).toBe(300);
    expect(meta.height).toBe(600);
  });

  it("waits as long as a 429 asks, then retries and succeeds", async () => {
    const png = await pngOf(100, 100);
    const answers = [
      new Response("slow down", {
        status: 429,
        headers: { "Retry-After": "7" },
      }),
      new Response("slow down", { status: 429 }),
      new Response(new Uint8Array(png), { status: 200 }),
    ];
    const fetchMock = vi.fn(async () => answers.shift()!);
    vi.stubGlobal("fetch", fetchMock);
    const b64 = await fetchImageAsJpegBase64("https://example.test/busy.png", {
      maxEdge: 1024,
      quality: 80,
    });
    expect((await sharp(Buffer.from(b64, "base64")).metadata()).width).toBe(
      100,
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // The header's 7 seconds first; with no header, the fetcher's own backoff.
    expect(slept[0]).toBe(7000);
    expect(slept[1]).toBeGreaterThanOrEqual(5000);
  });

  it("sends one request at a time to a host, with a pause between them", async () => {
    fetchPacing.minGapMs = 1000;
    const png = await pngOf(50, 50);
    let inFlight = 0;
    let mostInFlight = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        inFlight++;
        mostInFlight = Math.max(mostInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        return new Response(new Uint8Array(png), { status: 200 });
      }),
    );
    await Promise.all(
      ["a", "b", "c", "d"].map((n) =>
        fetchImageAsJpegBase64(`https://burst.test/${n}.png`, {
          maxEdge: 1024,
          quality: 80,
        }),
      ),
    );
    expect(mostInFlight).toBe(1);
    expect(slept.filter((ms) => ms === 1000).length).toBeGreaterThanOrEqual(3);
  });

  it("gives up on a host that keeps answering 429 and names the status", async () => {
    const fetchMock = vi.fn(
      async () => new Response("slow down", { status: 429 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      fetchImageAsJpegBase64("https://example.test/never.png", {
        maxEdge: 1024,
        quality: 80,
      }),
    ).rejects.toThrow(/HTTP 429/);
    expect(fetchMock).toHaveBeenCalledTimes(fetchPacing.maxAttempts);
  });

  it("does not retry a missing photo", async () => {
    const fetchMock = vi.fn(async () => new Response("gone", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      fetchImageAsJpegBase64("https://example.test/gone.png", {
        maxEdge: 1024,
        quality: 80,
      }),
    ).rejects.toThrow(/HTTP 404/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("with EVAL_IMAGE_CACHE_DIR set, downloads a photo once and reads it from disk after that", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-img-"));
    vi.stubEnv("EVAL_IMAGE_CACHE_DIR", path.join(dir, "nested"));
    const fetchMock = vi.fn(
      async () => new Response(new Uint8Array(png2000), { status: 200 }),
    );
    const png2000 = await pngOf(2000, 2000);
    vi.stubGlobal("fetch", fetchMock);
    const url = "https://example.test/kept.png";
    // Two upload sizes miss the in-memory cache, so only the disk copy can
    // save the second download.
    const big = await fetchImageAsJpegBase64(url, {
      maxEdge: 1536,
      quality: 85,
    });
    const small = await fetchImageAsJpegBase64(url, {
      maxEdge: 1024,
      quality: 80,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await sharp(Buffer.from(big, "base64")).metadata()).width).toBe(
      1536,
    );
    expect((await sharp(Buffer.from(small, "base64")).metadata()).width).toBe(
      1024,
    );
    expect(fs.readdirSync(path.join(dir, "nested"))).toHaveLength(1);
  });

  it("does not keep a failed download on disk", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-img-"));
    vi.stubEnv("EVAL_IMAGE_CACHE_DIR", dir);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("gone", { status: 404 })),
    );
    await expect(
      fetchImageAsJpegBase64("https://example.test/lost.png", {
        maxEdge: 1024,
        quality: 80,
      }),
    ).rejects.toThrow(/HTTP 404/);
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });
});
