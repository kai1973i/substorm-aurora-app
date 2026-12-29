"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildSubstormOnsetStatus,
  type OnsetLiveDataResult,
  type OnsetModelLoadState,
  type OnsetModelSet,
} from "@/lib/substorm-onset";
import {
  buildOnsetHistory,
  type OnsetHistoryComputationState,
  type OnsetHistoryResult,
} from "@/lib/substorm-onset-history";
import {
  ONSET_ARCHIVE_DEFAULT_URL,
  fetchOnsetArchive,
  type OnsetArchiveState,
} from "@/lib/substorm-onset-archive";
import {
  parseOnsetVerification,
  type OnsetVerification,
} from "@/lib/substorm-onset-verification";
import {
  ONSET_VERIFICATION_DATA_URL,
  fetchJsonWithEmbeddedFallback,
} from "@/lib/data-links";
import onsetVerificationRaw from "../../public/data/onset-verification.json";
import { buildOnsetSummary } from "@/lib/substorm-onset-summary";
import { onsetHoldoutBaseRates } from "@/lib/substorm-onset-holdout";
import type {
  OnsetHistoryWorkerRequest,
  OnsetHistoryWorkerResponse,
} from "@/lib/substorm-onset-worker-types";
import OnsetCard from "@/components/OnsetCard";
import OnsetHistoryCard from "@/components/OnsetHistoryCard";
import MaterialIcon from "@/components/MaterialIcon";

const ONSET_VERIFICATION_FALLBACK = parseOnsetVerification(onsetVerificationRaw as unknown);

export interface OnsetLiveSectionProps {
  live: OnsetLiveDataResult;
  fetchedAtIso: string | null;
  nowMs: number;
  models: OnsetModelSet | null;
  modelState: OnsetModelLoadState;
  status: ReturnType<typeof buildSubstormOnsetStatus>;
  onRetryModels: () => void;
}

export interface OnsetSummaryCardProps {
  status: ReturnType<typeof buildSubstormOnsetStatus>;
  modelState: OnsetModelLoadState;
  onRetryModels: () => void;
  onOpenDetails: () => void;
}

function compactPct(value: number): string {
  if (!Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} %`;
}

/** Compact Onset traffic light for the overview; no history or worker work. */
export function OnsetSummaryCard({
  status,
  onRetryModels,
  onOpenDetails,
}: OnsetSummaryCardProps) {
  const summary =
    status.status === "ok" && status.probabilities
      ? buildOnsetSummary({
          probabilities: status.probabilities,
          history: null,
          baseRates: onsetHoldoutBaseRates(),
        })
      : null;

  const labels = {
    under: "Unter Schwelle",
    mixed: "Beobachten",
    over: "Erhöhtes Modellsignal",
  };
  const available = summary !== null;

  return (
    <article
      id="onset-ampel"
      className="card onset-card onset-summary-card"
      aria-label="Kompakte experimentelle Substurm-Onset-Ampel"
      data-onset-summary
      data-onset-summary-status={status.status}
      data-onset-ampel-state={summary?.overall ?? "unavailable"}
      data-onset-experimental
    >
      <div className="onset-head">
        <div>
          <div className="card-label">Experimentell · kein amtlicher Alarm</div>
          <h3>Substurm-Onset-Ampel (15 / 30 / 60 min)</h3>
        </div>
        <button
          type="button"
          className="linklike"
          onClick={onOpenDetails}
          data-onset-open-details
        >
          Details unter Daten &amp; Modelle
        </button>
      </div>

      {available && summary ? (
        <div className="onset-body">
          <div
            className={`onset-summary-layout onset-summary-${summary.overall}`}
            data-onset-summary-state={summary.overall}
          >
            <div className="onset-summary-status" role="status" aria-live="polite">
              <span className="onset-summary-dot" aria-hidden="true" />
              <strong>{labels[summary.overall]}</strong>
              <span>Gesamtstatus</span>
            </div>
            <div className="onset-summary-horizons" aria-label="Onset-Gesamtstatus je Horizont">
              {[15, 30, 60].map((horizon) => {
                const hs = summary.horizons[horizon as 15 | 30 | 60];
                return (
                  <div
                    className={`onset-summary-horizon onset-summary-horizon-${hs.verdict}`}
                    key={horizon}
                    data-onset-summary-horizon={horizon}
                    data-onset-summary-verdict={hs.verdict}
                  >
                    <strong>{horizon} min</strong>
                    <span>
                      {hs.verdict === "under"
                        ? "Unter Schwelle"
                        : hs.verdict === "mixed"
                          ? "Modelle uneins"
                          : "Beide über Schwelle"}
                    </span>
                    <small>
                      LGBM/XGB {compactPct(hs.lightgbm)} / {compactPct(hs.xgboost)}
                    </small>
                  </div>
                );
              })}
            </div>
          </div>
          <details className="overview-fold">
            <summary>
              Hinweise zur Lesart
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
            <p className="muted onset-summary-note">
              Eigene Modellschwellen je Horizont und Modell; keine Mittelung ersetzt diese
              Schwellen. Keine lokale Sichtvorhersage. Kein amtlicher Alarm.
            </p>
          </details>
        </div>
      ) : (
        <div className="onset-body">
          <div className="onset-summary-unavailable" role="status" aria-live="polite">
            <span className="onset-summary-unavailable-dot" aria-hidden="true" />
            <strong>Keine Ampelbewertung</strong>
            <span>
              {status.status === "stale"
                ? "SWPC-Daten veraltet"
                : status.status === "model_error"
                  ? "Modell nicht verfügbar"
                  : status.status === "loading"
                    ? "Modell wird geladen"
                    : "Eingaben fehlen oder sind fehlerhaft"}
            </span>
          </div>
          {status.status === "model_error" ? (
            <button type="button" className="btn-with-icon onset-retry" onClick={onRetryModels}>
              <MaterialIcon name="refresh" />
              Modell erneut laden
            </button>
          ) : null}
          <p className="muted onset-summary-note">
            Keine lokale Sichtvorhersage. Kein amtlicher Alarm.
          </p>
        </div>
      )}
    </article>
  );
}

/**
 * Coordinates the Onset tile and its history card (second, v5 model in the
 * collapsed details area): shared model loading, status builder, reconstructed
 * history in a Web Worker (with main-thread fallback), archive and verification fetch.
 * Mounted only when the details area is opened; model loading is shared by the parent.
 */
export default function OnsetLiveSection({
  live,
  fetchedAtIso,
  nowMs,
  models,
  modelState,
  status,
  onRetryModels,
}: OnsetLiveSectionProps) {
  const [history, setHistory] = useState<OnsetHistoryResult | null>(null);
  const [historyState, setHistoryState] = useState<OnsetHistoryComputationState>("idle");
  const [historyError, setHistoryError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const workerRef = useRef<Worker | null>(null);
  const workerDisabledRef = useRef(false);

  const [archiveState, setArchiveState] = useState<OnsetArchiveState>({
    archive: null,
    loading: true,
    error: null,
    unavailable: false,
  });
  const [verification, setVerification] = useState<OnsetVerification | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  // Reconstruct the last 24 h in a Web Worker; fall back to a deferred main-thread run.
  useEffect(() => {
    const data = live.data;
    if (!data || modelState !== "ready" || !models) {
      setHistory(null);
      setHistoryState("idle");
      setHistoryError(null);
      return;
    }
    let cancelled = false;
    const requestId = ++requestIdRef.current;
    setHistoryState("computing");
    setHistoryError(null);

    const computeMainThread = () => {
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        try {
          const result = buildOnsetHistory({ data, models });
          if (cancelled) return;
          setHistory(result);
          setHistoryState("ok");
        } catch (error) {
          if (cancelled) return;
          setHistoryError(
            error instanceof Error ? error.message : "Verlauf konnte nicht berechnet werden.",
          );
          setHistoryState("error");
        }
      }, 0);
      return () => window.clearTimeout(timer);
    };

    let fallbackCleanup: (() => void) | null = null;
    let usedWorker = false;
    if (!workerDisabledRef.current && typeof Worker !== "undefined") {
      try {
        if (!workerRef.current) {
          workerRef.current = new Worker(
            new URL("../workers/onset-history.worker.ts", import.meta.url),
          );
        }
        const worker = workerRef.current;
        worker.onmessage = (event: MessageEvent<OnsetHistoryWorkerResponse>) => {
          const message = event.data;
          if (!message || message.id !== requestIdRef.current || cancelled) return;
          if (message.ok) {
            setHistory(message.history);
            setHistoryState("ok");
            setHistoryError(null);
          } else {
            // The worker could not load or run the models; fall back to the main thread.
            workerDisabledRef.current = true;
            worker.onmessage = null;
            worker.terminate();
            workerRef.current = null;
            if (!cancelled) fallbackCleanup = computeMainThread();
          }
        };
        worker.onerror = () => {
          workerDisabledRef.current = true;
          worker.onmessage = null;
          worker.terminate();
          workerRef.current = null;
          if (!cancelled && fallbackCleanup === null) fallbackCleanup = computeMainThread();
        };
        const request: OnsetHistoryWorkerRequest = { id: requestId, data, models };
        worker.postMessage(request);
        usedWorker = true;
      } catch {
        workerDisabledRef.current = true;
        usedWorker = false;
      }
    }
    if (!usedWorker) fallbackCleanup = computeMainThread();

    return () => {
      cancelled = true;
      fallbackCleanup?.();
    };
  }, [live.data, models, modelState]);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  // Archive: public file on the orphan branch `onset-log` (override via env for previews).
  const archiveUrl = process.env.NEXT_PUBLIC_ONSET_ARCHIVE_URL ?? ONSET_ARCHIVE_DEFAULT_URL;
  useEffect(() => {
    let cancelled = false;
    setArchiveState((previous) => ({ ...previous, loading: true }));
    fetchOnsetArchive(archiveUrl).then((result) => {
      if (cancelled) return;
      if (result.archive) {
        setArchiveState({ archive: result.archive, loading: false, error: null, unavailable: false });
      } else {
        setArchiveState((previous) => ({
          archive: previous.archive,
          loading: false,
          error: result.error,
          unavailable: result.unavailable,
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [archiveUrl, fetchedAtIso]);

  // Daily OMNI-AL verification file from the data repository with embedded fallback.
  const verificationUrl = useMemo(() => {
    const configured = process.env.NEXT_PUBLIC_ONSET_VERIFICATION_URL;
    if (configured) return configured;
    return ONSET_VERIFICATION_DATA_URL;
  }, []);
  useEffect(() => {
    let cancelled = false;
    fetchJsonWithEmbeddedFallback({
      url: verificationUrl,
      embedded: ONSET_VERIFICATION_FALLBACK,
      parse: parseOnsetVerification,
    }).then((result) => {
      if (cancelled) return;
      setVerification(result.value);
      setVerificationError(result.value ? null : result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [verificationUrl, fetchedAtIso]);

  const summary = useMemo(() => {
    if (!status.probabilities) return null;
    return buildOnsetSummary({
      probabilities: status.probabilities,
      history,
      baseRates: onsetHoldoutBaseRates(),
    });
  }, [status.probabilities, history]);

  return (
    <div className="onset-live-section">
      <OnsetCard
        status={status}
        modelState={modelState}
        summary={summary}
        historyReady={historyState === "ok" && history !== null}
        onRetryModels={onRetryModels}
      />
      <OnsetHistoryCard
        live={live}
        status={status}
        models={models}
        modelState={modelState}
        reconstructed={history}
        historyState={historyState}
        historyError={historyError}
        archiveState={archiveState}
        verification={verification}
        verificationError={verificationError}
        nowMs={nowMs}
        onRetryModels={onRetryModels}
      />
    </div>
  );
}
