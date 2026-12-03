import type Anthropic from "@anthropic-ai/sdk";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { AiConfig } from "./config.js";

export type Prompt = { system: string; text: string; image?: { mime: "image/jpeg" | "image/png" | "image/webp"; data: string } };
export type Ai = { name: string; calls: () => number; json: <T>(prompt: Prompt, schema: z.ZodType<T, z.ZodTypeDef, unknown>) => Promise<T> };
type Turn = { role: "user" | "assistant"; text: string };

/** The model answered, but not in the requested shape. Other errors mean the model could not be reached. */
export class BadAnswer extends Error {}

export function parseJson(content: string): unknown {
  const text = content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1] ?? text;
  const start = fenced.search(/[{[]/);
  const end = Math.max(fenced.lastIndexOf("}"), fenced.lastIndexOf("]"));
  if (start < 0 || end < start) throw new BadAnswer("The model did not return JSON.");
  try { return JSON.parse(fenced.slice(start, end + 1)); }
  catch { throw new BadAnswer("The model returned invalid JSON."); }
}

async function openAiCompatible(config: AiConfig, prompt: Prompt, turns: Turn[]): Promise<string> {
  const key = config.keyEnv ? process.env[config.keyEnv] : undefined;
  if (config.keyEnv && !key) throw new Error(`Set ${config.keyEnv} to use ${config.provider}.`);
  const messages = [{ role: "system", content: prompt.system }, ...turns.map((turn, index) => ({ role: turn.role,
    content: index === 0 && prompt.image
      ? [{ type: "text", text: turn.text }, { type: "image_url", image_url: { url: `data:${prompt.image.mime};base64,${prompt.image.data}` } }]
      : turn.text }))];
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${config.baseUrl!.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(300_000),
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: config.model, messages }),
    });
    if (response.ok) {
      const parsed = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })).min(1) })
        .safeParse(await response.json());
      const content = parsed.success ? parsed.data.choices[0].message.content : null;
      if (!content) throw new BadAnswer("The model returned an empty answer.");
      return content;
    }
    const detail = (await response.text()).slice(0, 300);
    if ((response.status !== 429 && response.status < 500) || attempt >= 3) {
      throw new Error(`${config.provider} returned HTTP ${response.status}: ${detail}`);
    }
    const after = Number(response.headers.get("retry-after"));
    if (after > 120) throw new Error(`${config.provider} asked for a ${after}s pause.`);
    await sleep(after > 0 ? after * 1000 : 1000 * 2 ** attempt);
  }
}

const withFallback = /^claude-(opus-5|opus-5-5|fable-5-1|fable-5-2|sonnet-5-5)$/;

async function anthropicSender(config: AiConfig) {
  const { default: Sdk } = await import("@anthropic-ai/sdk");
  const key = config.keyEnv ? process.env[config.keyEnv] : undefined;
  // Without a key the SDK finds its own credentials, such as a signed-in profile.
  const client: Anthropic = new Sdk({ ...(key ? { apiKey: key } : {}), ...(config.baseUrl ? { baseURL: config.baseUrl } : {}) });
  return async (prompt: Prompt, turns: Turn[]) => {
    const response = await client.beta.messages.create({
      model: config.model, max_tokens: 16_000, system: prompt.system,
      // If the model declines on policy, the API retries on a fallback model in the same call.
      ...(withFallback.test(config.model) ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const } : {}),
      messages: turns.map((turn, index) => ({ role: turn.role, content: index === 0 && prompt.image
        ? [{ type: "image" as const, source: { type: "base64" as const, media_type: prompt.image.mime, data: prompt.image.data } }, { type: "text" as const, text: turn.text }]
        : turn.text })),
    });
    if (response.stop_reason === "refusal") throw new BadAnswer("The model declined this request.");
    if (response.stop_reason === "max_tokens") throw new BadAnswer("The answer was cut off.");
    return response.content.map(block => block.type === "text" ? block.text : "").join("");
  };
}

export async function createAi(config: AiConfig): Promise<Ai> {
  const send = config.provider === "anthropic" ? await anthropicSender(config)
    : (prompt: Prompt, turns: Turn[]) => openAiCompatible(config, prompt, turns);
  let calls = 0;
  return {
    name: `${config.provider}/${config.model}`,
    calls: () => calls,
    async json(prompt, schema) {
      const turns: Turn[] = [{ role: "user", text: prompt.text }];
      for (let attempt = 0; ; attempt++) {
        calls++;
        const answer = await send(prompt, turns);
        let problem: string;
        try {
          const result = schema.safeParse(parseJson(answer));
          if (result.success) return result.data;
          problem = result.error.issues.slice(0, 5).map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ");
        } catch (error) {
          if (!(error instanceof BadAnswer)) throw error;
          problem = error.message;
        }
        if (attempt >= 1) throw new BadAnswer(problem);
        turns.push({ role: "assistant", text: answer || "(empty)" }, { role: "user", text: `That was not valid: ${problem}. Reply with only the corrected JSON.` });
      }
    },
  };
}
