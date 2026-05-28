import { describe, expect, it } from "vitest";
import {
  companyNameFromDomain,
  isBlockedAggregator,
  normalizeCompanyName,
  normalizeDomain
} from "../src/util/domain.js";

describe("domain utilities", () => {
  it("normalizes domains", () => {
    expect(normalizeDomain("https://www.example.co.in/careers?a=1")).toBe(
      "example.co.in"
    );
  });

  it("guesses company names from domains", () => {
    expect(companyNameFromDomain("nap-code.com")).toBe("Nap Code");
    expect(companyNameFromDomain("example.co.in")).toBe("Example");
  });

  it("blocks aggregator domains", () => {
    expect(isBlockedAggregator("linkedin.com")).toBe(true);
    expect(isBlockedAggregator("jobs.linkedin.com")).toBe(true);
  });

  it("normalizes company names for dedupe", () => {
    expect(normalizeCompanyName("Acme Technologies Pvt Ltd")).toBe("acme");
  });
});
