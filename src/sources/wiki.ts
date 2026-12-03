import { z } from "zod";
import { getJson } from "../http.js";
import type { Candidate, SourceOptions } from "../types.js";

const searchSchema = z.object({
  continue: z.object({ sroffset: z.number() }).partial().optional(),
  query: z.object({ search: z.array(z.object({ pageid: z.number(), title: z.string() })) }).optional(),
});
const pageSchema = z.object({
  query: z.object({ pages: z.array(z.object({
    title: z.string(), extract: z.string().optional(), canonicalurl: z.string().optional(), lastrevid: z.number().optional(),
  })) }),
});

/** Articles from any Wikimedia text project. */
export async function* wiki(project: string, { query, variant, lang: preferred }: SourceOptions): AsyncGenerator<Candidate> {
  const lang = variant ?? preferred ?? "en";
  if (!/^[a-z]{2,3}(-[a-z]+)*$/.test(lang)) throw new Error("Wikimedia text sources need a language code such as en or hi.");
  const api = (params: Record<string, string>) => getJson(
    `https://${lang}.${project}.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params })}`);
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const result: z.infer<typeof searchSchema> = searchSchema.parse(await api({
      list: "search", srsearch: query, srlimit: "20", sroffset: String(offset) }));
    for (const hit of result.query?.search ?? []) {
      const [page] = pageSchema.parse(await api({
        pageids: String(hit.pageid), prop: "extracts|info", explaintext: "1", exlimit: "1", inprop: "url",
      })).query.pages;
      if (!page?.extract) continue;
      const url = page.canonicalurl ?? `https://${lang}.${project}.org/?curid=${hit.pageid}`;
      yield {
        fields: { title: page.title, text: cleanExtract(page.extract) },
        source: page.lastrevid ? `https://${lang}.${project}.org/w/index.php?oldid=${page.lastrevid}` : url,
        license: "CC BY-SA 4.0",
        attribution: `${project[0].toUpperCase()}${project.slice(1)} contributors`,
        group: url,
      };
    }
    offset = result.continue?.sroffset;
  }
}

/** Removes headings and link-list sections (References, See also, ...) that are noise for training. */
export function cleanExtract(text: string): string {
  const kept: string[] = [];
  let skip = false;
  for (const line of text.split("\n")) {
    const heading = /^==([^=].*?)==$/.exec(line.trim());
    if (heading) skip = /^(references|see also|external links|further reading|notes|bibliography|sources|citations)$/i.test(heading[1].trim());
    else if (!skip && !/^=+.*=+$/.test(line.trim())) kept.push(line);
  }
  return kept.join("\n").trim();
}
