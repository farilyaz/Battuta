import { load } from "cheerio";
import type { CheerioAPI } from "cheerio";
import robotsParser from "robots-parser";
import { get, readLimited, userAgent } from "../http.js";
import type { Candidate } from "../types.js";

export type WebOptions = { start: string; maxPages: number; follow?: string; item?: string; select: Record<string, string> };
// robots-parser is CommonJS; its ESM type omits the call signature.
const parseRobots = robotsParser as unknown as (url: string, body: string) => {
  isAllowed(url: string, agent: string): boolean | undefined; getCrawlDelay(agent: string): number | undefined;
};
const robotsCache = new Map<string, Promise<ReturnType<typeof parseRobots>>>();

function robots(origin: string) {
  let entry = robotsCache.get(origin);
  if (!entry) {
    entry = (async () => {
      const url = `${origin}/robots.txt`;
      const response = await get(url);
      if (response.ok) return parseRobots(url, (await readLimited(response, 1024 ** 2)).toString("utf8"));
      await response.body?.cancel();
      // 4xx means no rules; a server error means the rules are unknown, so stay out.
      return parseRobots(url, response.status < 500 ? "" : "User-agent: *\nDisallow: /");
    })();
    robotsCache.set(origin, entry);
  }
  return entry;
}

/** Fetches a page, checking robots.txt on every redirect hop. Returns null when there is nothing usable. */
async function fetchPage(start: string): Promise<{ url: string; html: string } | { skipped: string }> {
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    const rules = await robots(new URL(url).origin);
    if (rules.isAllowed(url, userAgent) === false) return { skipped: "robots.txt disallows it" };
    const delay = Math.min(30, rules.getCrawlDelay(userAgent) ?? 1) * 1000;
    const response = await get(url, { redirect: "manual", delay });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok || !/text\/html|application\/xhtml/.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      return { skipped: response.ok ? "not an HTML page" : `HTTP ${response.status}` };
    }
    return { url, html: (await readLimited(response, 10 * 1024 ** 2)).toString("utf8") };
  }
  return { skipped: "too many redirects" };
}

const tidy = (text: string) => text.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();

/** Readable text of a page: block elements become lines, navigation and scripts are dropped. */
export function pageText($: CheerioAPI): string {
  const root = $("main, article, [role=main]").first();
  const body = (root.length ? root : $("body")).clone();
  body.find("script, style, noscript, svg, nav, header, footer, aside, form, button, iframe").remove();
  body.find("br").replaceWith("\n");
  body.find("p, div, li, h1, h2, h3, h4, h5, h6, tr, blockquote, pre, section").append("\n");
  return tidy(body.text());
}

/** Plain text of an HTML fragment, keeping line breaks in code. */
export function htmlText(html: string): string {
  const $ = load(html);
  $("br").replaceWith("\n");
  $("p, li, pre, blockquote, h1, h2, h3").append("\n");
  return $("body").text().replace(/\n{3,}/g, "\n\n").trim();
}

/** Extracts one record per `item` match. Selectors take an optional "@attribute" suffix. */
export function extractRecords($: CheerioAPI, url: string, { item, select }: Pick<WebOptions, "item" | "select">) {
  return $(item ?? "html").toArray().flatMap(element => {
    const record: Record<string, string | null> = {};
    for (const [field, spec] of Object.entries(select)) {
      const [, selector, attribute] = /^(.*?)(?:@([\w-]+))?$/s.exec(spec)!;
      const match = selector ? $(element).find(selector).first() : $(element);
      let value = attribute ? match.attr(attribute) : match.length ? tidy(match.text()) : undefined;
      if (value && (attribute === "href" || attribute === "src")) value = URL.parse(value, url)?.href ?? value;
      record[field] = value || null;
    }
    return Object.values(record).some(value => value !== null) ? [record] : [];
  });
}

export async function* web({ start, maxPages, follow, item, select }: WebOptions, warn: (message: string) => void): AsyncGenerator<Candidate> {
  const queue = [new URL(start).href];
  const seen = new Set(queue);
  const origin = new URL(start).origin;
  for (let fetched = 0; queue.length && fetched < maxPages; fetched++) {
    const requested = queue.shift()!;
    let page;
    try {
      page = await fetchPage(requested);
    } catch (error) {
      page = { skipped: error instanceof Error ? error.message : String(error) };
    }
    if ("skipped" in page) { warn(`Skipped ${requested}: ${page.skipped}`); continue; }
    const { url, html } = page;
    const $ = load(html);
    const license = $("a[rel~=license], link[rel~=license]").first().attr("href") ?? null;
    for (const element of $(follow ?? "a").filter("[href]").toArray()) {
      const link = URL.parse($(element).attr("href")!, url);
      if (!link || link.origin !== origin) continue;
      link.hash = "";
      if (!seen.has(link.href)) { seen.add(link.href); queue.push(link.href); }
    }
    const records: Record<string, unknown>[] = Object.keys(select).length
      ? extractRecords($, url, { item, select })
      : [{ title: tidy($("title").first().text()), text: pageText($) }];
    for (const [index, fields] of records.entries()) {
      yield { fields, source: url, license: ccLabel(license), attribution: new URL(url).host,
        // Items in a list are independent records; chunks of one page are not.
        group: item ? `${url}#${index}` : url, explicit: true, whole: Object.keys(select).length > 0 };
    }
  }
}

/** Turns a Creative Commons URL into a label such as "cc-by-sa-4.0". */
export function ccLabel(url: string | null): string | null {
  const match = /creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)\/([\d.]+)/.exec(url ?? "");
  if (!match) return url;
  return match[1] === "publicdomain" ? (match[2] === "zero" ? "cc0-1.0" : "pdm-1.0") : `cc-${match[2]}-${match[3]}`;
}
