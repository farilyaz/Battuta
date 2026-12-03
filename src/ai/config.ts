import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";

/** Every provider except Anthropic is reached through the OpenAI-compatible chat API. */
export const providers: Record<string, { baseUrl?: string; keyEnv?: string; model?: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY" },
  anthropic: { keyEnv: "ANTHROPIC_API_KEY", model: "claude-opus-5-5" },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GEMINI_API_KEY" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY" },
  mistral: { baseUrl: "https://api.mistral.ai/v1", keyEnv: "MISTRAL_API_KEY" },
  deepseek: { baseUrl: "https://api.deepseek.com/v1", keyEnv: "DEEPSEEK_API_KEY" },
  ollama: { baseUrl: "http://localhost:11434/v1" },
  lmstudio: { baseUrl: "http://localhost:1234/v1" },
  custom: {},
};

const schema = z.object({ provider: z.string(), model: z.string(), baseUrl: z.string().url().optional(), keyEnv: z.string().optional() });
export type AiConfig = z.infer<typeof schema>;

export const configPath = () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "battuta", "ai.json");

export function resolveConfig(input: { provider: string; model?: string; baseUrl?: string; keyEnv?: string }): AiConfig {
  const preset = Object.hasOwn(providers, input.provider) ? providers[input.provider] : undefined;
  if (!preset) throw new Error(`Unknown provider "${input.provider}". Choose: ${Object.keys(providers).join(", ")}.`);
  const model = input.model ?? preset.model;
  if (!model) throw new Error(`Pass --model with the ${input.provider} model to use.`);
  const baseUrl = input.baseUrl ?? preset.baseUrl;
  if (!baseUrl && input.provider !== "anthropic") throw new Error("Pass --base-url for a custom provider.");
  const keyEnv = input.keyEnv ?? preset.keyEnv;
  if (keyEnv && !/^[A-Za-z_]\w*$/.test(keyEnv)) throw new Error("--key-env takes the NAME of an environment variable, not the key itself.");
  if (baseUrl) {
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) && keyEnv) {
      throw new Error("Refusing to send a key over plain HTTP. Use https, or a local server.");
    }
  }
  return { provider: input.provider, model, ...(baseUrl ? { baseUrl } : {}), ...(keyEnv ? { keyEnv } : {}) };
}

/** Saves the choice of model. Keys stay in the environment and are never written to disk. */
export async function saveConfig(config: AiConfig) {
  await mkdir(dirname(configPath()), { recursive: true });
  await writeFile(configPath(), JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
}

export async function loadConfig(): Promise<AiConfig> {
  let text: string;
  try { text = await readFile(configPath(), "utf8"); }
  catch { throw new Error('No AI is set up. Run "battuta ai setup <provider> --model <model>", for example: battuta ai setup ollama --model llama3.2'); }
  return resolveConfig(schema.parse(JSON.parse(text)));
}
