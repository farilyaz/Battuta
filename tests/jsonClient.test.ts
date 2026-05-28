import { describe, expect, it } from "vitest";
import { parseJsonObject } from "../src/ai/jsonClient.js";

describe("AI JSON parser", () => {
  it("parses fenced JSON", () => {
    expect(parseJsonObject("```json\n{\"ok\":true}\n```")).toEqual({ ok: true });
  });
});
