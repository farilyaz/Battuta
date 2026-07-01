import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

export type CsvRecord = Record<string, string>;

const dangerousCsvPrefix = /^[=+\-@\t\r]/;

export function sanitizeCsvValue(value: string): string {
  return dangerousCsvPrefix.test(value) ? `'${value}` : value;
}

export function sanitizeCsvRow<T extends CsvRecord>(row: T): T {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [key, sanitizeCsvValue(value)])
  ) as T;
}

export function ensureDataDir(dataDir: string): void {
  fs.mkdirSync(dataDir, { recursive: true });
}

export function csvPath(dataDir: string, name: string): string {
  return path.join(dataDir, name);
}

export function readCsv<T extends CsvRecord>(
  filePath: string,
  headers: readonly string[]
): T[] {
  if (!fs.existsSync(filePath)) {
    return [];
  }

  const raw = fs.readFileSync(filePath, "utf8");
  if (raw.trim().length === 0) {
    return [];
  }

  return parse(raw, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true
  }) as T[];
}

export function writeCsv<T extends CsvRecord>(
  filePath: string,
  rows: T[],
  headers: readonly string[]
): void {
  const output = stringify(rows.map(sanitizeCsvRow), {
    header: true,
    columns: headers
  });
  fs.writeFileSync(filePath, output, "utf8");
}

export function appendCsv<T extends CsvRecord>(
  filePath: string,
  rows: T[],
  headers: readonly string[]
): void {
  const existing = readCsv<T>(filePath, headers);
  writeCsv(filePath, [...existing, ...rows], headers);
}
