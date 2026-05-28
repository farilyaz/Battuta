import { ProspectRow } from "./data/schema.js";
import {
  companyNameFromDomain,
  isLikelyCompanyDomain,
  normalizeCompanyName,
  normalizeDomain
} from "./util/domain.js";
import { newId, nowIso } from "./util/id.js";
import { SearchResult } from "./search/searchTypes.js";

type Score = {
  value: number;
  reasons: string[];
  sector: string;
  location: string;
  teamEvidence: string;
  estimatedTechTeamSize: string;
};

const indiaTerms = /\b(india|indian|bengaluru|bangalore|mumbai|delhi|gurugram|gurgaon|hyderabad|pune|chennai|noida|ahmedabad|kolkata)\b/i;
const techTerms = /\b(engineer|engineering|developer|backend|frontend|full[- ]?stack|devops|platform|software|sre|qa|security|cloud|data scientist|machine learning)\b/i;
const painTerms = /\b(security|compliance|legacy|scale|scaling|automation|productivity|quality|devops|cloud|migration|cost|efficiency|ai|platform|velocity)\b/i;
const traditionalTerms = /\b(manufacturing|industrial|logistics|supply chain|retail|finance|fintech|healthcare|healthtech|insurance|banking|energy|automotive)\b/i;

export function scoreProspect(result: SearchResult, domain: string): Score {
  const evidence = `${result.title} ${result.snippet} ${result.url}`;
  const reasons: string[] = [];
  let value = 0;

  if (indiaTerms.test(evidence) || domain.endsWith(".in")) {
    value += 25;
    reasons.push("India signal");
  }

  if (techTerms.test(evidence)) {
    value += 25;
    reasons.push("tech-team signal");
  }

  if (painTerms.test(evidence)) {
    value += 20;
    reasons.push("possible productivity/security/cost pain");
  }

  if (traditionalTerms.test(evidence)) {
    value += 15;
    reasons.push("sector fit");
  }

  if (isLikelyCompanyDomain(domain)) {
    value += 15;
    reasons.push("direct company domain");
  }

  const sectorMatch = evidence.match(traditionalTerms);
  const locationMatch = evidence.match(indiaTerms);
  const teamEvidenceMatch = evidence.match(techTerms);

  return {
    value: Math.min(value, 100),
    reasons,
    sector: sectorMatch?.[0] ?? "",
    location: locationMatch?.[0] ?? (domain.endsWith(".in") ? "India" : ""),
    teamEvidence: teamEvidenceMatch?.[0] ?? "",
    estimatedTechTeamSize: techTerms.test(evidence) ? "10+" : ""
  };
}

export function isDuplicateProspect(
  candidate: Pick<ProspectRow, "company_name" | "domain">,
  existing: ProspectRow[]
): boolean {
  const candidateDomain = normalizeDomain(candidate.domain);
  const candidateName = normalizeCompanyName(candidate.company_name);

  return existing.some((row) => {
    const rowDomain = normalizeDomain(row.domain);
    const rowName = normalizeCompanyName(row.company_name);
    return (
      (candidateDomain.length > 0 && rowDomain === candidateDomain) ||
      (candidateName.length > 0 && rowName === candidateName)
    );
  });
}

export function prospectFromSearchResult(result: SearchResult): ProspectRow | null {
  const domain = normalizeDomain(result.url);
  if (!isLikelyCompanyDomain(domain)) {
    return null;
  }

  const score = scoreProspect(result, domain);
  if (score.value < 45) {
    return null;
  }

  return {
    id: newId("prospect"),
    created_at: nowIso(),
    company_name: companyNameFromDomain(domain),
    domain,
    website: `https://${domain}`,
    source_url: result.url,
    source_title: result.title,
    source_snippet: result.snippet,
    sector: score.sector,
    location: score.location,
    tech_team_evidence: score.teamEvidence,
    estimated_tech_team_size: score.estimatedTechTeamSize,
    score: String(score.value),
    score_reasons: score.reasons.join("; "),
    status: "new"
  };
}
