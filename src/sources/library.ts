import { load } from "cheerio";
import { z } from "zod";
import { get, getJson, readLimited } from "../http.js";
import type { Candidate, SourceOptions } from "../types.js";
import { ccLabel } from "./web.js";

const books = z.object({ next: z.string().nullable(), results: z.array(z.object({
  id: z.number(), title: z.string(), authors: z.array(z.object({ name: z.string() })), subjects: z.array(z.string()),
  languages: z.array(z.string()), copyright: z.boolean().nullable(),
})) });

/** Removes the Project Gutenberg header and footer, and joins hard-wrapped lines into paragraphs. */
export function cleanBook(raw: string): string {
  const text = raw.replace(/\r\n?/g, "\n");
  const start = /^\*\*\* ?START OF .*$/m.exec(text);
  const end = /^\*\*\* ?END OF .*$/m.exec(text);
  return text.slice(start ? start.index + start[0].length : 0, end?.index)
    .split(/\n\s*\n/).map(paragraph => paragraph.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/** Public domain books from Project Gutenberg's robot mirror. The variant is a two-letter language. */
export async function* gutenberg({ query, variant }: SourceOptions): AsyncGenerator<Candidate> {
  let next: string | null = `https://gutendex.com/books/?${new URLSearchParams({ search: query, copyright: "false", ...(variant ? { languages: variant } : {}) })}`;
  while (next && new URL(next).host === "gutendex.com") {
    const page: z.infer<typeof books> = books.parse(await getJson(next, { timeout: 60_000 }));
    for (const book of page.results) {
      if (book.copyright !== false) continue;
      const response = await get(`https://gutenberg.pglaf.org/cache/epub/${book.id}/pg${book.id}.txt`, { delay: 2000, timeout: 60_000 });
      if (!response.ok) { await response.body?.cancel(); continue; }
      const text = cleanBook((await readLimited(response, 20 * 1024 ** 2)).toString("utf8"));
      yield { fields: { title: book.title, author: book.authors.map(author => author.name).join("; "), subjects: book.subjects,
        language: book.languages.join(", "), text }, source: `https://www.gutenberg.org/ebooks/${book.id}`,
        license: "Public domain (USA)", attribution: "Project Gutenberg", group: `gutenberg:${book.id}` };
    }
    next = page.next;
  }
}

/** Paper abstracts labeled with subject categories. arXiv metadata is CC0. The variant is a category, such as cs.CL. */
export async function* arxiv({ query, variant }: SourceOptions): AsyncGenerator<Candidate> {
  const clean = (text: string) => text.replace(/\s+/g, " ").trim();
  const search = [query === "*" ? "" : `all:"${query.replace(/"/g, "")}"`, variant ? `cat:${variant}` : ""].filter(Boolean).join(" AND ");
  for (let start = 0; ; start += 100) {
    const response = await get(`https://export.arxiv.org/api/query?${new URLSearchParams({
      search_query: search, start: String(start), max_results: "100" })}`, { delay: 3000, timeout: 60_000 });
    if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status} from arXiv`); }
    const $ = load((await readLimited(response, 20 * 1024 ** 2)).toString("utf8"), { xml: true });
    const entries = $("entry").toArray();
    for (const entry of entries) {
      const $entry = $(entry);
      const id = $entry.children("id").text().trim().replace(/^http:/, "https:");
      const categories = $entry.children("category").toArray().map(node => $(node).attr("term")).filter(Boolean);
      yield { fields: { title: clean($entry.children("title").text()), text: clean($entry.children("summary").text()),
        label: $entry.children("arxiv\\:primary_category").attr("term") ?? categories[0] ?? null, categories },
        whole: true, source: id, license: "CC0", group: id,
        attribution: $entry.find("author > name").toArray().map(node => $(node).text()).join(", ") };
    }
    if (entries.length < 100) return;
  }
}

const archiveSearch = z.object({ response: z.object({ numFound: z.number(), docs: z.array(z.object({
  identifier: z.string(), title: z.string(), creator: z.union([z.string(), z.array(z.string())]).optional(),
  language: z.union([z.string(), z.array(z.string())]).optional(), licenseurl: z.string().optional(),
})) }) });
const archiveFiles = z.object({ result: z.array(z.object({ name: z.string(), format: z.string().optional(), title: z.string().optional(), length: z.string().optional(), size: z.string().optional() })) });

/** Read-aloud public domain books from LibriVox, through the Internet Archive. */
export async function* librivox({ query, variant, lang, perGroup = 2 }: SourceOptions): AsyncGenerator<Candidate> {
  const language = variant ?? lang;
  const terms = [query === "*" ? "" : `(${query.replace(/[^\p{L}\p{N} ]/gu, " ")})`, "collection:librivoxaudio", language ? `language:${language.replace(/\W/g, "")}` : ""];
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({ q: terms.filter(Boolean).join(" AND "), rows: "50", page: String(page), output: "json" });
    for (const field of ["identifier", "title", "creator", "language", "licenseurl"]) params.append("fl[]", field);
    const { docs } = archiveSearch.parse(await getJson(`https://archive.org/advancedsearch.php?${params}`)).response;
    for (const doc of docs) {
      const { result } = archiveFiles.parse(await getJson(`https://archive.org/metadata/${doc.identifier}/files`));
      const tracks = result.filter(file => /64Kbps MP3|VBR MP3/.test(file.format ?? "") && Number(file.size ?? 0) < 40 * 1024 ** 2);
      const unique = [...new Map(tracks.map(track => [track.name.replace(/_64kb(?=\.mp3$)/, ""), track])).values()];
      for (const track of unique.slice(0, perGroup)) {
        yield { fields: { text: track.title ?? doc.title, book: doc.title, author: [doc.creator ?? []].flat().join("; "), language: [doc.language ?? []].flat().join(", ") },
          source: `https://archive.org/details/${doc.identifier}`, license: ccLabel(doc.licenseurl ?? null),
          attribution: "LibriVox", group: doc.identifier,
          mediaUrl: `https://archive.org/download/${doc.identifier}/${track.name.split("/").map(encodeURIComponent).join("/")}` };
      }
    }
    if (docs.length < 50) return;
  }
}
