import { z } from "zod";
import { getJson, get, readLimited } from "../http.js";
import type { Candidate, SourceOptions } from "../types.js";
import { htmlText } from "./web.js";

const repos = z.object({ items: z.array(z.object({
  full_name: z.string(), default_branch: z.string(), archived: z.boolean(), fork: z.boolean(),
  license: z.object({ spdx_id: z.string().nullable() }).nullable(), topics: z.array(z.string()).default([]),
})) });
const tree = z.object({ sha: z.string(), tree: z.array(z.object({ path: z.string(), type: z.string(), size: z.number().optional() })) });

const languages: Record<string, string> = {
  py: "python", js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", java: "java", go: "go", rs: "rust", rb: "ruby",
  c: "c", h: "c", cpp: "c++", cc: "c++", hpp: "c++", cs: "c#", php: "php", swift: "swift", kt: "kotlin", scala: "scala", sh: "shell",
  r: "r", jl: "julia", lua: "lua", pl: "perl", hs: "haskell", ex: "elixir", clj: "clojure", dart: "dart", sql: "sql", zig: "zig",
};
const ignored = /(^|\/)(node_modules|vendor|third_party|dist|build|target|\.[^/]+|__pycache__|migrations|generated)\/|\.min\.|\.d\.ts$|[._-](pb|generated)\./i;

export function codeLanguage(path: string): string | null {
  if (ignored.test(path)) return null;
  return languages[/\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? ""] ?? null;
}

/** Files that look generated, or that contain live-looking credentials, do not belong in training data. */
export function unusableCode(text: string): boolean {
  return text.includes("\0") || text.split("\n").some(line => line.length > 1000) ||
    /\b(auto-?generated|do not edit)\b/i.test(text.slice(0, 500)) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36}\b|\bsk-[A-Za-z0-9_-]{32,}|\bxox[abp]-[\w-]{20,}/.test(text);
}

/** Source files from licensed GitHub repositories. The variant filters by language. */
export async function* github({ query, variant, perGroup = 20 }: SourceOptions): AsyncGenerator<Candidate> {
  const headers: Record<string, string> = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const api = (path: string) => getJson(`https://api.github.com${path}`, { headers });
  const q = `${query}${variant ? ` language:${variant}` : ""} fork:false archived:false`;
  for (let page = 1; page <= 10; page++) {
    const { items } = repos.parse(await api(`/search/repositories?${new URLSearchParams({ q, per_page: "100", page: String(page) })}`));
    for (const repo of items) {
      const license = repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? repo.license.spdx_id : null;
      if (!license) continue; // No license means no permission to reuse the code.
      const listing = tree.parse(await api(`/repos/${repo.full_name}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`));
      const files = listing.tree.flatMap(file => {
        const language = codeLanguage(file.path);
        return file.type === "blob" && language && (!variant || language === variant.toLowerCase()) &&
          (file.size ?? 0) >= 200 && (file.size ?? 0) <= 100_000 ? [{ path: file.path, language }] : [];
      });
      for (const { path, language } of files.slice(0, perGroup)) {
        const encoded = path.split("/").map(encodeURIComponent).join("/");
        // Pinned to the tree's commit so the recorded source matches the text.
        const response = await get(`https://raw.githubusercontent.com/${repo.full_name}/${listing.sha}/${encoded}`);
        if (!response.ok) { await response.body?.cancel(); continue; }
        const text = (await readLimited(response, 200_000)).toString("utf8");
        if (unusableCode(text)) continue;
        yield { fields: { text, language, path, repo: repo.full_name, topics: repo.topics }, whole: true, license,
          attribution: repo.full_name, group: repo.full_name,
          source: `https://github.com/${repo.full_name}/blob/${listing.sha}/${encoded}` };
      }
    }
    if (items.length < 100) return;
  }
}

const owner = z.object({ display_name: z.string().optional() }).optional();
const questions = z.object({ has_more: z.boolean(), backoff: z.number().optional(), items: z.array(z.object({
  question_id: z.number(), title: z.string(), body: z.string(), tags: z.array(z.string()), score: z.number(), link: z.string(),
  accepted_answer_id: z.number().optional(), content_license: z.string().optional(), owner,
})) });
const answers = z.object({ backoff: z.number().optional(), items: z.array(z.object({
  answer_id: z.number(), body: z.string(), score: z.number(), content_license: z.string().optional(), owner })) });

/** Questions with their accepted answers, tagged by topic. The variant is the site, such as cooking. */
export async function* stackexchange({ query, variant = "stackoverflow" }: SourceOptions): AsyncGenerator<Candidate> {
  if (!/^[\w.]+$/.test(variant)) throw new Error("Invalid Stack Exchange site.");
  const api = (path: string, params: Record<string, string>) =>
    getJson(`https://api.stackexchange.com/2.3${path}?${new URLSearchParams({ site: variant, filter: "withbody", ...params })}`, { delay: 1000 });
  for (let page = 1; page <= 25; page++) {
    const result = questions.parse(await api("/search/advanced", {
      q: query, accepted: "True", sort: "votes", order: "desc", pagesize: "50", page: String(page) }));
    const ids = result.items.flatMap(item => item.accepted_answer_id ?? []);
    const found = ids.length ? answers.parse(await api(`/answers/${ids.join(";")}`, { pagesize: "100" })).items : [];
    const byId = new Map(found.map(answer => [answer.answer_id, answer]));
    for (const item of result.items) {
      const answer = byId.get(item.accepted_answer_id ?? -1);
      if (!answer) continue;
      const license = [...new Set([item.content_license, answer.content_license])];
      yield { fields: { title: htmlText(item.title), question: htmlText(item.body), answer: htmlText(answer.body), tags: item.tags,
        question_score: item.score, answer_score: answer.score }, whole: true, source: item.link,
        license: license.length === 1 ? license[0] ?? null : license.filter(Boolean).sort()[0] ?? null,
        attribution: [...new Set([item.owner?.display_name, answer.owner?.display_name])].filter(Boolean).map(name => htmlText(name!)).join(", ") || null,
        group: item.link };
    }
    if (!result.has_more) return;
  }
}
