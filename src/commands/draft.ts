import { Command } from "commander";
import { getConfig } from "../config.js";
import { appendCsv, csvPath, ensureDataDir, readCsv } from "../data/csvStore.js";
import {
  DraftRow,
  ProspectRow,
  ResearchRow,
  draftHeaders,
  prospectHeaders,
  researchHeaders
} from "../data/schema.js";
import { draftEmail } from "../drafting.js";

type DraftOptions = {
  company: string;
};

export function registerDraftCommand(program: Command): void {
  program
    .command("draft")
    .description("Draft a manual outreach email for one enriched prospect.")
    .requiredOption("--company <id-or-domain>", "prospect id, domain, or name")
    .action(async (options: DraftOptions) => {
      const config = getConfig();
      ensureDataDir(config.dataDir);

      const prospects = readCsv<ProspectRow>(
        csvPath(config.dataDir, "prospects.csv"),
        prospectHeaders
      );
      const researchRows = readCsv<ResearchRow>(
        csvPath(config.dataDir, "research.csv"),
        researchHeaders
      );

      const needle = options.company.toLowerCase();
      const prospect = prospects.find(
        (row) =>
          row.id.toLowerCase() === needle ||
          row.domain.toLowerCase() === needle ||
          row.company_name.toLowerCase().includes(needle)
      );

      if (!prospect) {
        throw new Error(`No prospect found for ${options.company}.`);
      }

      const research = [...researchRows]
        .reverse()
        .find((row) => row.prospect_id === prospect.id);

      if (!research) {
        throw new Error(
          `No research found for ${prospect.company_name}. Run battuta enrich --company ${prospect.domain} first.`
        );
      }

      const draft = await draftEmail(prospect, research, config);
      appendCsv<DraftRow>(csvPath(config.dataDir, "drafts.csv"), [draft], draftHeaders);

      console.log(`Subject: ${draft.subject}\n\n${draft.body}`);
    });
}
