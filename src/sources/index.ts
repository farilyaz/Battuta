import type { Candidate, DatasetType, SourceOptions } from "../types.js";
import { github, stackexchange } from "./code.js";
import { commons, linguaLibre } from "./commons.js";
import { huggingface } from "./huggingface.js";
import { arxiv, gutenberg, librivox } from "./library.js";
import { cleveland, inaturalist, met, nasa, openverse, pixabay } from "./media.js";
import { web } from "./web.js";
import { wiki } from "./wiki.js";

type Source = {
  types: DatasetType[];
  /** What it holds and which labels come with it. Shown to people and to the planner. */
  about: string;
  license: string;
  variant?: string;
  key?: string;
  /** Left out of AI plans unless the request names it. */
  manual?: boolean;
  open: (options: SourceOptions) => AsyncGenerator<Candidate>;
};
const wikiSource = (project: string, about: string): Source => ({
  types: ["text"], about, license: "CC BY-SA", variant: "language, such as en or hi", open: options => wiki(project, options),
});

export const sources: Record<string, Source> = {
  wikipedia: wikiSource("wikipedia", "Encyclopedia articles"),
  wikisource: wikiSource("wikisource", "Historical books, letters, and documents"),
  wikibooks: wikiSource("wikibooks", "Textbooks and manuals"),
  wikivoyage: wikiSource("wikivoyage", "Travel guides"),
  wikiquote: wikiSource("wikiquote", "Quotations by person or topic"),
  gutenberg: { types: ["text"], about: "Full books with author and subject labels", license: "Public domain (USA)", variant: "language, such as en", open: gutenberg },
  arxiv: { types: ["text"], about: "Paper abstracts labeled by subject category", license: "CC0 metadata", variant: "category, such as cs.CL", open: arxiv },
  stackexchange: { types: ["text", "code"], about: "Questions with accepted answers, topic tags, and scores", license: "CC BY-SA", variant: "site, such as cooking (default stackoverflow)", open: stackexchange },
  github: { types: ["code"], about: "Source files labeled by language and topic, from licensed repositories", license: "Per repository", variant: "language, such as python", key: "GITHUB_TOKEN (optional, raises the limit)", open: github },
  openverse: { types: ["image", "audio"], about: "Photos (Flickr, museums) and sounds (Freesound, Jamendo) with tags", license: "Creative Commons", open: openverse },
  commons: { types: ["image", "audio"], about: "Wikimedia Commons media with descriptions", license: "Per file", open: options => commons(options.type === "image" ? "image" : "audio", options) },
  inaturalist: { types: ["image", "audio"], about: "Wildlife labeled by species; query is a taxon name", license: "Creative Commons", open: inaturalist },
  nasa: { types: ["image"], about: "Space and aviation photos with captions and keywords", license: "Public domain", open: nasa },
  met: { types: ["image"], about: "Art labeled by object type, medium, and culture", license: "CC0", open: met },
  cleveland: { types: ["image"], about: "Art labeled by type, technique, and culture", license: "CC0", open: cleveland },
  pixabay: { types: ["image"], about: "Stock images with tags", license: "Pixabay license (unconfirmed for ML)", variant: "photo, illustration, or vector", key: "PIXABAY_API_KEY", manual: true, open: pixabay },
  librivox: { types: ["audio"], about: "Read-aloud books with title and author, no transcript", license: "Public domain", variant: "language, such as eng", open: librivox },
  lingualibre: { types: ["voice"], about: "Spoken words with transcript and speaker; query \"*\" means any word", license: "Creative Commons", variant: "three-letter language, such as hin", open: linguaLibre },
};

export const defaultSources: Record<DatasetType, string[]> = {
  text: ["wikipedia"], code: ["github"], image: ["openverse"], audio: ["openverse"], voice: ["lingualibre"],
};

/** Parses "name", "name@variant", "name:query", or "name@variant:query". */
export function parseSource(spec: string) {
  const match = /^([a-z]+)(?:@([^:]+))?(?::(.+))?$/s.exec(spec);
  return match ? { name: match[1], variant: match[2], query: match[3] } : null;
}

export function openSource(spec: string, options: SourceOptions): AsyncGenerator<Candidate> {
  if (spec.startsWith("hf:")) return huggingface(spec.slice(3), !["text", "code"].includes(options.type));
  if (/^https?:\/\//.test(spec)) {
    if (options.type !== "text" && options.type !== "code") throw new Error("Scraping a URL builds text datasets.");
    return web({ start: spec, ...options.web }, options.warn);
  }
  const parsed = parseSource(spec);
  const source = parsed && Object.hasOwn(sources, parsed.name) ? sources[parsed.name] : undefined;
  if (!parsed || !source) throw new Error(`Unknown source "${spec}". Run "battuta sources" for the list.`);
  if (!source.types.includes(options.type)) throw new Error(`${parsed.name} does not provide ${options.type} data.`);
  return source.open({ ...options, query: parsed.query ?? options.query, variant: parsed.variant });
}
