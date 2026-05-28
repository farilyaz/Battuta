import { searchBing } from "./bing.js";
import { searchDuckDuckGo } from "./duckDuckGo.js";
import { SearchResult } from "./searchTypes.js";

export type WebSearchOptions = {
  limit?: number;
  userAgent: string;
};

export async function searchWeb(
  query: string,
  options: WebSearchOptions
): Promise<SearchResult[]> {
  const perEngineLimit = options.limit ?? 20;
  const engines = [searchBing, searchDuckDuckGo];
  const merged: SearchResult[] = [];
  const seenUrls = new Set<string>();

  for (const engine of engines) {
    const results = await engine(query, {
      userAgent: options.userAgent,
      limit: perEngineLimit
    }).catch(() => []);

    for (const result of results) {
      if (!seenUrls.has(result.url)) {
        seenUrls.add(result.url);
        merged.push(result);
      }
    }

    if (merged.length >= perEngineLimit) {
      break;
    }
  }

  return merged.slice(0, perEngineLimit);
}
