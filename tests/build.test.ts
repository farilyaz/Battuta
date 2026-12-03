import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load } from "cheerio";
import { expect, test } from "vitest";
import { build } from "../src/build/build.js";
import { toWavClips, wavSeconds } from "../src/build/media.js";
import { assignSplits, chunkText } from "../src/build/process.js";
import { get, RateLimited } from "../src/http.js";
import { findMedia } from "../src/sources/huggingface.js";
import { classifyLicense, licenseAllowed } from "../src/license.js";
import { parseLinguaLibre } from "../src/sources/commons.js";
import { ccLabel, extractRecords, pageText } from "../src/sources/web.js";
import { cleanExtract } from "../src/sources/wikipedia.js";

test("licenses are never assumed usable", () => {
  expect(["CC BY 4.0", "CC0", "Public domain", "mit", "cc-by-4.0"].map(classifyLicense)).toEqual(Array(5).fill("permissive"));
  expect(classifyLicense("CC BY-SA 4.0")).toBe("sharealike");
  expect(["CC BY-NC 4.0", "cc-by-nc-sa-4.0", "CC BY-ND 3.0"].map(classifyLicense)).toEqual(Array(3).fill("restricted"));
  expect([null, "", "other", "Fair use"].map(classifyLicense)).toEqual(Array(4).fill("unknown"));
  expect(licenseAllowed("CC BY-SA 4.0", "permissive")).toBe(false);
  expect(ccLabel("https://creativecommons.org/licenses/by-nc/4.0/")).toBe("cc-by-nc-4.0");
});

test("chunks respect the limit and lose no words", () => {
  const text = "One two three. Four five six!\nSeven " + "eight ".repeat(40) + "\n" + "😀".repeat(50);
  const chunks = chunkText(text, 41);
  expect(chunks.every(chunk => chunk.length <= 41)).toBe(true);
  expect(chunks.join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
  expect(chunks.every(chunk => chunk.isWellFormed())).toBe(true);
});

test("splits keep groups whole, are stable, and stay within quota", () => {
  const groups = Array.from({ length: 200 }, (_, index) => `g${index % 40}`);
  const splits = assignSplits(groups, { validation: 0.1, test: 0.1 }, "s");
  expect(assignSplits([...groups].reverse(), { validation: 0.1, test: 0.1 }, "s").get("g3")).toBe(splits.get("g3"));
  const count = (name: string) => groups.filter(group => splits.get(group) === name).length;
  expect([count("train"), count("validation"), count("test")]).toEqual([160, 20, 20]);
});

test("Lingua Libre names give transcript and speaker", () => {
  expect(parseLinguaLibre("File:LL-Q1568 (hin)-Anne-Marie-टखना.wav", "Speaker: Anne-Marie Recorder: Bob"))
    .toEqual({ language: "hin", speaker: "Anne-Marie", transcript: "टखना" });
  expect(parseLinguaLibre("File:LL-Q1860 (eng)-Vealhurl-well-known (adj).wav", "")?.transcript).toBe("well-known");
  expect(parseLinguaLibre("File:song.ogg", "")).toBeNull();
});

test("page and article text drop boilerplate", () => {
  expect(pageText(load("<nav>Menu</nav><main><p>Hello <b>there</b></p><script>x</script><p>World</p></main>"))).toBe("Hello there\nWorld");
  expect(cleanExtract("Intro\n== History ==\nOld\n== References ==\nnoise\n== Uses ==\nGood")).toBe("Intro\nOld\nGood");
  expect(extractRecords(load('<li><a href="/a">A</a></li><li><a>B</a></li>'), "https://x.test/p",
    { item: "li", select: { name: "a", link: "a@href" } })).toEqual([{ name: "A", link: "https://x.test/a" }, { name: "B", link: null }]);
});

test("wav length skips extra chunks", () => {
  const wav = Buffer.alloc(12 + 24 + 12 + 8 + 32000);
  wav.write("RIFF", 0); wav.write("WAVE", 8); wav.write("fmt ", 12); wav.writeUInt32LE(16, 16); wav.writeUInt32LE(32000, 28);
  wav.write("LIST", 36); wav.writeUInt32LE(4, 40); wav.write("data", 48); wav.writeUInt32LE(32000, 52);
  expect(wavSeconds(wav)).toBe(1);
});

test("scrapes a site, obeys robots.txt, removes duplicates, and writes atomically", async () => {
  const hits: string[] = [];
  const server = createServer((request, response) => {
    hits.push(request.url!);
    if (request.url === "/robots.txt") return response.end("User-agent: *\nDisallow: /private\nCrawl-delay: 0.01");
    if (request.url === "/away") return response.writeHead(302, { location: "/private" }).end();
    response.setHeader("content-type", "text/html");
    response.end(`<a href="/two">2</a><a href="/away">x</a><a href="/private">p</a>
      <li class=p><b>Same</b></li><li class=p><b>Item ${request.url}</b></li>`);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const cwd = mkdtempSync(join(tmpdir(), "battuta-"));
  const output = join(cwd, "out");
  const options = { query: "items", type: "text" as const, count: 50, output, maxPages: 10, item: "li.p", select: { name: "b" },
    from: [`http://127.0.0.1:${(server.address() as AddressInfo).port}/`], minChars: 1, maxChars: 100,
    sampleRate: 16000, clipSeconds: 30, maxBytes: 1000, validation: 0, test: 0.5, seed: "s" };
  try {
    const result = await build(options, () => {});
    expect(result.examples).toBe(3);
    expect(result.dropped).toEqual({ duplicate: 1 });
    expect(hits).not.toContain("/private");
    const rows = ["train", "test"].flatMap(split => existsSync(join(output, `data/${split}.jsonl`))
      ? readFileSync(join(output, `data/${split}.jsonl`), "utf8").trim().split("\n").map(line => JSON.parse(line)) : []);
    expect(rows.map(row => row.name).sort()).toEqual(["Item /", "Item /two", "Same"]);
    await expect(build(options, () => {})).rejects.toThrow("already exists");
    // An explicit license policy rejects pages that declare none, and leaves nothing behind.
    const rejected = join(cwd, "rejected");
    await expect(build({ ...options, output: rejected, license: "open" }, () => {})).rejects.toThrow("No usable examples");
    expect(existsSync(rejected)).toBe(false);
  } finally {
    server.close();
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a long Retry-After stops the host instead of hammering it", async () => {
  let hits = 0;
  const server = createServer((_request, response) => { hits++; response.writeHead(429, { "retry-after": "600" }).end(); });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    await expect(get(url)).rejects.toThrow(RateLimited);
    await expect(get(url)).rejects.toThrow(RateLimited);
    expect(hits).toBe(1);
  } finally {
    server.close();
  }
});

test("finds Hugging Face audio and image cells", () => {
  expect(findMedia({ text: "a", audio: [{ src: "https://x.test/a.wav", type: "audio/wav" }] })).toEqual({ key: "audio", url: "https://x.test/a.wav" });
  expect(findMedia({ image: { src: "https://x.test/a.jpg", height: 1, width: 1 }, label: 2 })?.key).toBe("image");
  expect(findMedia({ text: "a" })).toBeNull();
});

test.skipIf(spawnSync("ffmpeg", ["-version"]).status !== 0)("audio is cut into mono clips at the requested rate", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "battuta-"));
  try {
    const tone = join(cwd, "tone.flac");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=duration=25:sample_rate=44100", "-ac", "2", tone]);
    const clips = await toWavClips(readFileSync(tone), cwd, "x", { sampleRate: 16000, clipSeconds: 10 });
    expect(clips).toEqual(["x-000.wav", "x-001.wav", "x-002.wav"]);
    const seconds = clips.map(clip => wavSeconds(readFileSync(join(cwd, clip))));
    expect(seconds.every(value => value > 0 && value <= 10.1)).toBe(true);
    expect(seconds.reduce((a, b) => a + b)).toBeCloseTo(25, 1);
    expect(existsSync(join(cwd, "x.source"))).toBe(false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
