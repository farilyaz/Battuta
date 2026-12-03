export const policies = ["permissive", "open", "any"] as const;
export type Policy = (typeof policies)[number];

/** Classifies a license label. Anything unrecognised is "unknown" rather than assumed usable. */
export function classifyLicense(label: string | null): "permissive" | "sharealike" | "restricted" | "unknown" {
  const text = (label ?? "").toLowerCase().replace(/[\s_]+/g, "-");
  if (!text) return "unknown";
  if (/(^|-)(nc|nd)(-|$)|noncommercial|no-?deriv/.test(text)) return "restricted";
  if (/^cc-by-sa(-|$)|^(gfdl|gpl|lgpl|agpl|odbl|mpl|epl)/.test(text)) return "sharealike";
  if (/^(cc0|pd|pdm)(-|$)|^public-domain|^cc-by(-\d|$)|^(mit|apache|bsd|isc|zlib|0bsd|unlicense|odc-by|pddl)(-|$)/.test(text)) return "permissive";
  return "unknown";
}

export function licenseAllowed(label: string | null, policy: Policy): boolean {
  if (policy === "any") return true;
  const kind = classifyLicense(label);
  return kind === "permissive" || (policy === "open" && kind === "sharealike");
}
