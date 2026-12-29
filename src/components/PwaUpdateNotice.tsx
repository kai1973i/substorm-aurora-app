"use client";

import { useEffect, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import {
  APP_BUILD,
  APP_BUILD_SEQUENCE,
  APP_BUILD_TIME,
  APP_VERSION,
  formatBuildId,
} from "@/lib/app-version";
import { APP_CHANGE_CATEGORY_LABELS, appLinkHref } from "@/lib/app-release-notes";
import {
  fetchPwaVersionInfo,
  pwaReloadUrl,
  pwaVersionUrl,
  reconcilePwaUpdate,
  type PwaVersionInfo,
} from "@/lib/pwa-update";

const CHECK_INTERVAL_MS = 15 * 60_000;
const MIN_CHECK_SPACING_MS = 60_000;
const RELOAD_FALLBACK_MS = 10_000;
const CURRENT_INFO: PwaVersionInfo = {
  version: APP_VERSION,
  build: APP_BUILD,
  builtAt: APP_BUILD_TIME,
  ...(APP_BUILD_SEQUENCE !== null ? { sequence: APP_BUILD_SEQUENCE } : {}),
};

/**
 * Checks the same-origin static version.json while the app is open, in normal
 * browser tabs and in the installed PWA. Return events are throttled to one
 * request per minute and the regular interval is 15 minutes. Shows a single
 * reload hint when a newer deployment exists. Silent on errors; no service
 * worker registration, push service or storage. The notes can be collapsed
 * and "Später" hides the hint for this session only.
 */
export default function PwaUpdateNotice() {
  const [update, setUpdate] = useState<PwaVersionInfo | null>(null);
  const [reloading, setReloading] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [postponed, setPostponed] = useState<Pick<PwaVersionInfo, "version" | "build"> | null>(null);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let lastCheckAt = 0;
    const controller = new AbortController();

    const check = async (force = false) => {
      if (cancelled || inFlight) return;
      const now = Date.now();
      if (!force && now - lastCheckAt < MIN_CHECK_SPACING_MS) return;
      lastCheckAt = now;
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
    const onPageShow = () => void check();
    const onFocus = () => {
      if (document.visibilityState === "visible") void check();
    };
    const onOnline = () => void check(true);
    const onInterval = () => {
      if (document.visibilityState === "visible") void check(true);
    };

    void check(true);
    const timer = window.setInterval(onInterval, CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  // A newly detected build resets the local collapse/reload state. Postponing is
  // keyed to the build in memory, even if an intermediate check clears the hint.
  useEffect(() => {
    if (!update) return;
    setDetailsOpen(true);
    setReloading(false);
  }, [update?.build, update?.version]);

  useEffect(() => {
    if (!reloading) return;
    const timer = window.setTimeout(() => setReloading(false), RELOAD_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [reloading]);

  if (!update || (postponed?.build === update.build && postponed.version === update.version)) return null;

  const hasNotes = Boolean(update.notes && update.notes.length > 0);
  const hasChanges = Boolean(update.changes && update.changes.length > 0);
  const hasDetails = hasNotes || hasChanges;

  const reload = () => {
    setReloading(true);
    try {
      window.location.replace(pwaReloadUrl(window.location.href, update.build));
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
