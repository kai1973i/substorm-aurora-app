"use client";

import { useEffect, useState } from "react";
import {
  analyzePositiveBay,
  fetchPositiveBay,
  isNightSector,
  POSITIVE_BAY_ACTIVE_MINUTES,
  POSITIVE_BAY_EVENT_MIN_STATIONS,
  POSITIVE_BAY_STATIONS,
  POSITIVE_BAY_THRESHOLD_NT,
  positiveBayState,
  type PositiveBayState,
} from "@/lib/positive-bay";
import { readPositiveBayStored, type PositiveBaySnapshot } from "@/lib/positive-bay-store";

function fmtClock(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "–";
  return (
    new Date(ms).toLocaleTimeString("de-DE", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function fmtSigned(x: number | null): string {
  if (x === null || !Number.isFinite(x)) return "–";
  const s = Math.abs(x).toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${x >= 0 ? "+" : "−"}${s}`;
}

interface OverviewState {
  state: PositiveBayState;
  now: number;
  nightCodes: string[];
}

/**
 * Compact positive-bay status for the overview tab, so the status is visible
 * without scrolling to "Daten & Modelle". Shows the cached last valid state
 * immediately and refreshes every 2 minutes. The full card owns the local
 * 7-day history and the 24-hour chart.
 */
export default function PositiveBayOverview({ onOpenDetails }: { onOpenDetails: () => void }) {
  const [status, setStatus] = useState<OverviewState | null>(null);
  const [snapshot, setSnapshot] = useState<PositiveBaySnapshot | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const stored = readPositiveBayStored();
    setSnapshot(stored.snapshot);
    let cancelled = false;
    const load = async () => {
      try {
        const now = Date.now();
        const data = await fetchPositiveBay(now);
        if (cancelled) return;
        if (data.series.length === 0) {
          setFailed(true);
          return;
        }
        const analysis = analyzePositiveBay(data.series, now);
        const state = positiveBayState(analysis, now);
        setStatus({
          state,
          now,
          nightCodes: POSITIVE_BAY_STATIONS.filter((s) => isNightSector(s.longitude, now)).map(
            (s) => s.code,
          ),
        });
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 120_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const state = status?.state ?? null;
  const indexNow = state ? state.indexNow : snapshot?.indexNow ?? null;
  const indexTime = state ? state.indexTime : snapshot?.indexTime ?? null;
  const strong = state
    ? state.strongStationCountNow
    : snapshot?.strongStationCountNow ?? 0;
  const nightCodes =
    status?.nightCodes ??
    POSITIVE_BAY_STATIONS.filter((s) =>
      isNightSector(s.longitude, snapshot?.savedAt ?? indexTime ?? 0),
    ).map((s) => s.code);
  const active = state ? state.active : snapshot?.active ?? false;
  const elevated = state ? state.elevated : snapshot?.elevated ?? false;
  const eventAgeMinutes =
    state?.eventAgeMinutes ?? snapshot?.eventAgeMinutes ?? null;
  const recentEvent =
    active &&
    eventAgeMinutes !== null &&
    eventAgeMinutes >= 0 &&
    eventAgeMinutes <= POSITIVE_BAY_ACTIVE_MINUTES;
  const elevatedEnough = elevated && strong >= POSITIVE_BAY_EVENT_MIN_STATIONS;
  const staleMinutes =
    indexTime !== null ? Math.max(0, Math.round(((status?.now ?? snapshot?.savedAt ?? indexTime) - indexTime) / 60_000)) : null;
  const stale = staleMinutes === null || staleMinutes > 90;
  const ageMinutes = state?.ageMinutes ?? null;
  const isStale = state ? ageMinutes === null || ageMinutes > 90 : stale;
  const hasData = indexTime !== null || status !== null;

  return (
    <div className="card" style={{ marginTop: 14 }} data-pbi-overview>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <p className="card-label" style={{ marginBottom: 2 }}>
            Positivbucht-Index · Gegenprobe
          </p>
          <p style={{ margin: 0 }} data-pbi-overview-status>
            {!hasData ? (
              <span className="muted">Status wird geladen …</span>
            ) : isStale ? (
              <strong>
                Keine aktuellen Daten
                {indexNow !== null ? ` · Index zuletzt ${fmtSigned(indexNow)} nT` : ""}
                {indexTime !== null ? ` (${fmtClock(indexTime)})` : ""}
              </strong>
            ) : elevatedEnough ? (
              <strong>
                Positivbucht aktiv · Index {fmtSigned(indexNow)} nT · {strong}{" "}
                {strong === 1 ? "Station" : "Stationen"} ≥ {POSITIVE_BAY_THRESHOLD_NT} nT
              </strong>
            ) : recentEvent ? (
              <strong>
                Positivbucht vor Kurzem erkannt · Index {fmtSigned(indexNow)} nT · Stand{" "}
                {fmtClock(indexTime)}
              </strong>
            ) : elevated ? (
              <strong>
                Index über Schwelle, kein Ereignis · {fmtSigned(indexNow)} nT · nur {strong}{" "}
                {strong === 1 ? "Station" : "Stationen"} ≥ {POSITIVE_BAY_THRESHOLD_NT} nT
                {" "}
                (Ereignis ab {POSITIVE_BAY_EVENT_MIN_STATIONS})
              </strong>
            ) : (
              <strong>
                Keine Positivbucht aktiv · Index {fmtSigned(indexNow)} nT · Stand{" "}
                {fmtClock(indexTime)}
              </strong>
            )}
          </p>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Nachtsektor jetzt:{" "}
            {nightCodes.length > 0 ? nightCodes.join(", ") : "keine Station"}
            {!hasData
              ? ""
              : ` · ${strong} ${strong === 1 ? "Station" : "Stationen"} ab ${POSITIVE_BAY_THRESHOLD_NT} nT`}
            {failed ? " · Aktualisierung fehlgeschlagen" : ""}
            {snapshot && !state ? " · gespeicherter Stand" : ""}
          </p>
        </div>
        <button type="button" className="chip" onClick={onOpenDetails}>
          Details in Daten &amp; Modelle
        </button>
      </div>
    </div>
  );
}
