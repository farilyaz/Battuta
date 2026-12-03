import { setTimeout as sleep } from "node:timers/promises";

export const userAgent = process.env.BATTUTA_USER_AGENT ?? "dataset-builder-cli/0.2";
const hostDelay = 250;
const nextSlot = new Map<string, number>();

async function pace(host: string, delay: number) {
  const now = Date.now();
  const slot = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, slot + delay);
  if (slot > now) await sleep(slot - now);
}

/** The host asked us to back off for longer than a build should wait. */
export class RateLimited extends Error {
  constructor(host: string, seconds: number) {
    const hint = /(^|\.)wiki[mp]edia\.org$/.test(host) && !process.env.BATTUTA_USER_AGENT
      ? " Wikimedia throttles anonymous clients: set BATTUTA_USER_AGENT to a name plus your contact, as its policy asks." : "";
    super(`${host} asked for a ${seconds}s pause.${hint}`);
  }
}
const blockedUntil = new Map<string, number>();

type FetchOptions = { timeout?: number; redirect?: "follow" | "manual"; delay?: number; headers?: Record<string, string> };

/** Paced GET that retries rate limits and server errors. Returns any final non-5xx response. */
export async function get(url: URL | string, { timeout = 30_000, redirect = "follow", delay = hostDelay, headers }: FetchOptions = {}) {
  const target = new URL(url);
  if (!/^https?:$/.test(target.protocol)) throw new Error(`Unsupported URL: ${target.href}`);
  const blocked = (blockedUntil.get(target.host) ?? 0) - Date.now();
  if (blocked > 0) throw new RateLimited(target.host, Math.ceil(blocked / 1000));
  for (let attempt = 0; ; attempt++) {
    await pace(target.host, delay);
    let response: Response;
    try {
      response = await fetch(target, {
        redirect, signal: AbortSignal.timeout(timeout), headers: { "user-agent": userAgent, ...headers },
      });
    } catch (error) {
      if (attempt >= 2) {
        throw new Error(`Could not fetch ${target.href}: ${error instanceof Error ? error.message : error}`);
      }
      await sleep(500 * 2 ** attempt);
      continue;
    }
    const after = response.headers.get("retry-after");
    const exhausted = response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0";
    const reset = exhausted ? Number(response.headers.get("x-ratelimit-reset")) * 1000 - Date.now() : 0;
    const wait = exhausted ? Math.max(1000, reset || 0) : after === null ? 0 : /^\d+$/.test(after) ? Number(after) * 1000 : Math.max(0, Date.parse(after) - Date.now()) || 0;
    if ((exhausted || response.status === 429 || response.status === 503) && wait > 60_000) {
      await response.body?.cancel();
      blockedUntil.set(target.host, Date.now() + wait);
      throw new RateLimited(target.host, Math.ceil(wait / 1000));
    }
    if ((!exhausted && response.status !== 429 && response.status < 500) || attempt >= 3) return response;
    await response.body?.cancel();
    if (wait > 5000) console.error(`${target.host} asked for a ${Math.ceil(wait / 1000)}s pause; waiting.`);
    await sleep(wait || 1000 * 2 ** attempt);
  }
}

export async function getJson(url: URL | string, options?: FetchOptions): Promise<unknown> {
  const response = await get(url, options);
  if (!response.ok) {
    const detail = /"(?:error|message|detail|error_message)":\s*"([^"]{1,200})/.exec(await response.text().catch(() => ""))?.[1];
    throw new Error(`HTTP ${response.status} from ${new URL(url).host}${detail ? `: ${detail}` : ""}`);
  }
  return response.json();
}

/** Reads a body into memory, stopping as soon as it passes the limit. */
export async function readLimited(response: Response, maxBytes: number): Promise<Buffer> {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("File exceeds the size limit.");
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("File exceeds the size limit.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
