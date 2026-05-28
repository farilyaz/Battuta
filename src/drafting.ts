import { z } from "zod";
import { AppConfig, napPositioning } from "./config.js";
import { runJsonPrompt } from "./ai/jsonClient.js";
import { DraftRow, ProspectRow, ResearchRow } from "./data/schema.js";
import { newId, nowIso } from "./util/id.js";

const draftSchema = z.object({
  subject: z.string(),
  body: z.string(),
  personalization_notes: z.string()
});

export async function draftEmail(
  prospect: ProspectRow,
  research: ResearchRow,
  config: AppConfig
): Promise<DraftRow> {
  const draft = config.openaiApiKey
    ? await inferDraft(prospect, research, config)
    : fallbackDraft(prospect, research);

  return {
    id: newId("draft"),
    prospect_id: prospect.id,
    company_name: prospect.company_name,
    domain: prospect.domain,
    created_at: nowIso(),
    subject: draft.subject,
    body: draft.body,
    personalization_notes: draft.personalization_notes,
    status: "drafted"
  };
}

async function inferDraft(
  prospect: ProspectRow,
  research: ResearchRow,
  config: AppConfig
): Promise<z.infer<typeof draftSchema>> {
  return runJsonPrompt(
    config,
    [
      {
        role: "system",
        content:
          "You write concise, human B2B outreach emails. Do not sound automated. Return strict JSON."
      },
      {
        role: "user",
        content: `Nap positioning: ${napPositioning}

Company: ${prospect.company_name}
Website: ${prospect.website}
Business summary: ${research.business_summary}
Pain points JSON: ${research.pain_points}
Contacts JSON: ${research.contacts}
Team JSON: ${research.founders_and_team}

Draft a simple email for manual sending. Keep it under 140 words. Lead with a specific public signal or likely problem, ask whether the problem is real for them, and softly offer a demo/call. Do not overclaim.`
      }
    ],
    draftSchema
  );
}

function fallbackDraft(
  prospect: ProspectRow,
  research: ResearchRow
): z.infer<typeof draftSchema> {
  return {
    subject: `Quick thought for ${prospect.company_name}`,
    body: `Hi there,

I was looking at ${prospect.company_name} and noticed signs of an active engineering/product team.

We are building Nap, a CLI coding agent focused on secure, maintainable code and reducing the review/rework that slows teams down. If engineering speed, code quality, or security review is becoming expensive for your team, I would be curious whether this is something worth comparing notes on.

Would a short demo be useful, or is there someone better to ask?`,
    personalization_notes: `Fallback draft used without AI. Review manually. Research summary: ${research.business_summary}`
  };
}
