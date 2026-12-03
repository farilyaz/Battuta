import { load } from "cheerio";
import { z } from "zod";
import { getJson } from "../http.js";
import type { Candidate, SourceOptions } from "../types.js";

const meta = z.object({ value: z.union([z.string(), z.number()]) }).optional();
const schema = z.object({
  continue: z.record(z.union([z.string(), z.number()])).optional(),
  query: z.object({ pages: z.array(z.object({
    title: z.string(), index: z.number().optional(),
    imageinfo: z.array(z.object({
      url: z.string(), thumburl: z.string().optional(), mime: z.string(), descriptionurl: z.string(),
      extmetadata: z.object({ LicenseShortName: meta, Artist: meta, ImageDescription: meta }).partial().optional(),
    })).optional(),
  })) }).optional(),
});
const plain = (value: unknown) => load(String(value ?? "")).text().replace(/\s+/g, " ").trim();

/** Lingua Libre files are named "LL-Q1568 (hin)-Speaker-transcript.wav". */
export function parseLinguaLibre(title: string, artist: string) {
  const match = /^(?:File:)?LL-Q\d+ \(([a-z]{3})\)-(.+)\.\w+$/.exec(title);
  if (!match) return null;
  const named = /Speaker:\s*(.*?)\s*(?:Recorder:|$)/.exec(artist)?.[1];
  // Names can contain hyphens, so prefer the speaker given in the metadata.
  const known = named && match[2].startsWith(`${named}-`) ? named : undefined;
  const speaker = known ?? match[2].split("-")[0];
  // A trailing "(...)" is a disambiguation note, not spoken.
  const transcript = match[2].slice(speaker.length + 1).replace(/\s*\([^()]*\)$/, "").trim();
  return transcript ? { language: match[1], speaker, transcript } : null;
}

async function* files(search: string, image: boolean) {
  let cursor: Record<string, string> = {};
  for (;;) {
    const params = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", generator: "search", gsrnamespace: "6", gsrlimit: "50",
      gsrsearch: search, prop: "imageinfo", iiprop: "url|mime|extmetadata",
      iiextmetadatafilter: "LicenseShortName|Artist|ImageDescription",
      ...(image ? { iiurlwidth: "1024" } : {}), ...cursor,
    });
    const page = schema.parse(await getJson(`https://commons.wikimedia.org/w/api.php?${params}`));
    for (const file of (page.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
      const info = file.imageinfo?.[0];
      if (info) yield { title: file.title, info, artist: plain(info.extmetadata?.Artist?.value) };
    }
    if (!page.continue) return;
    cursor = Object.fromEntries(Object.entries(page.continue).map(([key, value]) => [key, String(value)]));
  }
}

const isMime = (type: "audio" | "image") => (mime: string) =>
  type === "image" ? /^image\/(jpeg|png|webp)$/.test(mime) : /^audio\//.test(mime) || mime === "application/ogg";

export async function* commons(type: "audio" | "image", { query }: SourceOptions): AsyncGenerator<Candidate> {
  for await (const { title, info, artist } of files(`${query} filetype:${type === "image" ? "bitmap" : "audio"}`, type === "image")) {
    if (!isMime(type)(info.mime)) continue;
    yield {
      fields: { text: plain(info.extmetadata?.ImageDescription?.value) || title.replace(/^File:|\.\w+$/g, "") },
      source: info.descriptionurl,
      license: plain(info.extmetadata?.LicenseShortName?.value) || null,
      attribution: artist || null,
      group: info.descriptionurl,
      mediaUrl: type === "image" ? info.thumburl ?? info.url : info.url,
    };
  }
}

export async function* linguaLibre({ query, variant, lang: preferred }: SourceOptions): AsyncGenerator<Candidate> {
  const lang = variant ?? preferred ?? "eng";
  if (!/^[a-z]{3}$/.test(lang)) throw new Error("Voice needs a three-letter language code, such as --lang eng or --lang hin.");
  const term = query === "*" ? "" : ` ${query}`;
  for await (const { title, info, artist } of files(`filetype:audio incategory:"Lingua Libre pronunciation-${lang}"${term}`, false)) {
    const parsed = parseLinguaLibre(title, artist);
    if (!parsed || parsed.language !== lang) continue;
    const { transcript, ...rest } = parsed;
    yield {
      fields: { text: transcript, ...rest },
      source: info.descriptionurl,
      license: plain(info.extmetadata?.LicenseShortName?.value) || null,
      attribution: artist || null,
      group: `speaker:${parsed.speaker}`,
      mediaUrl: info.url,
    };
  }
}
