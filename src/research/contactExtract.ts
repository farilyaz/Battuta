import { PublicPage } from "../scrape/publicPage.js";

export type ExtractedContacts = {
  emails: Array<{ value: string; source_url: string }>;
  phones: Array<{ value: string; source_url: string }>;
  contact_forms: Array<{ value: string; source_url: string }>;
  profiles: Array<{ value: string; label: string; source_url: string }>;
};

const emailRegex = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,30}\b/gi;
const phoneRegex = /(?:\+91[\s-]?)?(?:\(?0?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}\b/g;
const ignoredEmailSuffixes = /\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i;
const profileDomains = /(linkedin\.com\/(in|company)\/|github\.com\/|x\.com\/|twitter\.com\/)/i;
const knownTldPattern =
  /^(.+\.(?:co\.in|com|in|io|ai|co|org|net|dev|app|tech|biz|info|edu|gov))/i;

function cleanEmail(value: string): string | null {
  const stripped = value
    .toLowerCase()
    .replace(/^mailto:/, "")
    .split("?")[0]
    .replace(/[),.;:]+$/g, "");

  const knownTldMatch = stripped.match(knownTldPattern);
  const cleaned = knownTldMatch?.[1] ?? stripped;

  if (ignoredEmailSuffixes.test(cleaned) || !cleaned.includes("@")) {
    return null;
  }

  return cleaned;
}

export function extractContactsFromPages(pages: PublicPage[]): ExtractedContacts {
  const emails = new Map<string, string>();
  const phones = new Map<string, string>();
  const contactForms = new Map<string, string>();
  const profiles = new Map<string, { label: string; source_url: string }>();

  for (const page of pages) {
    for (const match of page.text.matchAll(emailRegex)) {
      const value = cleanEmail(match[0]);
      if (value) {
        emails.set(value, page.finalUrl);
      }
    }

    for (const match of page.text.matchAll(phoneRegex)) {
      const value = match[0].replace(/\s+/g, " ").trim();
      const digits = value.replace(/\D/g, "");
      if (digits.length >= 10 && digits.length <= 13) {
        phones.set(value, page.finalUrl);
      }
    }

    for (const link of page.links) {
      const href = link.href;
      const label = link.text;

      if (href.startsWith("mailto:")) {
        const value = cleanEmail(href);
        if (value) {
          emails.set(value, page.finalUrl);
        }
        continue;
      }

      if (/contact|demo|get-in-touch|talk-to-us/i.test(`${href} ${label}`)) {
        contactForms.set(href, page.finalUrl);
      }

      if (profileDomains.test(href)) {
        profiles.set(href, { label, source_url: page.finalUrl });
      }
    }
  }

  return {
    emails: [...emails].map(([value, source_url]) => ({ value, source_url })),
    phones: [...phones].map(([value, source_url]) => ({ value, source_url })),
    contact_forms: [...contactForms].map(([value, source_url]) => ({
      value,
      source_url
    })),
    profiles: [...profiles].map(([value, details]) => ({
      value,
      label: details.label,
      source_url: details.source_url
    }))
  };
}
