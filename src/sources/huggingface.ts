import { z } from "zod";
import { getJson } from "../http.js";
import type { Candidate } from "../types.js";

const server = "https://datasets-server.huggingface.co";
const splitsSchema = z.object({ splits: z.array(z.object({ config: z.string(), split: z.string() })).min(1) });
const rowsSchema = z.object({
  num_rows_total: z.number(),
  rows: z.array(z.object({ row_idx: z.number(), row: z.record(z.unknown()), truncated_cells: z.array(z.string()) })),
});
const infoSchema = z.object({ cardData: z.object({ license: z.union([z.string(), z.array(z.string())]).nullish() }).nullish() });

const mediaCell = z.object({ src: z.string().url(), type: z.string().optional() });

/** Audio cells are [{src, type}] and image cells are {src, height, width}. */
export function findMedia(row: Record<string, unknown>) {
  for (const [key, value] of Object.entries(row)) {
    const cell = mediaCell.safeParse(Array.isArray(value) ? value[0] : value);
    if (cell.success) return { key, url: cell.data.src };
  }
  return null;
}

/** Streams rows from an existing public dataset. `spec` is "owner/name" or "owner/name#config". */
export async function* huggingface(spec: string, wantMedia = false): AsyncGenerator<Candidate> {
  const [id, config] = spec.split("#");
  if (!/^[\w][\w.-]*(\/[\w][\w.-]*)?$/.test(id)) throw new Error(`Invalid Hugging Face dataset: ${id}`);
  const info = infoSchema.parse(await getJson(`https://huggingface.co/api/datasets/${id}`));
  const license = [info.cardData?.license ?? []].flat().join(", ") || null;
  const { splits } = splitsSchema.parse(await getJson(`${server}/splits?${new URLSearchParams({ dataset: id })}`));
  const selected = splits.filter(split => split.config === (config ?? splits[0].config));
  if (!selected.length) throw new Error(`No config "${config}" in ${id}. Available: ${[...new Set(splits.map(s => s.config))].join(", ")}`);
  for (const split of selected) {
    for (let offset = 0, total = 1; offset < total; offset += 100) {
      const page = rowsSchema.parse(await getJson(`${server}/rows?${new URLSearchParams({
        dataset: id, config: split.config, split: split.split, offset: String(offset), length: "100" })}`));
      total = page.num_rows_total;
      for (const { row, row_idx, truncated_cells } of page.rows) {
        if (truncated_cells.length) continue; // Never emit silently shortened values.
        const media = wantMedia ? findMedia(row) : null;
        if (wantMedia && !media) throw new Error(`${id} has no audio or image column.`);
        const fields = media ? Object.fromEntries(Object.entries(row).filter(([name]) => name !== media.key)) : row;
        const key = `${split.config}/${split.split}/${row_idx}`;
        yield { fields, ...(media ? { mediaUrl: media.url } : {}), source: `https://huggingface.co/datasets/${id}#${key}`, license, attribution: id,
          group: `${id}/${key}`, explicit: true, whole: true };
      }
    }
  }
}
