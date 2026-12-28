/** Labels for archived source values including IMAP/ACE backup markers. */

export interface SourceBackupFlags {
  source: string | null;
  imapBackup?: boolean;
  aceBackup?: boolean;
}

/** Display name for archived source values; archive literals stay unchanged. */
export function sourceDisplayName(source: string): string {
  return source === "SOLAR1" ? "SOLAR-1" : source;
}

/** Combine the base source with explicit backup markers; never duplicate IMAP or ACE. */
export function sourceBackupLabel(
  source: string | null | undefined,
  imapBackup?: boolean,
  aceBackup?: boolean,
): string {
  if (!source) return "–";
  const parts = [sourceDisplayName(source)];
  if (imapBackup && source !== "IMAP") parts.push("IMAP-Backup");
  if (aceBackup && source !== "ACE") parts.push("ACE-Backup");
  return parts.join(" + ");
}

/** Count source labels over points; e.g. "SOLAR-1 + IMAP-Backup (12 Ausgaben) · ACE". */
export function sourceBackupSummary(points: readonly SourceBackupFlags[]): string {
  const counts = new Map<string, number>();
  for (const point of points) {
    if (!point.source) continue;
    const label = sourceBackupLabel(point.source, point.imapBackup, point.aceBackup);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (counts.size === 0) return "–";
  return Array.from(counts.entries())
    .map(([label, count]) => (count === 1 ? label : `${label} (${count} Ausgaben)`))
    .join(" · ");
}

export function hasBackupMarker(points: readonly SourceBackupFlags[], kind: "imap" | "ace"): boolean {
  return points.some((point) => (kind === "imap" ? point.imapBackup : point.aceBackup) === true);
}
