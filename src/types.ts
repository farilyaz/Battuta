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
};

export type DatasetType = "text" | "voice" | "audio" | "image";

export type SourceOptions = { query: string; lang: string };
