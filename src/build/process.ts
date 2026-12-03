import { createHash } from "node:crypto";

export const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** Splits text into chunks of at most `max` characters, preferring paragraph then sentence boundaries. */
export function chunkText(text: string, max: number): string[] {
  const pieces = text.split(/\n+/).flatMap(paragraph => {
    if (paragraph.length <= max) return [paragraph];
    return (paragraph.match(/[^.!?।。]+[.!?।。]*\s*|[.!?।。]+\s*/g) ?? [paragraph]).flatMap(sentence => {
      const parts: string[] = [];
      let rest = sentence;
      while (rest.length > max) {
        const space = rest.lastIndexOf(" ", max);
        let cut = space > 0 ? space : max;
        // Do not cut a surrogate pair in half.
        if (cut > 1 && /[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
        parts.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      return [...parts, rest];
    });
  }).map(piece => piece.trim()).filter(Boolean);
  const chunks: string[] = [];
  for (const piece of pieces) {
    const last = chunks.at(-1);
    if (last !== undefined && last.length + piece.length + 1 <= max) chunks[chunks.length - 1] = `${last}\n${piece}`;
    else chunks.push(piece);
  }
  return chunks;
}

/** Stable identity ignoring case and whitespace, used for deduplication. */
export const fingerprint = (fields: Record<string, unknown>) =>
  sha256(JSON.stringify(fields).normalize("NFKC").toLowerCase().replace(/(\\n|\s)+/g, " "));

export type Split = "train" | "validation" | "test";

/** Assigns whole groups to splits so related examples never leak between train and evaluation. */
export function assignSplits(groups: string[], ratios: { validation: number; test: number }, seed: string): Map<string, Split> {
  const sizes = new Map<string, number>();
  for (const group of groups) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  const ordered = [...sizes].map(([group, size]) => ({ group, size, key: sha256(`${seed}:${group}`) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  const quota = { test: Math.round(groups.length * ratios.test), validation: Math.round(groups.length * ratios.validation) };
  const result = new Map<string, Split>();
  for (const { group, size } of ordered) {
    const split = (["test", "validation"] as const).find(name => size <= quota[name]);
    if (split) quota[split] -= size;
    result.set(group, split ?? "train");
  }
  return result;
}
