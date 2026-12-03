import { execFile } from "node:child_process";
import { readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { get, readLimited } from "../http.js";

const run = promisify(execFile);

export async function requireFfmpeg() {
  try { await run("ffmpeg", ["-version"]); }
  catch { throw new Error("Audio builds need ffmpeg on your PATH. Install it from https://ffmpeg.org."); }
}

export async function fetchMedia(url: string, maxBytes: number): Promise<Buffer> {
  const response = await get(url, { timeout: 120_000 });
  if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
  return readLimited(response, maxBytes);
}

export function imageExtension(data: Buffer): string | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (data.subarray(0, 4).toString("latin1") === "\x89PNG") return "png";
  if (data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Converts audio to mono 16-bit WAV, cut into clips of at most `clipSeconds`. */
export async function toWavClips(data: Buffer, directory: string, name: string, options: { sampleRate: number; clipSeconds: number }) {
  const input = join(directory, `${name}.source`);
  await writeFile(input, data);
  try {
    await run("ffmpeg", ["-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", input, "-map", "0:a:0", "-ac", "1",
      "-ar", String(options.sampleRate), "-c:a", "pcm_s16le", "-map_metadata", "-1", "-f", "segment",
      "-segment_time", String(options.clipSeconds), "-reset_timestamps", "1", join(directory, `${name}-%03d.wav`)],
      { timeout: 300_000 });
  } finally {
    await rm(input, { force: true });
  }
  return (await readdir(directory)).filter(file => file.startsWith(`${name}-`) && file.endsWith(".wav")).sort();
}

/** Length of a PCM WAV file, found by walking its chunks. */
export function wavSeconds(data: Buffer): number {
  let byteRate = 0;
  for (let at = 12; at + 8 <= data.length;) {
    const id = data.toString("latin1", at, at + 4);
    const size = data.readUInt32LE(at + 4);
    if (id === "fmt ") byteRate = data.readUInt32LE(at + 16);
    if (id === "data") return byteRate ? Math.round(Math.min(size, data.length - at - 8) / byteRate * 1000) / 1000 : 0;
    at += 8 + size + (size % 2);
  }
  return 0;
}
