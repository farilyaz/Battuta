const blockedDomains = new Set([
  "ambitionbox.com",
  "angel.co",
  "bing.com",
  "clutch.co",
  "crunchbase.com",
  "cutshort.io",
  "duckduckgo.com",
  "facebook.com",
  "glassdoor.co.in",
  "glassdoor.com",
  "google.com",
  "indeed.com",
  "instahyre.com",
  "linkedin.com",
  "naukri.com",
  "pitchbook.com",
  "tracxn.com",
  "twitter.com",
  "wellfound.com",
  "wikipedia.org",
  "x.com",
  "ycombinator.com",
  "youtube.com"
]);

const secondLevelSuffixes = new Set(["co", "com", "net", "org", "ac"]);

export function normalizeDomain(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return "";
  }

  try {
    const withProtocol = /^[a-z]+:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProtocol);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .split("?")[0]
      .trim();
  }
}

export function isBlockedAggregator(domain: string): boolean {
  const normalized = normalizeDomain(domain);
  return [...blockedDomains].some(
    (blocked) => normalized === blocked || normalized.endsWith(`.${blocked}`)
  );
}

export function isLikelyCompanyDomain(domain: string): boolean {
  const normalized = normalizeDomain(domain);
  if (!normalized.includes(".") || isBlockedAggregator(normalized)) {
    return false;
  }

  const parts = normalized.split(".");
  const companyPart = companySlugFromDomain(normalized);
  return parts.length >= 2 && companyPart.length > 1;
}

export function companySlugFromDomain(domain: string): string {
  const normalized = normalizeDomain(domain);
  const parts = normalized.split(".").filter(Boolean);
  if (parts.length === 0) {
    return "";
  }

  if (
    parts.length >= 3 &&
    parts[parts.length - 1] === "in" &&
    secondLevelSuffixes.has(parts[parts.length - 2])
  ) {
    return parts[parts.length - 3] ?? parts[0];
  }

  return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
}

export function companyNameFromDomain(domain: string): string {
  const slug = companySlugFromDomain(domain);
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();
}

export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\b(private|pvt|limited|ltd|inc|llp|technologies|technology|solutions)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
