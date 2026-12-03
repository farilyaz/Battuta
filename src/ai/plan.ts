import { z } from "zod";
import { parseSource, sources } from "../sources/index.js";
import { datasetTypes } from "../types.js";
import type { Ai } from "./client.js";

const identifier = z.string().regex(/^[A-Za-z_]\w*$/);
const planSchema = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/),
  type: z.enum(datasetTypes),
  query: z.string().trim().min(1).max(200),
  count: z.number().int().min(1).max(1_000_000),
  from: z.array(z.string()).min(1).max(8),
  classes: z.array(z.string().trim().min(1)).max(100).nullish(),
  labels: z.array(z.object({ name: identifier, values: z.array(z.string().min(1)).min(2).nullish(), instruction: z.string().nullish() })
    .refine(label => label.values || label.instruction, "needs values or instruction")).max(10).nullish(),
  keep: z.string().nullish(),
  notes: z.string().nullish(),
});
export type Plan = z.infer<typeof planSchema>;

/** Turns a plain-language request into build options, limited to sources that exist. */
export async function makePlan(ai: Ai, request: string): Promise<Plan> {
  const schema = planSchema.superRefine((plan, context) => {
    for (const spec of plan.from) {
      // URLs and dataset ids are only used if the person wrote them; a model may invent them.
      if (/^(https?:\/\/|hf:)/.test(spec)) {
        if (!request.includes(spec.replace(/^hf:/, ""))) context.addIssue({ code: "custom", path: ["from"], message: `${spec} is not in the request` });
        continue;
      }
      const name = parseSource(spec)?.name ?? "";
      const source = Object.hasOwn(sources, name) ? sources[name] : undefined;
      if (!source) context.addIssue({ code: "custom", path: ["from"], message: `unknown source ${spec}` });
      else if (!source.types.includes(plan.type)) context.addIssue({ code: "custom", path: ["from"], message: `${name} has no ${plan.type} data` });
      else if (source.manual && !request.toLowerCase().includes(name)) context.addIssue({ code: "custom", path: ["from"], message: `${name} must be named in the request` });
    }
  });
  const catalog = Object.entries(sources).map(([name, source]) =>
    `${name}${source.variant ? `[@${source.variant}]` : ""} (${source.types.join(", ")}): ${source.about}`).join("\n");
  return ai.json({
    system: `You plan machine learning datasets. Available sources:
${catalog}
hf:owner/name (any type) or a full URL, only if the request contains it.

Reply with only JSON:
{"name": "short-kebab-name", "type": "text|code|image|audio|voice", "query": "default search words",
 "count": 100, "from": ["source", "source@variant", "source@variant:own search words"],
 "classes": ["cat", "dog"] or null, "labels": [{"name": "sentiment", "values": ["positive", "negative"]}] or null,
 "keep": "condition every example must satisfy" or null, "notes": "limits the person should know" or null}

- from entries may repeat a source with different search words to widen coverage. Search words must be short keywords in the source's language.
- classes: use when each class can be searched for by name, such as objects or species. One balanced search runs per class and sets the label field, so source search words must then be omitted.
- labels: use when a model must read each example to label it. Give values for classification, or instruction for free text.
- keep: use when search alone would return off-topic examples.
- If no source fits well, choose the closest and say what is missing in notes. Use 100 when the request gives no count.`,
    text: request,
  }, schema);
}
