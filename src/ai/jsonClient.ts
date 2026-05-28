import { z } from "zod";
import { AppConfig } from "../config.js";

type Message = {
  role: "system" | "user";
  content: string;
};

export function hasAi(config: AppConfig): boolean {
  return Boolean(config.openaiApiKey);
}

export async function runJsonPrompt<T>(
  config: AppConfig,
  messages: Message[],
  schema: z.ZodSchema<T>
): Promise<T> {
  if (!config.openaiApiKey) {
    throw new Error("OPENAI_API_KEY is required for AI inference.");
  }

  const baseUrl = config.openaiBaseUrl.replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${config.openaiApiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: config.openaiModel,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`AI request failed (${response.status}): ${body.slice(0, 500)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("AI response did not include message content.");
  }

  const parsed = parseJsonObject(content);
  return schema.parse(parsed);
}

export function parseJsonObject(content: string): unknown {
  const trimmed = content.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(withoutFence);
}
