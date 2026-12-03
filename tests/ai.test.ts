import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { BadAnswer, createAi, parseJson } from "../src/ai/client.js";
import { resolveConfig } from "../src/ai/config.js";
import { labelBatch, parseLabel } from "../src/ai/label.js";
import { makePlan } from "../src/ai/plan.js";
import { build } from "../src/build/build.js";
import { codeLanguage, unusableCode } from "../src/sources/code.js";
import { openSource, parseSource } from "../src/sources/index.js";
import { cleanBook } from "../src/sources/library.js";

const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach(done => done()));

async function serve(handler: (request: IncomingMessage, response: ServerResponse, body: string) => void) {
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", chunk => { body += chunk; }).on("end", () => handler(request, response, body));
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  cleanup.push(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A fake OpenAI-compatible model that answers with whatever `reply` returns for the conversation. */
async function fakeAi(reply: (messages: { role: string; content: any }[], call: number) => string | number) {
  let call = 0;
  const url = await serve((_request, response, body) => {
    const answer = reply(JSON.parse(body).messages, call++);
    if (typeof answer === "number") return response.writeHead(answer).end("no");
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  });
  return createAi(resolveConfig({ provider: "custom", baseUrl: `${url}/v1`, model: "fake" }));
}

test("config keeps keys out of files and off plain HTTP", () => {
  expect(resolveConfig({ provider: "ollama", model: "m" })).toEqual({ provider: "ollama", model: "m", baseUrl: "http://localhost:11434/v1" });
  expect(() => resolveConfig({ provider: "openai" })).toThrow("--model");
  expect(() => resolveConfig({ provider: "openai", model: "m", keyEnv: "sk-abc" })).toThrow("NAME");
  expect(() => resolveConfig({ provider: "custom", model: "m", baseUrl: "http://example.com/v1", keyEnv: "K" })).toThrow("plain HTTP");
  expect(() => resolveConfig({ provider: "toString", model: "m" })).toThrow("Unknown provider");
});

test("finds JSON in fenced and reasoning output", () => {
  expect(parseJson('<think>{"no":1}</think>Sure:\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  expect(() => parseJson("sorry")).toThrow(BadAnswer);
});

test("labels outside the allowed values are corrected or refused", async () => {
  const specs = [parseLabel("mood=good|bad")!];
  const answer = (mood: string) => JSON.stringify({ results: [{ id: 0, labels: { mood } }] });
  const fixes = await fakeAi((_messages, call) => answer(call ? "good" : "great"));
  expect(await labelBatch(fixes, [{ text: "x" }], specs, undefined)).toEqual([{ labels: { mood: "good" } }]);
  const stubborn = await fakeAi(() => answer("great"));
  await expect(labelBatch(stubborn, [{ text: "x" }], specs, undefined)).rejects.toThrow(BadAnswer);
  // Missing an item must not shift labels onto the wrong rows.
  const short = await fakeAi(() => answer("good"));
  await expect(labelBatch(short, [{ text: "x" }, { text: "y" }], specs, undefined)).rejects.toThrow(BadAnswer);
});

test("plans may only use real sources, and URLs the person wrote", async () => {
  const plan = { name: "p", type: "text", query: "q", count: 5, from: ["wikipedia@hi"], labels: null };
  expect((await makePlan(await fakeAi(() => JSON.stringify(plan)), "hindi text")).from).toEqual(["wikipedia@hi"]);
  for (const from of ["https://evil.test/", "hf:made/up", "kaggle", "pixabay", "constructor", "nasa"]) {
    await expect(makePlan(await fakeAi(() => JSON.stringify({ ...plan, from: [from] })), "some text")).rejects.toThrow(BadAnswer);
  }
  const named = { ...plan, from: ["https://site.test/a"] };
  expect((await makePlan(await fakeAi(() => JSON.stringify(named)), "scrape https://site.test/a")).from).toEqual(named.from);
});

async function buildWith(reply: Parameters<typeof fakeAi>[0], extra = {}) {
  const site = await serve((request, response) => {
    if (request.url === "/robots.txt") return response.writeHead(404).end();
    response.setHeader("content-type", "text/html");
    response.end(Array.from({ length: 24 }, (_, index) => `<li><b>item ${index}</b></li>`).join(""));
  });
  const cwd = mkdtempSync(join(tmpdir(), "battuta-"));
  cleanup.push(() => rmSync(cwd, { recursive: true, force: true }));
  const output = join(cwd, "out");
  const result = await build({ query: "x", type: "text", count: 12, output, from: [`${site}/`], item: "li", select: { name: "b" },
    minChars: 1, maxChars: 100, maxPages: 1, sampleRate: 16000, clipSeconds: 30, maxBytes: 1000, validation: 0, test: 0, seed: "s",
    labels: [parseLabel("parity=even|odd")!], ...extra }, () => {}, undefined, await fakeAi(reply));
  return { result, rows: readFileSync(join(output, "data/train.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line)),
    card: readFileSync(join(output, "README.md"), "utf8") };
}
const itemsIn = (messages: { content: string }[]) => JSON.parse(messages[1].content) as { id: number; item: { name: string } }[];
const number = (name: string) => Number(name.split(" ")[1]);

test("a labeled, filtered build keeps going until it has enough matching rows", async () => {
  const { result, rows, card } = await buildWith(messages => JSON.stringify({ results: itemsIn(messages).map(({ id, item }) => ({
    id, keep: number(item.name) % 3 !== 0, labels: { parity: number(item.name) % 2 ? "odd" : "even" } })) }), { keep: "not a multiple of three" });
  expect(rows).toHaveLength(12);
  for (const row of rows) {
    expect(number(row.name) % 3).not.toBe(0);
    expect(row.parity).toBe(number(row.name) % 2 ? "odd" : "even");
  }
  expect(result.dropped["did not match --keep"]).toBeGreaterThan(0);
  expect(Object.values(result.labelCounts.parity).reduce((a, b) => a + b)).toBe(12);
  expect(card).toContain("custom/fake");
});

test("if the model fails midway, finished rows are kept and unlabeled ones are not", async () => {
  const { result, rows } = await buildWith((messages, call) => call ? 401 : JSON.stringify({ results:
    itemsIn(messages).map(({ id }) => ({ id, labels: { parity: "even" } })) }));
  expect(rows).toHaveLength(10);
  expect(rows.every(row => row.parity === "even")).toBe(true);
  expect(result.dropped["AI unavailable"]).toBe(2);
});

test("source specs, code filters, and book cleanup", () => {
  expect(parseSource("github@python:json parser")).toEqual({ name: "github", variant: "python", query: "json parser" });
  expect(() => openSource("toString", { type: "text" } as never)).toThrow("Unknown source");
  expect(codeLanguage("src/a.py")).toBe("python");
  expect(["node_modules/a.js", "x/vendor/a.go", "a.min.js", "a_pb.js", "README.md"].map(codeLanguage)).toEqual(Array(5).fill(null));
  expect(unusableCode(`key = "AKIA${"A".repeat(16)}"`)).toBe(true);
  expect(unusableCode("def f():\n  return 1")).toBe(false);
  expect(cleanBook("junk\r\n*** START OF THE PROJECT ***\r\nOne\r\ntwo.\r\n\r\nThree.\r\n*** END OF THE PROJECT ***\r\nlicense")).toBe("One two.\nThree.");
});
