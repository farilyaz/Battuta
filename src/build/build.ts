import { mkdir, mkdtemp, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { RateLimited } from "../http.js";
import { licenseAllowed, type Policy } from "../license.js";
import { BadAnswer, type Ai } from "../ai/client.js";
import { batchSize, labelBatch, type LabelSpec } from "../ai/label.js";
import { defaultSources, openSource, parseSource } from "../sources/index.js";
import type { Candidate, DatasetType } from "../types.js";
import { fetchMedia, imageExtension, requireFfmpeg, toWavClips, wavSeconds } from "./media.js";
import { assignSplits, chunkText, fingerprint, sha256, type Split } from "./process.js";

export type BuildOptions = {
  query: string; type: DatasetType; count: number; output: string; lang?: string; from: string[];
  license?: Policy; minChars: number; maxChars: number; maxPages: number; follow?: string; item?: string; select: Record<string, string>;
  sampleRate: number; clipSeconds: number; maxBytes: number; perGroup?: number; groupBy?: string; maxScan?: number;
  classes?: string[]; labels?: LabelSpec[]; keep?: string;
  validation: number; test: number; seed: string;
};
type Example = { fields: Record<string, unknown>; candidate: Candidate; file?: string; labeled?: boolean };

const exists = (path: string) => stat(path).then(() => true, () => false);

type Opened = { stream: AsyncGenerator<Candidate>; done: boolean; label?: string };

/** One stream per source, or per source and class. */
function openAll(options: BuildOptions, policy: Policy, warn: (message: string) => void): Opened[] {
  const names = options.from.length ? options.from : defaultSources[options.type];
  const queries: { query: string; label?: string }[] = options.classes?.length
    ? options.classes.map(label => ({ query: label, label })) : [{ query: options.query }];
  return queries.flatMap(({ query, label }) => names.map(name => {
    if (label && /^(https?:|hf:)|:/.test(name)) throw new Error("--classes searches each class by name, so --from cannot hold a URL, dataset, or its own query.");
    return { label, done: false, stream: openSource(name, { query, lang: options.lang, type: options.type, policy, perGroup: options.perGroup,
      web: { maxPages: options.maxPages, follow: options.follow, item: options.item, select: options.select }, warn }) };
  }));
}

/** Round-robins sources so one large source does not crowd out the others. */
async function* interleave(streams: Opened[], failed: (error: unknown) => void) {
  while (streams.some(stream => !stream.done)) {
    for (const opened of streams) {
      if (opened.done) continue;
      try {
        const next = await opened.stream.next();
        if (next.done) opened.done = true;
        else yield { opened, candidate: next.value };
      } catch (error) {
        opened.done = true;
        failed(error);
      }
    }
  }
}

export async function build(options: BuildOptions, warn: (message: string) => void,
  signal?: AbortSignal, ai?: Ai) {
  if (options.validation < 0 || options.test < 0 || options.validation + options.test >= 1) {
    throw new Error("--validation and --test must be 0 or more and add up to less than 1.");
  }
  if (options.item && !Object.keys(options.select).length) throw new Error("--item needs at least one --select.");
  const destination = resolve(options.output);
  if (await exists(destination)) throw new Error(`${options.output} already exists. Choose a new directory.`);
  // Articles are long, so without a cap the first few would fill the whole dataset.
  const named = (options.from.length ? options.from : defaultSources[options.type]).map(spec => parseSource(spec)?.name ?? "");
  if (options.type === "text" && named.some(name => name.startsWith("wiki") || name === "gutenberg")) {
    options.perGroup ??= Math.max(1, Math.ceil(options.count / 20));
  }
  const policy = options.license ?? "open";
  const labels = options.labels ?? [];
  const useAi = labels.length > 0 || Boolean(options.keep);
  if (useAi && !ai) throw new Error("Labels and --keep need an AI model.");
  const streams = openAll(options, policy, warn);
  const classQuota = options.classes?.length ? Math.ceil(options.count / options.classes.length) : 0;
  const isAudio = options.type === "voice" || options.type === "audio";
  if (isAudio) await requireFfmpeg();

  await mkdir(dirname(destination), { recursive: true });
  const staging = await mkdtemp(join(dirname(destination), ".battuta-"));
  const pool = join(staging, "pool");
  await mkdir(pool);
  const examples: Example[] = [];
  const seen = new Set<string>();
  const perGroup = new Map<string, number>();
  const dropped: Record<string, number> = {};
  const drop = (reason: string) => { dropped[reason] = (dropped[reason] ?? 0) + 1; };

  const inClass = (label: unknown) => examples.reduce((total, example) => total + Number(example.fields.label === label), 0);
  const full = (candidate: Candidate) => examples.length >= options.count || (classQuota > 0 && inClass(candidate.fields.label) >= classQuota);

  const keep = (example: Example, key: string): boolean => {
    if (seen.has(key)) { drop("duplicate"); return false; }
    const group = example.candidate.group;
    const used = perGroup.get(group) ?? 0;
    if (options.perGroup && used >= options.perGroup) { drop("per-group limit"); return false; }
    seen.add(key);
    perGroup.set(group, used + 1);
    examples.push(example);
    return true;
  };

  const addMedia = async (candidate: Candidate) => {
    if (options.perGroup && (perGroup.get(candidate.group) ?? 0) >= options.perGroup) return drop("per-group limit");
    const data = await fetchMedia(candidate.mediaUrl!, options.maxBytes);
    const hash = sha256(data);
    if (seen.has(hash)) return drop("duplicate");
    seen.add(hash);
    const name = hash.slice(0, 16);
    if (!isAudio) {
      const extension = imageExtension(data);
      if (!extension) return drop("unreadable image");
      const file = `${name}.${extension}`;
      if (keep({ fields: { ...candidate.fields }, candidate, file }, file)) await writeFile(join(pool, file), data);
      return;
    }
    const clips = await toWavClips(data, pool, name, options);
    // A transcript describes the whole recording, so it cannot label one slice of it.
    const usable = !(options.type === "voice" && clips.length > 1);
    if (!usable) drop("longer than clip length");
    for (const file of clips) {
      const path = join(pool, file);
      const seconds = wavSeconds(await readFile(path));
      const kept = usable && !full(candidate) && (seconds >= 0.1 || (drop("too short"), false)) &&
        keep({ fields: { ...candidate.fields, seconds }, candidate, file }, file);
      if (!kept) await unlink(path);
    }
  };

  const addText = (candidate: Candidate) => {
    const { text, ...rest } = candidate.fields;
    // Tabular and selector-based rows are kept whole; only prose is chunked.
    if (candidate.whole || typeof text !== "string") { keep({ fields: candidate.fields, candidate }, fingerprint(candidate.fields)); return; }
    for (const chunk of chunkText(text, options.maxChars)) {
      if (full(candidate)) return;
      if (chunk.length < options.minChars) drop("too short");
      else keep({ fields: { ...rest, text: chunk }, candidate }, fingerprint({ text: chunk }));
    }
  };

  // Asks the model about waiting examples, dropping those it rejects or cannot answer for.
  const labelWaiting = async (atLeast: number) => {
    if (!useAi) return;
    for (;;) {
      const waiting = examples.filter(example => !example.labeled);
      if (!waiting.length || waiting.length < atLeast) return;
      const batch = waiting.slice(0, options.type === "image" ? 1 : batchSize);
      const image = options.type === "image" ? await readFile(join(pool, batch[0].file!)) : null;
      const extension = image ? imageExtension(image)! : "jpg";
      let results: Awaited<ReturnType<typeof labelBatch>>;
      try {
        results = await labelBatch(ai!, batch.map(example => example.fields), labels, options.keep, image
          ? { mime: `image/${extension === "jpg" ? "jpeg" : extension as "png" | "webp"}`, data: image.toString("base64") } : undefined);
      } catch (error) {
        if (!(error instanceof BadAnswer)) throw error;
        warn(`The model gave no usable answer for ${batch.length} examples: ${error.message.slice(0, 200)}`);
        results = batch.map(() => ({ rejected: "no usable AI answer" }));
      }
      for (const [index, example] of batch.entries()) {
        const result = results[index];
        if ("labels" in result) {
          example.labeled = true;
          for (const [name, value] of Object.entries(result.labels)) example.fields[name in example.fields ? `ai_${name}` : name] = value;
        } else {
          drop(result.rejected);
          examples.splice(examples.indexOf(example), 1);
          perGroup.set(example.candidate.group, (perGroup.get(example.candidate.group) ?? 1) - 1);
        }
      }
    }
  };

  const failures: unknown[] = [];
  let aiFailure: unknown;
  try {
    let scanned = 0;
    let reported = 0;
    const maxScan = options.maxScan ?? Math.max(1000, options.count * 20);
    for await (const { opened, candidate } of interleave(streams, error => {
      failures.push(error);
      warn(error instanceof Error ? error.message : String(error));
    })) {
      if (signal?.aborted) { warn("Stopping early and saving what was built."); break; }
      if (++scanned > maxScan) { warn(`Stopped after scanning ${maxScan} candidates. Raise --max-scan to look further.`); break; }
      if (options.groupBy) {
        const value = candidate.fields[options.groupBy];
        if (value === undefined || value === null) throw new Error(`--group-by column "${options.groupBy}" is missing. Columns: ${Object.keys(candidate.fields).join(", ")}`);
        candidate.group = `${options.groupBy}:${JSON.stringify(value)}`;
      }
      if (opened.label) {
        if ("label" in candidate.fields) candidate.fields.source_label = candidate.fields.label;
        candidate.fields.label = opened.label;
        if (full(candidate)) {
          // Settle this class before giving up on it: the model may still reject some.
          try { await labelWaiting(1); } catch (error) { aiFailure = error; break; }
          if (full(candidate)) { opened.done = true; continue; }
        }
      }
      const recordedOnly = candidate.explicit && !options.license;
      if (!recordedOnly && !licenseAllowed(candidate.license, policy)) { drop("license"); continue; }
      if (candidate.mediaUrl) {
        try { await addMedia(candidate); }
        catch (error) {
          if (error instanceof RateLimited) { warn(error.message); opened.done = true; failures.push(error); continue; }
          drop("media error");
          warn(`Skipped ${candidate.source}: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
        }
      } else addText(candidate);
      try {
        await labelWaiting(examples.length >= options.count ? 1 : batchSize);
      } catch (error) { aiFailure = error; break; }
      if (examples.length >= options.count) break;
      if (examples.length >= reported + 50) { reported = examples.length; warn(`${reported}/${options.count} examples`); }
    }
    if (!aiFailure) await labelWaiting(1).catch(error => { aiFailure = error; });
    if (aiFailure) {
      // Keep finished work, but never ship rows that skipped the requested labels or filter.
      const unlabeled = examples.filter(example => !example.labeled);
      for (const example of unlabeled) { drop("AI unavailable"); examples.splice(examples.indexOf(example), 1); }
      if (!examples.length) throw aiFailure;
      warn(`The AI stopped working, so ${unlabeled.length} unlabeled examples were left out: ${aiFailure instanceof Error ? aiFailure.message : aiFailure}`);
    }
    if (!examples.length && failures.length) throw failures[0];
    if (!examples.length) throw new Error(`No usable examples found. Dropped: ${JSON.stringify(dropped)}`);

    const splitOf = assignSplits(examples.map(example => example.candidate.group), options, options.seed);
    const rows: Record<Split, Record<string, unknown>[]> = { train: [], validation: [], test: [] };
    for (const { fields, candidate, file } of examples) {
      const split = splitOf.get(candidate.group)!;
      if (file) {
        await mkdir(join(staging, "data", split), { recursive: true });
        await rename(join(pool, file), join(staging, "data", split, file));
      }
      rows[split].push({ ...(file ? { file_name: file } : {}), ...fields,
        // Never overwrite a source column that happens to share a provenance name.
        ...Object.fromEntries(Object.entries({ source: candidate.source, license: candidate.license, attribution: candidate.attribution })
          .map(([key, value]) => [Object.hasOwn(fields, key) ? `_${key}` : key, value])) });
    }
    await rm(pool, { recursive: true });
    const media = options.type !== "text" && options.type !== "code";
    await mkdir(join(staging, "data"), { recursive: true });
    const filled = (Object.keys(rows) as Split[]).filter(split => rows[split].length);
    for (const split of filled) {
      await writeFile(join(staging, "data", media ? `${split}/metadata.jsonl` : `${split}.jsonl`),
        rows[split].map(row => JSON.stringify(row)).join("\n") + "\n");
    }
    for (const split of ["validation", "test"] as const) {
      if (options[split] > 0 && !rows[split].length) warn(`The ${split} split is empty: too few independent sources to fill it without leakage.`);
    }
    if (examples.length < options.count) warn(`Built ${examples.length} of ${options.count} requested examples.`);

    const tally = (key: "license") => examples.reduce<Record<string, number>>((all, { candidate }) => {
      const value = candidate[key] ?? "unknown";
      return { ...all, [value]: (all[value] ?? 0) + 1 };
    }, {});
    const licenses = tally("license");
    const manifest = {
      name: basename(destination), type: options.type, query: options.query, builtAt: new Date().toISOString(),
      options: { ...options, output: undefined }, examples: examples.length,
      splits: Object.fromEntries(filled.map(split => [split, rows[split].length])),
      groups: new Set(examples.map(example => example.candidate.group)).size, licenses, dropped,
      ...(useAi ? { ai: { model: ai!.name, calls: ai!.calls(), labels, keep: options.keep } } : {}),
      labelCounts: countLabels(examples, [options.classes?.length ? "label" : "", ...labels.filter(label => label.values).map(label => label.name)].filter(Boolean)),
    };
    await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    await writeFile(join(staging, "README.md"), card(manifest, filled, media));
    await rename(staging, destination);
    return { path: destination, ...manifest, options: undefined, preview: rows[filled[0]][0] };
  } finally {
    for (const { stream } of streams) await stream.return(undefined).catch(() => {});
    await rm(staging, { recursive: true, force: true });
  }
}

/** How many examples carry each value, so an unbalanced dataset is visible at once. */
function countLabels(examples: Example[], names: string[]) {
  return Object.fromEntries(names.map(name => [name, examples.reduce<Record<string, number>>((counts, { fields }) => {
    const value = String(fields[`ai_${name}`] ?? fields[name]);
    return { ...counts, [value]: (counts[value] ?? 0) + 1 };
  }, {})]));
}

type Manifest = { name: string; type: DatasetType; query: string; builtAt: string; examples: number; groups: number;
  licenses: Record<string, number>; dropped: Record<string, number>; labelCounts: Record<string, Record<string, number>>;
  ai?: { model: string; labels: LabelSpec[]; keep?: string } };

function card(manifest: Manifest, splits: Split[], media: boolean): string {
  const list = (counts: Record<string, number>) => Object.entries(counts).map(([key, value]) => `- ${key}: ${value}`).join("\n") || "- none";
  return `---
configs:
- config_name: default
  data_files:
${splits.map(split => `  - split: ${split}\n    path: data/${media ? `${split}/**` : `${split}.jsonl`}`).join("\n")}
---

# ${manifest.name}

${manifest.examples} ${manifest.type} examples for "${manifest.query}", from ${manifest.groups} independent sources, built ${manifest.builtAt}.

Each row records its source, license, and attribution. Splits never share a source${manifest.type === "voice" ? " speaker" : ""}.

${Object.entries(manifest.labelCounts).map(([name, counts]) => `## Label: ${name}\n\n${list(counts)}\n\n`).join("")}${manifest.ai ? `## AI annotation

Produced by ${manifest.ai.model}, not checked by a person.

${manifest.ai.labels.map(label => `- ${label.name}: ${label.values ? label.values.join(", ") : label.instruction}`).join("\n")}${manifest.ai.keep ? `\n- Kept only: ${manifest.ai.keep}` : ""}

` : ""}## Licenses

${list(manifest.licenses)}

Licenses are as reported by each source. Share-alike and attribution terms apply to the rows that carry them.

## Dropped candidates

${list(manifest.dropped)}

## Load

\`\`\`python
from datasets import load_dataset
dataset = load_dataset("${media ? (manifest.type === "image" ? "imagefolder" : "audiofolder") : "json"}", ${media
    ? `data_dir="${manifest.name}/data"` : `data_files={${splits.map(split => `"${split}": "${manifest.name}/data/${split}.jsonl"`).join(", ")}}`})
\`\`\`
`;
}
