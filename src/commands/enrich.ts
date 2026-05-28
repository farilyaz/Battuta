import { Command } from "commander";
import { getConfig } from "../config.js";
import { csvPath, ensureDataDir, appendCsv, readCsv, writeCsv } from "../data/csvStore.js";
import {
  ProspectRow,
  ResearchRow,
  prospectHeaders,
  researchHeaders
} from "../data/schema.js";
import { researchProspect } from "../research/researcher.js";

type EnrichOptions = {
  limit: string;
  company?: string;
  force?: boolean;
  dryRun?: boolean;
};

export function registerEnrichCommand(program: Command): void {
  program
    .command("enrich")
    .description("Research prospects from public web data and append data/research.csv.")
    .option("-l, --limit <number>", "number of prospects to enrich", "10")
    .option("--company <id-or-domain>", "enrich one prospect by id, domain, or name")
    .option("--force", "enrich even if research already exists")
    .option("--dry-run", "show selected prospects without writing CSV")
    .action(async (options: EnrichOptions) => {
      const limit = Number.parseInt(options.limit, 10);
      if (!Number.isFinite(limit) || limit < 1) {
        throw new Error("--limit must be a positive number.");
      }

      const config = getConfig();
      ensureDataDir(config.dataDir);
      const prospectFile = csvPath(config.dataDir, "prospects.csv");
      const researchFile = csvPath(config.dataDir, "research.csv");
      const prospects = readCsv<ProspectRow>(prospectFile, prospectHeaders);
      const researchRows = readCsv<ResearchRow>(researchFile, researchHeaders);
      const researchedIds = new Set(researchRows.map((row) => row.prospect_id));

      const selected = prospects
        .filter((row) => {
          if (options.company) {
            const needle = options.company.toLowerCase();
            return (
              row.id.toLowerCase() === needle ||
              row.domain.toLowerCase() === needle ||
              row.company_name.toLowerCase().includes(needle)
            );
          }

          return options.force || !researchedIds.has(row.id);
        })
        .slice(0, limit);

      if (selected.length === 0) {
        console.log("No prospects selected for enrichment.");
        return;
      }

      if (options.dryRun) {
        console.table(
          selected.map((row) => ({
            company: row.company_name,
            domain: row.domain,
            status: row.status
          }))
        );
        return;
      }

      const enriched: ResearchRow[] = [];
      for (const prospect of selected) {
        console.error(`Enriching: ${prospect.company_name} (${prospect.domain})`);
        enriched.push(await researchProspect(prospect, config));
      }

      appendCsv(researchFile, enriched, researchHeaders);

      const enrichedIds = new Set(enriched.map((row) => row.prospect_id));
      const updatedProspects = prospects.map((row) =>
        enrichedIds.has(row.id) ? { ...row, status: "enriched" } : row
      );
      writeCsv(prospectFile, updatedProspects, prospectHeaders);

      console.log(`Enriched ${enriched.length} prospect(s).`);
    });
}
