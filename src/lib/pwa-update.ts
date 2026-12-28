import {
  normalizeAppChangeNote,
  type AppChangeNote,
} from "./app-release-notes.ts";

export interface PwaVersionInfo {
  version: string;
  build: string;
  builtAt: string;
  /** Optional release notes for this version (shown in the update notice). */
  changes?: string[];
  /** Optional structured notes with category and app-relative deep link. */
  notes?: AppChangeNote[];
}

/** Validates the static version.json payload; invalid or partial files are ignored. */
export function parsePwaVersionInfo(raw: unknown): PwaVersionInfo | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.version !== "string" || value.version.trim() === "") return null;
  if (typeof value.build !== "string" || value.build.trim() === "") return null;
  if (typeof value.builtAt !== "string" || !Number.isFinite(Date.parse(value.builtAt))) return null;
  const changes = Array.isArray(value.changes)
    ? value.changes.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim())
    : undefined;
  const notes = Array.isArray(value.notes)
    ? value.notes
        .map((item) => normalizeAppChangeNote(item))
        .filter((item): item is AppChangeNote => item !== null)
    : undefined;
  return {
    version: value.version.trim(),
    build: value.build.trim(),
    builtAt: value.builtAt,
    ...(changes && changes.length > 0 ? { changes } : {}),
    ...(notes && notes.length > 0 ? { notes } : {}),
  };
}

function compareSemver(a: string, b: string): number {
  const parse = (text: string) => {
    const [core, pre = ""] = text.trim().split("-", 2);
    const parts = core.split(".").map((part) => Number(part));
    return { parts: parts.every(Number.isFinite) ? parts : [0, 0, 0], pre };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (left.parts[i] ?? 0) - (right.parts[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  return left.pre < right.pre ? -1 : 1;
}

/**
 * A remote build counts as newer only if its build time is later. This keeps a
 * stale cached version.json from prompting while the open build is already newer.
 */
export function isNewerPwaVersion(remote: PwaVersionInfo, current: PwaVersionInfo): boolean {
  if (remote.version === current.version && remote.build === current.build) return false;
  const remoteMs = Date.parse(remote.builtAt);
  const currentMs = Date.parse(current.builtAt);
  if (Number.isFinite(remoteMs) && Number.isFinite(currentMs) && remoteMs !== currentMs) {
    return remoteMs > currentMs;
  }
  return compareSemver(remote.version, current.version) > 0;
}

/**
 * Fetch and read the complete version file within the deadline. The caller's
 * signal also cancels the request when the component unmounts.
 */
export async function fetchPwaVersionInfo(
  url: string,
  signal: AbortSignal,
  fetcher: typeof fetch,
  timeoutMs = 8_000,
): Promise<PwaVersionInfo | null> {
  const controller = new AbortController();
  let rejectAbort: (reason: Error) => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    rejectAbort = reject;
  });
  const abort = () => {
    controller.abort();
    rejectAbort(new Error("PWA version check aborted"));
  };
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, timeoutMs);
  try {
    if (signal.aborted) abort();
    const request = async () => {
      if (controller.signal.aborted) throw new Error("PWA version check aborted");
      const response = await fetcher(url, {
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw new Error("PWA version check aborted");
      if (!response.ok) return null;
      return parsePwaVersionInfo(await response.json());
    };
    return await Promise.race([request(), aborted]);
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

/** Invalid responses leave the last confirmed notice intact. */
export function reconcilePwaUpdate(
  previous: PwaVersionInfo | null,
  remote: PwaVersionInfo | null,
  current: PwaVersionInfo,
): PwaVersionInfo | null {
  if (!remote) return previous;
  if (!isNewerPwaVersion(remote, current)) return null;
  if (previous && previous.build === remote.build && previous.version === remote.version) {
    return previous;
  }
  return remote;
}

/** Same-origin static file; works at the root and under the GitHub Pages base path. */
export function pwaVersionUrl(): string {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
  return `${basePath}/version.json`;
}
