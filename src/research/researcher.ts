import { z } from "zod";
import { AppConfig, napPositioning } from "../config.js";
import { ResearchRow, ProspectRow } from "../data/schema.js";
import { runJsonPrompt } from "../ai/jsonClient.js";
import { candidateCompanyUrls, fetchPublicPage, PublicPage } from "../scrape/publicPage.js";
import { searchWeb } from "../search/webSearch.js";
import { newId, nowIso } from "../util/id.js";
import { extractContactsFromPages } from "./contactExtract.js";

const confidenceSchema = z.enum(["low", "medium", "high"]);

const aiResearchSchema = z.object({
  business_summary: z.string(),
  pain_points: z.array(
    z.object({
      pain: z.string(),
      evidence: z.string(),
      confidence: confidenceSchema,
      relevance_to_nap: z.string()
    })
  ),
  pain_confidence: confidenceSchema,
  founders_and_team: z.array(
    z.object({
      name: z.string(),
      title: z.string(),
      source_url: z.string(),
      confidence: confidenceSchema
    })
  ),
  notes: z.string()
});

export type ResearchResult = z.infer<typeof aiResearchSchema>;

export async function researchProspect(
  prospect: ProspectRow,
  config: AppConfig
): Promise<ResearchRow> {
  const urls = candidateCompanyUrls(prospect.website, prospect.source_url);
  const pages: PublicPage[] = [];

  for (const url of urls) {
    const page = await fetchPublicPage(url, config.userAgent);
    if (page && page.text.length > 100) {
      pages.push(page);
    }
  }

  const profileResults = await searchWeb(
    `"${prospect.company_name}" founder CTO engineering India`,
    { userAgent: config.userAgent, limit: 8 }
  ).catch(() => []);

  const contacts = extractContactsFromPages(pages);
  const research = config.openaiApiKey
    ? await inferResearch(prospect, pages, profileResults, config)
    : fallbackResearch(prospect, pages, profileResults);

  return {
    id: newId("research"),
    prospect_id: prospect.id,
    company_name: prospect.company_name,
    domain: prospect.domain,
    enriched_at: nowIso(),
    business_summary: research.business_summary,
    pain_points: JSON.stringify(research.pain_points),
    pain_confidence: research.pain_confidence,
    evidence_urls: JSON.stringify([
      ...new Set([
        prospect.source_url,
        ...pages.map((page) => page.finalUrl),
        ...profileResults.slice(0, 5).map((result) => result.url)
      ])
    ]),
    contacts: JSON.stringify(contacts),
    founders_and_team: JSON.stringify(research.founders_and_team),
    public_profiles: JSON.stringify(profileResults.slice(0, 8)),
    notes: research.notes
  };
}

async function inferResearch(
  prospect: ProspectRow,
  pages: PublicPage[],
  profileResults: Array<{ title: string; url: string; snippet: string }>,
  config: AppConfig
): Promise<ResearchResult> {
  const pageContext = pages
    .map((page) => `URL: ${page.finalUrl}\nTITLE: ${page.title}\nTEXT: ${page.text.slice(0, 6000)}`)
    .join("\n\n---\n\n")
    .slice(0, 24_000);

  const profileContext = profileResults
    .map((result) => `TITLE: ${result.title}\nURL: ${result.url}\nSNIPPET: ${result.snippet}`)
    .join("\n\n")
    .slice(0, 5000);

  return runJsonPrompt(
    config,
    [
      {
        role: "system",
        content:
          "You are Battuta, a careful B2B sales research analyst. Use only the supplied public-web evidence. Return strict JSON."
      },
      {
        role: "user",
        content: `Nap positioning: ${napPositioning}

Company: ${prospect.company_name}
Domain: ${prospect.domain}
Initial evidence: ${prospect.source_title} ${prospect.source_snippet}

Public company pages:
${pageContext || "No pages fetched."}

Public search/profile snippets:
${profileContext || "No profile snippets found."}

Infer likely coding-productivity, security, quality, staffing, speed, cost, or modernization pain points. Be conservative. Do not invent private facts. If evidence is weak, mark confidence low.

Return JSON with keys: business_summary, pain_points, pain_confidence, founders_and_team, notes.`
      }
    ],
    aiResearchSchema
  );
}

function fallbackResearch(
  prospect: ProspectRow,
  pages: PublicPage[],
  profileResults: Array<{ title: string; url: string; snippet: string }>
): ResearchResult {
  const text = pages.map((page) => page.text).join(" ").slice(0, 5000);
  const painEvidence = [
    /security|compliance|risk/i.test(text) ? "security/compliance language on public pages" : "",
    /hiring|careers|engineer|developer|platform/i.test(text)
      ? "active engineering hiring or team references"
      : "",
    /scale|automation|cloud|migration|legacy/i.test(text)
      ? "scale, automation, cloud, migration, or legacy terms"
      : ""
  ].filter(Boolean);

  return {
    business_summary:
      pages[0]?.title ||
      `${prospect.company_name} appears to be an India-relevant company based on public search evidence.`,
    pain_points:
      painEvidence.length > 0
        ? painEvidence.map((evidence) => ({
            pain: "Possible engineering productivity or quality bottleneck",
            evidence,
            confidence: "low" as const,
            relevance_to_nap:
              "Nap may help by improving CLI-based coding speed, review quality, and security-minded implementation."
          }))
        : [
            {
              pain: "No concrete pain point inferred without AI or richer pages",
              evidence: prospect.source_snippet || prospect.source_title,
              confidence: "low" as const,
              relevance_to_nap:
                "Use manual review before outreach; the evidence is not strong enough for a specific pitch."
            }
          ],
    pain_confidence: painEvidence.length > 0 ? "low" : "low",
    founders_and_team: profileResults.slice(0, 5).map((result) => ({
      name: result.title,
      title: "Public profile/search result",
      source_url: result.url,
      confidence: "low" as const
    })),
    notes: "Fallback research used because OPENAI_API_KEY was not configured."
  };
}
