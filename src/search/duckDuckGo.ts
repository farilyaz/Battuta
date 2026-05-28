import * as cheerio from "cheerio";
import { SearchResult } from "./searchTypes.js";

export type SearchOptions = {
  limit?: number;
  userAgent: string;
};

function decodeDuckDuckGoUrl(href: string): string {
  try {
    const url = new URL(href, "https://duckduckgo.com");
    const encoded = url.searchParams.get("uddg");
    return encoded ? decodeURIComponent(encoded) : url.href;
  } catch {
    return href;
  }
}

export async function searchDuckDuckGo(
  query: string,
  options: SearchOptions
): Promise<SearchResult[]> {
  const limit = options.limit ?? 20;
  const url = new URL("https://duckduckgo.com/html/");
  url.searchParams.set("q", query);

  const response = await fetch(url, {
    headers: {
      "user-agent": options.userAgent,
      accept: "text/html"
    }
  });

  if (!response.ok) {
    throw new Error(`DuckDuckGo search failed (${response.status}) for ${query}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);
  const results: SearchResult[] = [];

  $(".result").each((_, element) => {
    if (results.length >= limit) {
      return false;
    }

    const anchor = $(element).find("a.result__a").first();
    const href = anchor.attr("href");
    const title = anchor.text().replace(/\s+/g, " ").trim();
    const snippet = $(element)
      .find(".result__snippet")
      .text()
      .replace(/\s+/g, " ")
      .trim();

    if (href && title) {
      results.push({
        title,
        url: decodeDuckDuckGoUrl(href),
        snippet,
        engine: "duckduckgo"
      });
    }
  });

  return results;
}
