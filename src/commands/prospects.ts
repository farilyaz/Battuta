import { Command } from "commander";
import { getConfig } from "../config.js";
import { appendCsv, csvPath, ensureDataDir, readCsv } from "../data/csvStore.js";
import { ProspectRow, prospectHeaders } from "../data/schema.js";
import { prospectFromSearchResult, isDuplicateProspect } from "../prospecting.js";
import { indianProspectQueries } from "../search/queries.js";
import { prospectFromSeed, seedCompanies } from "../search/seedCompanies.js";
import { searchWeb } from "../search/webSearch.js";

type ProspectOptions = {
  count: string;
  dryRun?: boolean;
  query?: string[];
  maxResults: string;
};

export function registerProspectsCommand(program: Command): void {
  program
    .command("prospects")
    .description("Find new Indian companies and append them to data/prospects.csv.")
    .option("-c, --count <number>", "number of new prospects to append", "10")
    .option("--max-results <number>", "search results per query", "25")
    .option("-q, --query <query...>", "custom search query or queries")
    .option("--dry-run", "print candidates without writing CSV")
    .action(async (options: ProspectOptions) => {
      const count = Number.parseInt(options.count, 10);
      const maxResults = Number.parseInt(options.maxResults, 10);
      if (!Number.isFinite(count) || count < 1) {
        throw new Error("--count must be a positive number.");
      }

      const config = getConfig();
      ensureDataDir(config.dataDir);
      const file = csvPath(config.dataDir, "prospects.csv");
      const existing = readCsv<ProspectRow>(file, prospectHeaders);
      const accepted: ProspectRow[] = [];
      const searchQueries = options.query?.length ? options.query : indianProspectQueries;

      for (const query of searchQueries) {
        if (accepted.length >= count) {
          break;
        }

        console.error(`Searching: ${query}`);
        const results = await searchWeb(query, {
          userAgent: config.userAgent,
          limit: maxResults
        });

        for (const result of results) {
          const prospect = prospectFromSearchResult(result);
          if (!prospect) {
            continue;
          }

          if (
            isDuplicateProspect(prospect, existing) ||
            isDuplicateProspect(prospect, accepted)
          ) {
            continue;
          }

          accepted.push(prospect);
          if (accepted.length >= count) {
            break;
          }
        }
      }

      for (const seed of seedCompanies) {
        if (accepted.length >= count) {
          break;
        }

        const prospect = prospectFromSeed(seed);
        if (
          isDuplicateProspect(prospect, existing) ||
          isDuplicateProspect(prospect, accepted)
        ) {
          continue;
        }

        accepted.push(prospect);
      }

      if (options.dryRun) {
        console.table(
          accepted.map((row) => ({
            company: row.company_name,
            domain: row.domain,
            score: row.score,
            reasons: row.score_reasons
          }))
        );
      } else if (accepted.length > 0) {
        appendCsv(file, accepted, prospectHeaders);
      }

      console.log(
        `${options.dryRun ? "Found" : "Added"} ${accepted.length} new prospect(s).`
      );

      if (accepted.length < count) {
        console.error(
          `Wanted ${count}, but only found ${accepted.length}. Try a custom --query, raise --max-results, or add more seed companies.`
        );
        process.exitCode = 1;
      }
    });
}
