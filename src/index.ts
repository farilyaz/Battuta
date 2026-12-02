#!/usr/bin/env node
import { Command, InvalidArgumentError } from "commander";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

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

const program = new Command().name("battuta").description("Find and download public datasets");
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

try {
  await program.parseAsync();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
