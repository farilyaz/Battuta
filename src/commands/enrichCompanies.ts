import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { Command } from "commander";
import { getConfig } from "../config.js";
import { enrichCompanyRow } from "../companyEnrichment.js";
import { writeCsv } from "../data/csvStore.js";
import {
  parseNonNegativeIntOption,
  parsePositiveIntOption
} from "../util/number.js";

type EnrichCompaniesOptions = {
  input: string;
  output: string;
  limit: string;
  offset: string;
  force?: boolean;
  dryRun?: boolean;
};

const enrichmentColumns = [
  "official_domain",
  "official_website",
  "website_confidence",
  "website_source_url",
  "business_summary",
  "pain_points",
  "pain_confidence",
  "evidence_urls",
  "contacts",
  "founders_and_team",
  "public_profiles",
  "enrichment_status",
  "enrichment_error",
  "enriched_at"
];

function readRows(filePath: string): Record<string, string>[] {
  if (!fs.existsSync(filePath)) {
    return [];
  }

  return parse(fs.readFileSync(filePath, "utf8"), {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true
  }) as Record<string, string>[];
}

function outputKey(row: Record<string, string>): string {
  return row.id || row.company_name;
}

export function registerEnrichCompaniesCommand(program: Command): void {
  program
    .command("enrich-companies")
    .description("Resolve websites and AI-enrich rows from a labeled company CSV.")
    .option("--input <path>", "input labeled company CSV", "data/india_companies_labeled.csv")
    .option(
      "--output <path>",
      "output enriched CSV",
      "data/india_companies_labeled_enriched.csv"
    )
    .option("-l, --limit <number>", "number of rows to enrich in this run", "10")
    .option("--offset <number>", "start offset in the input CSV", "0")
    .option("--force", "re-enrich rows that already have enrichment_status=enriched")
    .option("--dry-run", "show selected rows without writing")
    .action(async (options: EnrichCompaniesOptions) => {
      const limit = parsePositiveIntOption(options.limit, "--limit");
      const offset = parseNonNegativeIntOption(options.offset, "--offset");

      const config = getConfig();
      const inputRows = readRows(options.input);
      if (inputRows.length === 0) {
        throw new Error(`No rows found in ${options.input}.`);
      }

      const existingRows = readRows(options.output);
      const existingByKey = new Map(existingRows.map((row) => [outputKey(row), row]));
      const outputRows = inputRows.map((row) => ({
        ...row,
        ...(existingByKey.get(outputKey(row)) ?? {})
      }));

      const selected = outputRows
        .slice(offset)
        .filter((row) => options.force || !row.enrichment_status)
        .slice(0, limit);

      if (selected.length === 0) {
        console.log("No rows selected for enrichment.");
        return;
      }

      if (options.dryRun) {
        console.table(
          selected.map((row) => ({
            id: row.id,
            company: row.company_name,
            label: row.primary_label,
            location: row.location
          }))
        );
        return;
      }

      const selectedKeys = new Set(selected.map(outputKey));
      const enrichedByKey = new Map<string, Record<string, string>>();

      for (const row of selected) {
        console.error(`Enriching: ${row.company_name}`);
        const result = await enrichCompanyRow(row, config);
        enrichedByKey.set(outputKey(row), {
          ...row,
          official_domain: result.resolution.official_domain,
          official_website: result.resolution.official_website,
          website_confidence: result.resolution.website_confidence,
          website_source_url: result.resolution.website_source_url,
          business_summary: result.research?.business_summary ?? "",
          pain_points: result.research?.pain_points ?? "",
          pain_confidence: result.research?.pain_confidence ?? "",
          evidence_urls: result.research?.evidence_urls ?? "",
          contacts: result.research?.contacts ?? "",
          founders_and_team: result.research?.founders_and_team ?? "",
          public_profiles: result.research?.public_profiles ?? "",
          enrichment_status: result.status,
          enrichment_error: result.error ?? "",
          enriched_at: new Date().toISOString()
        });
      }

      const finalRows = outputRows.map((row) =>
        selectedKeys.has(outputKey(row)) ? enrichedByKey.get(outputKey(row)) ?? row : row
      );

      const inputColumns = Object.keys(inputRows[0] ?? {});
      const columns = [...inputColumns];
      for (const column of enrichmentColumns) {
        if (!columns.includes(column)) {
          columns.push(column);
        }
      }

      fs.mkdirSync(path.dirname(options.output), { recursive: true });
      writeCsv(options.output, finalRows, columns);
      console.log(`Enriched ${selected.length} row(s) into ${options.output}.`);
    });
}
