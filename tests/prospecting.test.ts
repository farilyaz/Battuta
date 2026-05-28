import { describe, expect, it } from "vitest";
import { isDuplicateProspect, prospectFromSearchResult } from "../src/prospecting.js";
import { ProspectRow } from "../src/data/schema.js";

describe("prospecting", () => {
  it("creates a prospect from a strong company-domain search result", () => {
    const prospect = prospectFromSearchResult({
      title: "Careers - Software Engineer - Example India",
      url: "https://example.in/careers/software-engineer",
      snippet:
        "Example India is hiring backend engineer and platform engineer roles for its engineering team.",
      engine: "test"
    });

    expect(prospect?.domain).toBe("example.in");
    expect(Number(prospect?.score)).toBeGreaterThanOrEqual(45);
  });

  it("dedupes by domain and normalized name", () => {
    const existing: ProspectRow[] = [
      {
        id: "prospect_1",
        created_at: "",
        company_name: "Acme Technologies Pvt Ltd",
        domain: "acme.com",
        website: "",
        source_url: "",
        source_title: "",
        source_snippet: "",
        sector: "",
        location: "",
        tech_team_evidence: "",
        estimated_tech_team_size: "",
        score: "",
        score_reasons: "",
        status: "new"
      }
    ];

    expect(
      isDuplicateProspect({ company_name: "Acme", domain: "acme.io" }, existing)
    ).toBe(true);
    expect(
      isDuplicateProspect({ company_name: "Other", domain: "acme.com" }, existing)
    ).toBe(true);
  });
});
