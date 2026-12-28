/** Display names for SWPC source IDs; stored identifiers stay unchanged. */

export function sourceDisplayName(source: string | null | undefined): string {
  if (!source) return "–";
  return source === "SOLAR1" ? "SOLAR-1" : source;
}
