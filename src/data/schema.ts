export type ProspectRow = {
  id: string;
  created_at: string;
  company_name: string;
  domain: string;
  website: string;
  source_url: string;
  source_title: string;
  source_snippet: string;
  sector: string;
  location: string;
  tech_team_evidence: string;
  estimated_tech_team_size: string;
  score: string;
  score_reasons: string;
  status: string;
};

export type ResearchRow = {
  id: string;
  prospect_id: string;
  company_name: string;
  domain: string;
  enriched_at: string;
  business_summary: string;
  pain_points: string;
  pain_confidence: string;
  evidence_urls: string;
  contacts: string;
  founders_and_team: string;
  public_profiles: string;
  notes: string;
};

export type DraftRow = {
  id: string;
  prospect_id: string;
  company_name: string;
  domain: string;
  created_at: string;
  subject: string;
  body: string;
  personalization_notes: string;
  status: string;
};

export const prospectHeaders: Array<keyof ProspectRow> = [
  "id",
  "created_at",
  "company_name",
  "domain",
  "website",
  "source_url",
  "source_title",
  "source_snippet",
  "sector",
  "location",
  "tech_team_evidence",
  "estimated_tech_team_size",
  "score",
  "score_reasons",
  "status"
];

export const researchHeaders: Array<keyof ResearchRow> = [
  "id",
  "prospect_id",
  "company_name",
  "domain",
  "enriched_at",
  "business_summary",
  "pain_points",
  "pain_confidence",
  "evidence_urls",
  "contacts",
  "founders_and_team",
  "public_profiles",
  "notes"
];

export const draftHeaders: Array<keyof DraftRow> = [
  "id",
  "prospect_id",
  "company_name",
  "domain",
  "created_at",
  "subject",
  "body",
  "personalization_notes",
  "status"
];
