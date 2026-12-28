"use client";

import { useEffect, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import { APP_BUILD, APP_BUILD_TIME, APP_VERSION, formatBuildId } from "@/lib/app-version";
import { APP_CHANGE_CATEGORY_LABELS, appLinkHref } from "@/lib/app-release-notes";
import {
  fetchPwaVersionInfo,
  pwaVersionUrl,
  reconcilePwaUpdate,
  type PwaVersionInfo,
} from "@/lib/pwa-update";

const CHECK_INTERVAL_MS = 15 * 60_000;
const CURRENT_INFO: PwaVersionInfo = {
  version: APP_VERSION,
  build: APP_BUILD,
  builtAt: APP_BUILD_TIME,
};

/** True only in the installed standalone app, including iOS home-screen web apps. */
function isInstalledStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  return (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Checks the same-origin static version.json while the installed PWA is open.
 * Shows a single reload hint when a newer build exists. Silent on errors and
 * inactive in normal browser tabs; no service worker, push service or storage.
 * The notes can be collapsed and "Später" hides the hint for this session only.
 */
export default function PwaUpdateNotice() {
  const [update, setUpdate] = useState<PwaVersionInfo | null>(null);
  const [reloading, setReloading] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [postponed, setPostponed] = useState<Pick<PwaVersionInfo, "version" | "build"> | null>(null);

  useEffect(() => {
    if (!isInstalledStandalone()) return;
    let cancelled = false;
    let inFlight = false;
    const controller = new AbortController();

    const check = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const remote = await fetchPwaVersionInfo(
          `${pwaVersionUrl()}?t=${Date.now()}`,
          controller.signal,
          (url, init) => fetch(url, init),
        );
        if (!cancelled) {
          setUpdate((previous) => reconcilePwaUpdate(previous, remote, CURRENT_INFO));
        }
      } catch {
        // Offline or missing file: stay silent and retry on the next check.
      } finally {
        inFlight = false;
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };

    void check();
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, []);

  // A newly detected build resets the local collapse/reload state. Postponing is
  // keyed to the build in memory, even if an intermediate check clears the hint.
  useEffect(() => {
    if (!update) return;
    setDetailsOpen(true);
    setReloading(false);
  }, [update?.build, update?.version]);

  if (!update || (postponed?.build === update.build && postponed.version === update.version)) return null;

  const hasNotes = Boolean(update.notes && update.notes.length > 0);
  const hasChanges = Boolean(update.changes && update.changes.length > 0);
  const hasDetails = hasNotes || hasChanges;

  const reload = () => {
    setReloading(true);
    try {
      const target = new URL(window.location.href);
      target.searchParams.set("reload", update.build.slice(0, 7) || "new");
      window.location.replace(target.toString());
    } catch {
      window.location.reload();
    }
  };

  return (
    <aside
      className="pwa-update-notice"
      role="status"
      aria-live="polite"
      aria-label="Neue Version verfügbar"
      data-pwa-update-notice
      data-pwa-update-version={update.version}
      data-pwa-update-build={update.build}
    >
      <div className="pwa-update-text">
        <p>
          <strong>Neue Version verfügbar:</strong> Version {update.version} · Build{" "}
          {formatBuildId(update.build)}
        </p>
        {detailsOpen && hasNotes ? (
          <ul id="pwa-update-details" className="pwa-update-changes release-notes" data-pwa-update-notes>
            {update.notes?.map((note, index) => {
              const href = appLinkHref(note.link);
              return (
                <li key={`${index}-${note.text}`} data-release-note-category={note.category}>
                  <span className={`release-category release-category-${note.category}`}>
                    {APP_CHANGE_CATEGORY_LABELS[note.category]}
                  </span>{" "}
                  {href ? <a href={href}>{note.text}</a> : note.text}
                </li>
              );
            })}
          </ul>
        ) : null}
        {detailsOpen && !hasNotes && hasChanges ? (
          <ul id="pwa-update-details" className="pwa-update-changes" data-pwa-update-notes>
            {update.changes?.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="pwa-update-actions">
        {hasDetails ? (
          <button
            type="button"
            className="pwa-update-toggle"
            onClick={() => setDetailsOpen((open) => !open)}
            aria-expanded={detailsOpen}
            aria-controls="pwa-update-details"
            data-pwa-update-toggle
          >
            {detailsOpen ? "Details ausblenden" : "Details anzeigen"}
          </button>
        ) : null}
        <button
          type="button"
          className="pwa-update-postpone"
          onClick={() => setPostponed({ build: update.build, version: update.version })}
          title="Wird beim nächsten Öffnen der App wieder angezeigt."
          data-pwa-update-postpone
        >
          Später
        </button>
        <button
          type="button"
          className="btn-with-icon pwa-update-reload"
          onClick={reload}
          disabled={reloading}
          data-pwa-update-reload
        >
          <MaterialIcon name="refresh" />
          {reloading ? "Wird neu geladen …" : "Neu laden"}
        </button>
      </div>
    </aside>
  );
}
