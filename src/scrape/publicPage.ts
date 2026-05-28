import * as cheerio from "cheerio";

export type PublicPage = {
  url: string;
  finalUrl: string;
  title: string;
  text: string;
  links: Array<{ href: string; text: string }>;
};

const blockedPageText = /\b(sign in|log in|captcha|enable javascript|consent required|access denied)\b/i;

export async function fetchPublicPage(
  url: string,
  userAgent: string
): Promise<PublicPage | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": userAgent,
        accept: "text/html,application/xhtml+xml"
      }
    });

    if (!response.ok) {
      return null;
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html")) {
      return null;
    }

    const html = await response.text();
    if (blockedPageText.test(html.slice(0, 5000))) {
      return null;
    }

    const $ = cheerio.load(html);
    $("script, style, noscript, svg").remove();

    const title = $("title").first().text().replace(/\s+/g, " ").trim();
    const text = $("body").text().replace(/\s+/g, " ").trim().slice(0, 30_000);
    const links: PublicPage["links"] = [];

    $("a[href]").each((_, element) => {
      const href = $(element).attr("href");
      const label = $(element).text().replace(/\s+/g, " ").trim();
      if (!href) {
        return;
      }

      try {
        links.push({
          href: new URL(href, response.url).href,
          text: label
        });
      } catch {
        // Ignore malformed links.
      }
    });

    return {
      url,
      finalUrl: response.url,
      title,
      text,
      links
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function candidateCompanyUrls(website: string, sourceUrl: string): string[] {
  const base = website.replace(/\/+$/, "");
  const urls = new Set<string>([
    base,
    `${base}/about`,
    `${base}/about-us`,
    `${base}/careers`,
    `${base}/jobs`,
    `${base}/contact`,
    `${base}/contact-us`,
    `${base}/team`,
    `${base}/blog`
  ]);

  if (sourceUrl.startsWith(base)) {
    urls.add(sourceUrl);
  }

  return [...urls];
}
