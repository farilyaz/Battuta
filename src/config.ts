import path from "node:path";

export type AppConfig = {
  dataDir: string;
  userAgent: string;
  openaiApiKey?: string;
  openaiBaseUrl: string;
  openaiModel: string;
};

export function getConfig(): AppConfig {
  return {
    dataDir: process.env.BATTUTA_DATA_DIR ?? path.join(process.cwd(), "data"),
    userAgent:
      process.env.BATTUTA_USER_AGENT ??
      "Battuta/0.1 (+https://www.nap-code.com)",
    openaiApiKey: process.env.OPENAI_API_KEY,
    openaiBaseUrl: process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
    openaiModel: process.env.OPENAI_MODEL ?? "gpt-4.1-mini"
  };
}

export const napPositioning =
  "Nap is a CLI coding agent for teams that care about security-minded code, anti-slop review, maintainability, and shipping faster without inflating engineering cost.";
