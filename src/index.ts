#!/usr/bin/env node
import { Command, InvalidArgumentError, Option } from "commander";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { createInterface } from "node:readline/promises";
import { createAi, type Ai } from "./ai/client.js";
import type { BuildOptions } from "./build/build.js";
import { loadConfig, providers, resolveConfig, saveConfig, configPath } from "./ai/config.js";
import { parseLabel, type LabelSpec } from "./ai/label.js";
import { policies } from "./license.js";
import { datasetTypes } from "./types.js";

const hub = "https://huggingface.co";
const idSchema = z.string().regex(/^[\w][\w.-]*(\/[\w][\w.-]*)?$/);
const revisionSchema = z.string().regex(/^[a-f0-9]{40}$/);
const access = z.object({
  private: z.boolean(),
  gated: z.union([z.boolean(), z.string()]),
  disabled: z.boolean().optional(),
});
const repository = access.extend({
  id: idSchema,
  sha: revisionSchema,
  description: z.string().nullish(),
  lastModified: z.string().nullish(),
  cardData: z.object({ license: z.union([z.string(), z.array(z.string())]).nullish() }).nullish(),
  tags: z.array(z.string()).default([]),
});
const isPublic = (row: z.infer<typeof access>) => !row.private && !row.gated && !row.disabled;
const describe = (row: z.infer<typeof repository>) => ({
  id: row.id,
  revision: row.sha,
  license: row.cardData?.license ?? (row.tags.filter(tag => tag.startsWith("license:")).map(tag => tag.slice(8)).join(", ") || null),
  description: row.description ?? null,
  updatedAt: row.lastModified ?? null,
  url: `${hub}/datasets/${row.id}`,
});
const print = (data: unknown) => console.log(JSON.stringify(data, null, 2));

async function request(url: URL, timeout = 30_000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Hugging Face returned HTTP ${response.status} for ${url.pathname}`);
  }
  return response;
}

async function search(query: string, { limit, license, cached }: {
  limit: number; license: string; cached?: boolean;
}) {
  query = query.trim();
  if (!query || limit > 100) throw new Error("Enter a search term and a limit between 1 and 100.");
  const directory = "data/catalog";
  const key = createHash("sha256").update(JSON.stringify([query, limit, license])).digest("hex");
  const path = join(directory, `${key}.json`);
  if (cached) return JSON.parse(await readFile(path, "utf8"));

  const url = new URL("/api/datasets", hub);
  url.search = new URLSearchParams({ search: query, limit: String(limit), full: "true" }).toString();
  if (license) url.searchParams.set("filter", `license:${license}`);
  const rows = z.array(access.passthrough()).parse(await (await request(url)).json());
  const datasets = z.array(repository).parse(rows.filter(isPublic));
  const results = [...new Map(datasets.map(row => [row.id, describe(row)])).values()];
  const snapshot = { query, refreshedAt: new Date().toISOString(), results };

  await mkdir(directory, { recursive: true });
  const temporary = join(directory, randomUUID());
  try {
    await writeFile(temporary, JSON.stringify(snapshot), { flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return snapshot;
}

async function inspect(id: string, revision?: string) {
  const url = new URL(`/api/datasets/${idSchema.parse(id)}`, hub);
  if (revision) url.pathname += `/revision/${revisionSchema.parse(revision)}`;
  const row = repository.extend({
    siblings: z.array(z.object({ rfilename: z.string() })),
  }).parse(await (await request(url)).json());
  if (!isPublic(row)) throw new Error("Choose a public, ungated dataset.");
  return {
    ...describe(row),
    files: row.siblings.map(file => file.rfilename).filter(file =>
      /\.(csv|tsv|json|jsonl|ndjson|parquet|arrow|txt|wav|flac|mp3|jpg|jpeg|png|webp)(\.gz)?$/i.test(file)),
  };
}

async function download(id: string, file: string, options: {
  output: string; maxBytes: number; revision?: string;
}) {
  const dataset = await inspect(id, options.revision);
  const parts = file.split("/");
  if (!dataset.files.includes(file) || parts.some(part =>
    !part || part === "." || part === ".." || part.includes("\\"))) {
    throw new Error("Choose a valid data file listed by inspect.");
  }
  const url = new URL(`${dataset.url}/resolve/${dataset.revision}/${parts.map(encodeURIComponent).join("/")}`);
  const destination = resolve(options.output);
  const directory = dirname(destination);
  await mkdir(directory, { recursive: true });
  const staging = await mkdtemp(join(directory, ".battuta-"));
  const temporary = join(staging, "download");
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    const response = await request(url, 600_000);
    if (!response.body || response.headers.get("content-type")?.includes("text/html") ||
        Number(response.headers.get("content-length")) > options.maxBytes) {
      await response.body?.cancel();
      throw new Error("Expected a data file within the download size limit.");
    }
    await pipeline(response.body, new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > options.maxBytes) {
          callback(new Error("Download exceeds the size limit."));
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    }), createWriteStream(temporary, { flags: "wx" }));
    if (!bytes) throw new Error("The downloaded file is empty.");
    await link(temporary, destination);
    return { id: dataset.id, revision: dataset.revision, license: dataset.license,
      url: url.href, path: destination, bytes, sha256: hash.digest("hex") };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

function integer(value: string): number {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) {
    throw new InvalidArgumentError("Enter a positive integer.");
  }
  return number;
}

const program = new Command().name("battuta").description("Find, download, and build datasets for machine learning");
program.command("search <query>")
  .description("Search Hugging Face and refresh local results")
  .option("--limit <count>", "Maximum results to fetch, up to 100", integer, 20)
  .option("--license <id>", "Filter by license identifier", "")
  .option("--cached", "Read the previous snapshot")
  .action(async (query, options) => print(await search(query, options)));
program.command("inspect <dataset>")
  .description("List data files, license, and revision")
  .option("--revision <sha>", "Inspect a specific commit")
  .action(async (id, options) => print(await inspect(id, options.revision)));
program.command("download <dataset> <file>")
  .description("Save a data file and print its provenance")
  .requiredOption("-o, --output <path>", "Destination for the dataset file")
  .option("--revision <sha>", "Download from a specific commit")
  .option("--max-bytes <count>", "Maximum file size in bytes", integer, 1024 ** 3)
  .action(async (id, file, options) => print(await download(id, file, options)));

function fraction(value: string): number {
  const number = Number(value);
  if (!value.trim() || !(number >= 0 && number < 1)) throw new InvalidArgumentError("Enter a number from 0 up to 1.");
  return number;
}
function selector(value: string, previous: Record<string, string>) {
  const [, field, spec] = /^([\w-]+)=(.+)$/s.exec(value) ?? [];
  if (!field) throw new InvalidArgumentError("Use field=selector, such as title=h1 or link=a@href.");
  return { ...previous, [field]: spec };
}
const list = (value: string) => value.split(",").map(item => item.trim()).filter(Boolean);
const label = (value: string, previous: LabelSpec[]) => {
  const spec = parseLabel(value);
  if (!spec) throw new InvalidArgumentError("Use name=value|value, or name=instruction.");
  return [...previous, spec];
};
const repeat = (value: string, previous: string[]) => [...previous, value];

/** Options that shape the output, shared by build and make. */
const withOutput = (command: Command) => command
  .addOption(new Option("--license <policy>", "Licenses to accept (default: open; sources you name by URL or hf: are kept and recorded)").choices([...policies]))
  .option("--max-pages <count>", "Pages to crawl per URL", integer, 50)
  .option("--min-chars <count>", "Shortest text chunk", integer, 200)
  .option("--max-chars <count>", "Longest text chunk", integer, 2000)
  .option("--sample-rate <hz>", "Audio sample rate", integer, 16_000)
  .option("--clip-seconds <count>", "Longest audio clip", integer, 30)
  .option("--max-bytes <count>", "Largest media file to fetch", integer, 50 * 1024 ** 2)
  .option("--per-group <count>", "Most examples from one speaker, page, repository, or file", integer)
  .option("--max-scan <count>", "Most candidates to examine (default: 20x count, at least 1000)", integer)
  .option("--validation <fraction>", "Share held out for validation", fraction, 0.1)
  .option("--test <fraction>", "Share held out for test", fraction, 0.1)
  .option("--seed <text>", "Seed for split assignment", "battuta");

async function runBuild(options: BuildOptions, ai?: Ai) {
  // Loaded on demand so search and download start quickly.
  const { build } = await import("./build/build.js");
  if (!ai && (options.labels?.length || options.keep)) ai = await createAi(await loadConfig());
  // First Ctrl-C saves what exists; a second one quits immediately.
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  print(await build(options, message => console.error(message), stop.signal, ai));
}

withOutput(program.command("build <query>")
  .description("Build a new dataset with labels, splits, provenance, and a dataset card")
  .requiredOption("-o, --output <directory>", "New directory for the dataset")
  .addOption(new Option("-t, --type <type>", "Kind of data").choices([...datasetTypes]).default("text"))
  .option("-n, --count <count>", "Examples to build", integer, 100)
  .option("--from <source>", 'Source, repeatable: a name from "battuta sources" as name[@variant][:query], hf:<dataset>[#config], or a URL', repeat, [])
  .option("--lang <code>", "Default language for sources that take one")
  .option("--classes <names>", "Comma-separated classes: searches each, balances them, and sets the label field", list)
  .option("--label <name=values>", "AI label, repeatable: sentiment=positive|negative, or summary=one sentence summary", label, [])
  .option("--keep <condition>", "AI filter: keep only examples that satisfy this")
  .option("--select <field=css>", "Scrape a field with a CSS selector, repeatable; add @attr for an attribute", selector, {})
  .option("--item <css>", "Element that holds one record, used with --select")
  .option("--follow <css>", "Only crawl links matching this selector, such as .next a")
  .option("--group-by <column>", "Keep rows sharing this column, such as speaker_id, in one split"))
  .action(async (query, { label: labels, ...options }) => runBuild({ query, labels, ...options }));

withOutput(program.command("make <request>")
  .description("Describe the dataset you want; your AI plans it and Battuta builds it")
  .option("-o, --output <directory>", "New directory for the dataset (default: data/built/<name>)")
  .option("-n, --count <count>", "Examples to build, overriding the plan", integer)
  .option("--plan", "Show the plan without building")
  .option("-y, --yes", "Build without asking"))
  .action(async (request, { plan: planOnly, yes, output, count, ...options }) => {
    const { makePlan } = await import("./ai/plan.js");
    const ai = await createAi(await loadConfig());
    const plan = await makePlan(ai, request);
    if (count) plan.count = count;
    if (planOnly) return print(plan);
    console.error(JSON.stringify(plan, null, 2));
    if (!yes) {
      if (!process.stdin.isTTY) throw new Error("Review the plan above, then run again with --yes to build it.");
      const prompt = createInterface({ input: process.stdin, output: process.stderr });
      const answer = await prompt.question("Build this? [y/N] ");
      prompt.close();
      if (!/^y(es)?$/i.test(answer.trim())) return;
    }
    await runBuild({ ...options, query: plan.query, type: plan.type, count: plan.count, from: plan.from, select: {},
      output: output ?? join("data/built", plan.name), classes: plan.classes ?? undefined, keep: plan.keep ?? undefined,
      labels: (plan.labels ?? []).map(({ name, values, instruction }) => ({ name, values: values ?? undefined, instruction: instruction ?? undefined })) }, ai);
  });

program.command("sources")
  .description("List the sources Battuta can build from")
  .action(async () => {
    const { sources } = await import("./sources/index.js");
    print(Object.fromEntries(Object.entries(sources).map(([name, { types, about, license, variant, key }]) =>
      [name, { types, about, license, ...(variant ? { variant } : {}), ...(key ? { key } : {}) }])));
  });

const aiCommand = program.command("ai").description("Connect your own AI model");
aiCommand.command("setup <provider>")
  .description(`Choose the model to use: ${Object.keys(providers).join(", ")}`)
  .option("--model <name>", "Model name")
  .option("--base-url <url>", "Address of any OpenAI-compatible server")
  .option("--key-env <name>", "Environment variable that holds the key")
  .action(async (provider, options) => {
    const config = resolveConfig({ provider, ...options });
    await saveConfig(config);
    print({ ...config, savedTo: configPath(), keyFound: config.keyEnv ? Boolean(process.env[config.keyEnv]) : "not needed" });
  });
aiCommand.command("test")
  .description("Send one short request to check the connection")
  .action(async () => {
    const ai = await createAi(await loadConfig());
    await ai.json({ system: "Reply with only JSON.", text: 'Reply with {"ok": true}' }, z.object({ ok: z.literal(true) }));
    print({ ok: true, model: ai.name });
  });

try {
  process.loadEnvFile();
} catch {
  // A .env file is optional.
}
try {
  await program.parseAsync();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
