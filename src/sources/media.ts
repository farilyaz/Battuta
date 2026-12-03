import { z } from "zod";
import { getJson } from "../http.js";
import type { Candidate, SourceOptions } from "../types.js";
import { htmlText } from "./web.js";

const openversePage = z.object({ page_count: z.number(), results: z.array(z.object({
  id: z.string(), title: z.string().nullable(), foreign_landing_url: z.string(), url: z.string(), creator: z.string().nullable(),
  license: z.string(), license_version: z.string().nullable(), attribution: z.string().nullable(),
  tags: z.array(z.object({ name: z.string() })).nullable(),
})) });

/** Openly licensed images (Flickr, museums, ...) or audio (Freesound, Jamendo, ...) with tags. */
export async function* openverse({ query, type, policy }: SourceOptions): AsyncGenerator<Candidate> {
  const kind = type === "image" ? "images" : "audio";
  const licenses = { permissive: "cc0,pdm,by", open: "cc0,pdm,by,by-sa", any: "" }[policy];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const result = openversePage.parse(await getJson(`https://api.openverse.org/v1/${kind}/?${new URLSearchParams({
      q: query, page: String(page), page_size: "20", ...(licenses ? { license: licenses } : {}) })}`, { delay: 1000 }));
    pages = result.page_count;
    for (const item of result.results) {
      const version = item.license_version ?? "";
      yield { fields: { text: item.title ?? "", tags: [...new Set((item.tags ?? []).map(tag => tag.name))] },
        source: item.foreign_landing_url, mediaUrl: item.url, group: item.foreign_landing_url,
        license: /^(cc0|pdm)$/.test(item.license) ? `${item.license}-1.0` : `cc-${item.license}-${version}`,
        attribution: item.attribution ?? item.creator };
    }
  }
}

const observations = z.object({ total_results: z.number(), results: z.array(z.object({
  id: z.number(), uri: z.string(), user: z.object({ login: z.string() }),
  taxon: z.object({ name: z.string(), preferred_common_name: z.string().optional(), iconic_taxon_name: z.string().nullish(), rank: z.string() }).nullish(),
  photos: z.array(z.object({ url: z.string(), license_code: z.string().nullable(), attribution: z.string() })).default([]),
  sounds: z.array(z.object({ file_url: z.string().nullish(), license_code: z.string().nullable(), attribution: z.string() })).default([]),
})) });

/** Community-verified wildlife photos or sounds, labeled by species. */
export async function* inaturalist({ query, type, policy }: SourceOptions): AsyncGenerator<Candidate> {
  const image = type === "image";
  const licenses = policy === "open" ? "cc0,cc-by,cc-by-sa" : policy === "permissive" ? "cc0,cc-by" : "";
  for (let page = 1; page <= 50; page++) {
    const { results, total_results } = observations.parse(await getJson(`https://api.inaturalist.org/v1/observations?${new URLSearchParams({
      ...(query === "*" ? {} : { taxon_name: query }), quality_grade: "research", per_page: "100", page: String(page), order_by: "votes",
      [image ? "photos" : "sounds"]: "true", ...(licenses ? { [image ? "photo_license" : "sound_license"]: licenses } : {}) })}`, { delay: 1000 }));
    for (const item of results) {
      const media = image ? item.photos[0] : item.sounds[0];
      const url = image ? item.photos[0]?.url.replace("/square.", "/medium.") : item.sounds[0]?.file_url;
      if (!media || !url || !item.taxon) continue;
      yield { fields: { label: item.taxon.name, common_name: item.taxon.preferred_common_name ?? null, group_name: item.taxon.iconic_taxon_name ?? null },
        source: item.uri, mediaUrl: url, license: media.license_code, attribution: media.attribution || item.user.login,
        // One observer often photographs the same animal repeatedly.
        group: `observer:${item.user.login}` };
    }
    if (page * 100 >= total_results) return;
  }
}

const nasaPage = z.object({ collection: z.object({
  items: z.array(z.object({
    data: z.array(z.object({ nasa_id: z.string(), title: z.string(), description: z.string().optional(), keywords: z.array(z.string()).optional(),
      secondary_creator: z.string().optional(), photographer: z.string().optional() })).min(1),
    links: z.array(z.object({ href: z.string(), render: z.string().optional() })).optional(),
  })),
  links: z.array(z.object({ rel: z.string() })).optional(),
}) });

/** NASA photographs with captions and keywords, skipping items that mention other rights holders. */
export async function* nasa({ query }: SourceOptions): AsyncGenerator<Candidate> {
  for (let page = 1; page <= 100; page++) {
    const { items, links } = nasaPage.parse(await getJson(`https://images-api.nasa.gov/search?${new URLSearchParams({
      q: query, media_type: "image", page: String(page) })}`)).collection;
    for (const { data: [item], links: media } of items) {
      const image = media?.find(link => link.href.includes("~medium.")) ?? media?.find(link => link.render === "image");
      if (!image || /©|copyright|\bESA\b|\(c\)/i.test(`${item.description ?? ""} ${item.secondary_creator ?? ""}`)) continue;
      yield { fields: { text: item.title, description: htmlText(item.description ?? ""), tags: item.keywords ?? [] },
        source: `https://images.nasa.gov/details/${encodeURIComponent(item.nasa_id)}`, mediaUrl: image.href.replace(/^http:/, "https:").replace(/ /g, "%20"),
        license: "Public domain (NASA)", attribution: item.secondary_creator ?? item.photographer ?? "NASA", group: item.nasa_id };
    }
    if (!links?.some(link => link.rel === "next")) return;
  }
}

const metIds = z.object({ objectIDs: z.array(z.number()).nullable() });
const metObject = z.object({ isPublicDomain: z.boolean(), primaryImageSmall: z.string(), title: z.string(), objectURL: z.string(),
  department: z.string(), objectName: z.string(), medium: z.string(), culture: z.string(), classification: z.string(),
  artistDisplayName: z.string(), tags: z.array(z.object({ term: z.string() })).nullish() });

/** Public domain art from The Met, labeled by object type, medium, and culture. */
export async function* met({ query }: SourceOptions): AsyncGenerator<Candidate> {
  const base = "https://collectionapi.metmuseum.org/public/collection";
  const { objectIDs } = metIds.parse(await getJson(`${base}/v1.1/search?${new URLSearchParams({ hasImages: "true", q: query })}`));
  for (const id of objectIDs ?? []) {
    const parsed = metObject.safeParse(await getJson(`${base}/v1/objects/${id}`).catch(error => {
      if (/HTTP 404/.test(String(error))) return null; // Search lists some withdrawn objects.
      throw error;
    }));
    if (!parsed.success || !parsed.data.isPublicDomain || !parsed.data.primaryImageSmall) continue;
    const item = parsed.data;
    yield { fields: { text: item.title, label: item.objectName, classification: item.classification, department: item.department,
      medium: item.medium, culture: item.culture, tags: (item.tags ?? []).map(tag => tag.term) },
      source: item.objectURL, mediaUrl: encodeURI(decodeURI(item.primaryImageSmall)), license: "CC0",
      attribution: item.artistDisplayName || "The Metropolitan Museum of Art", group: String(id) };
  }
}

const cleveland_ = z.object({ info: z.object({ total: z.number() }), data: z.array(z.object({
  id: z.number(), title: z.string(), type: z.string().nullish(), department: z.string().nullish(), technique: z.string().nullish(),
  culture: z.array(z.string()).nullish(), url: z.string(), share_license_status: z.string(),
  images: z.object({ web: z.object({ url: z.string() }).nullish() }).nullish(),
  creators: z.array(z.object({ description: z.string().nullish() })).nullish(),
})) });

/** CC0 art from the Cleveland Museum of Art, labeled by type, technique, and culture. */
export async function* cleveland({ query }: SourceOptions): AsyncGenerator<Candidate> {
  for (let skip = 0, total = 1; skip < total; skip += 100) {
    const page = cleveland_.parse(await getJson(`https://openaccess-api.clevelandart.org/api/artworks/?${new URLSearchParams({
      q: query, has_image: "1", cc0: "1", limit: "100", skip: String(skip), fields: "id,title,type,department,technique,culture,url,share_license_status,images,creators" })}`));
    total = page.info.total;
    for (const item of page.data) {
      if (item.share_license_status !== "CC0" || !item.images?.web?.url) continue;
      yield { fields: { text: item.title, label: item.type ?? null, department: item.department ?? null, medium: item.technique ?? null, culture: item.culture ?? [] },
        source: item.url, mediaUrl: item.images.web.url, license: "CC0", group: String(item.id),
        attribution: item.creators?.[0]?.description ?? "Cleveland Museum of Art" };
    }
  }
}

const pixabayPage = z.object({ totalHits: z.number(), hits: z.array(z.object({
  id: z.number(), pageURL: z.string(), tags: z.string(), type: z.string(), webformatURL: z.string(), user: z.string() })) });

/** Pixabay images with tags. Needs the user's own key, and its license has not been confirmed for ML datasets. */
export async function* pixabay({ query, variant, warn }: SourceOptions): AsyncGenerator<Candidate> {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) throw new Error("Pixabay needs your own free key in PIXABAY_API_KEY: https://pixabay.com/api/docs/");
  warn("Pixabay: check that its terms allow your use. Its API forbids systematic mass downloads.");
  for (let page = 1; page <= 3; page++) {
    const { hits, totalHits } = pixabayPage.parse(await getJson(`https://pixabay.com/api/?${new URLSearchParams({
      key, q: query, per_page: "200", page: String(page), safesearch: "true", image_type: variant ?? "all" })}`, { delay: 1000 }));
    for (const hit of hits) {
      yield { fields: { text: hit.tags, tags: hit.tags.split(",").map(tag => tag.trim()).filter(Boolean), kind: hit.type }, source: hit.pageURL,
        mediaUrl: hit.webformatURL, license: "Pixabay Content License", attribution: hit.user, group: String(hit.id), explicit: true };
    }
    if (page * 200 >= totalHits) return;
  }
}
