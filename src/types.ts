import type { Policy } from "./license.js";

/** One candidate example. `group` ties together examples that must share a split. */
export type Candidate = {
  fields: Record<string, unknown>;
  source: string;
  license: string | null;
  attribution: string | null;
  group: string;
  mediaUrl?: string;
  /** Set when the user named this exact source, so an unknown license is recorded, not rejected. */
  explicit?: boolean;
  /** A complete record, such as a table row or code file, that must not be cut into chunks. */
  whole?: boolean;
};

export const datasetTypes = ["text", "code", "image", "audio", "voice"] as const;
export type DatasetType = (typeof datasetTypes)[number];

export type SourceOptions = {
  query: string;
  /** The part after "@", such as a language or Stack Exchange site. */
  variant?: string;
  lang?: string;
  type: DatasetType;
  policy: Policy;
  perGroup?: number;
  web: { maxPages: number; follow?: string; item?: string; select: Record<string, string> };
  warn: (message: string) => void;
};
