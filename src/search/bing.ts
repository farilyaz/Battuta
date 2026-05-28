import * as cheerio from "cheerio";
import { SearchResult } from "./searchTypes.js";

export type BingSearchOptions = {
  limit?: number;
  userAgent: string;
};

function decodeBingUrl(href: string): string {
  try {
    const url = new URL(href);
    const encoded = url.hostname.endsWith("bing.com")
      ? url.searchParams.get("u")
      : null;

    if (encoded?.startsWith("a1")) {
      const base64 = encoded.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      return Buffer.from(base64, "base64").toString("utf8");
    }

    return href;
  } catch {
    return href;
  }
}

export async function searchBing(
  query: string,
  options: BingSearchOptions
): Promise<SearchResult[]> {
  const limit = options.limit ?? 20;
  const url = new URL("https://www.bing.com/search");
  url.searchParams.set("q", query);

  const response = await fetch(url, {
    headers: {
      "user-agent": options.userAgent,
      accept: "text/html"
    }
  });

  if (!response.ok) {
    throw new Error(`Bing search failed (${response.status}) for ${query}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const results: SearchResult[] = [];

  $("li.b_algo").each((_, element) => {
    if (results.length >= limit) {
      return false;
    }

    const anchor = $(element).find("h2 a").first();
    const href = anchor.attr("href");
    const title = anchor.text().replace(/\s+/g, " ").trim();
    const snippet = $(element)
      .find(".b_caption p")
      .text()
      .replace(/\s+/g, " ")
      .trim();

    if (href && title) {
      results.push({
        title,
        url: decodeBingUrl(href),
        snippet,
        engine: "bing"
      });
    }
  });

  return results;
}
