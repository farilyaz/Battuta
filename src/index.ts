#!/usr/bin/env node
import "dotenv/config";
import { Command } from "commander";
import { registerDraftCommand } from "./commands/draft.js";
import { registerEnrichCommand } from "./commands/enrich.js";
import { registerProspectsCommand } from "./commands/prospects.js";

const program = new Command();

program
  .name("battuta")
  .description("Public-web lead research CLI for Nap.")
  .version("0.1.0");

registerProspectsCommand(program);
registerEnrichCommand(program);
registerDraftCommand(program);

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`battuta: ${message}`);
  process.exitCode = 1;
});
