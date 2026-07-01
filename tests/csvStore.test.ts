import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readCsv, writeCsv } from "../src/data/csvStore.js";

describe("csv store", () => {
  it("neutralizes spreadsheet formulas when writing csv", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "battuta-csv-"));
    const file = path.join(dir, "out.csv");

    writeCsv(
      file,
      [{ id: "1", value: '=HYPERLINK("http://evil")', safe: "hello" }],
      ["id", "value", "safe"]
    );

    const raw = fs.readFileSync(file, "utf8");
    expect(raw).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });

  it("preserves ordinary values", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "battuta-csv-"));
    const file = path.join(dir, "out.csv");

    writeCsv(file, [{ id: "1", value: "hello" }], ["id", "value"]);
    const rows = readCsv(file, ["id", "value"]);
    expect(rows[0]?.value).toBe("hello");
  });
});
