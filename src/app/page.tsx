"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import LineChart from "@/components/LineChart";
import AuroralOvalChart from "@/components/AuroralOvalChart";
import LiveMagnetometers from "@/components/LiveMagnetometers";
import PositiveBayIndex from "@/components/PositiveBayIndex";
import PositiveBayOverview from "@/components/PositiveBayOverview";
import LocalVisibility from "@/components/LocalVisibility";
import ValidationTab from "@/components/ValidationTab";
import OnsetLiveSection, { OnsetSummaryCard } from "@/components/OnsetLiveSection";
import ActivityForecastSection, { ActivitySummaryCard } from "@/components/ActivityForecastSection";
import StormDemos from "@/components/StormDemos";
import OutdoorControls from "@/components/OutdoorControls";
import AppVersion from "@/components/AppVersion";
import MaterialIcon from "@/components/MaterialIcon";
import PrivacyNotice from "@/components/PrivacyNotice";
import QuickStatus from "@/components/QuickStatus";
import NightWindowsCard from "@/components/NightWindowsCard";
import ExposureCard from "@/components/ExposureCard";
import LiveRefreshBar from "@/components/LiveRefreshBar";
import SettingsPanel from "@/components/SettingsPanel";
import { useLocalConditions } from "@/components/useLocalConditions";
import { useObserverAlert } from "@/components/useObserverAlert";
import { cloudStateFromWeather, deriveQuickStatus } from "@/lib/outdoor-status";
import { formatLocalTime, localTimeSuffix } from "@/lib/display-time";
import modelValidationRaw from "../../public/data/validation-model.json";
import { getLiveForecast, type LiveForecast } from "@/lib/live";
import { getGemReproduction, type GemResult } from "@/lib/gem";
import { PROB_MODEL } from "@/lib/probabilistic";
import { formatOvalReachLong } from "@/lib/oval-threshold";
import {
  ALERT_STORAGE_KEY,
  ALERT_THRESHOLD_DEFAULT,
  parseAlertSettings,
  serializeAlertSettings,
  type AlertSettings,
} from "@/lib/alert-settings";
import type { BzPreWarningSample } from "@/lib/bz-prewarning";
import {
  buildActivityForecastStatus,
  loadActivityForecastModels,
  type ActivityModelSet,
} from "@/lib/substorm-activity";
import {
  buildSubstormOnsetStatus,
  loadOnsetModels,
  type OnsetModelLoadState,
  type OnsetModelSet,
} from "@/lib/substorm-onset";
import { createSharedLoad } from "@/lib/shared-load";
import { createLiveRefreshCoordinator } from "@/lib/live-refresh-coordinator";
import {
  ACTIVITY_HINT_DEFAULT_MIN_STAGE,
  ACTIVITY_STAGE_INFO,
  activityHintThresholdNt,
  activityHintVisible,
  advanceActivityHint,
  createActivityHintState,
  type ActivityHintStage,
  type ActivityHintState,
} from "@/lib/activity-hint";
import {
  activityHashChangeTarget,
  isOnsetAnchorHash,
  normalizeActivityHash,
  onsetHashChangeTarget,
  resolveLiveSubTabFromLink,
} from "@/lib/activity-navigation";

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "–";
  return d.toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }) + " UTC";
}

function fmtShortTime(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "–";
  return d.toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

function fmtNum(x: number, digits = 1): string {
  return x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function sourceText(source: LiveForecast["source"]): string {
  if (!source.id) return source.name;
  const base = source.fallbackUsed ? `${source.name} (Backup)` : source.name;
  const markers: string[] = [];
  if (source.imapBackupUsed && source.id !== "IMAP") {
    markers.push(`IMAP-Backup${source.imapBackupBins > 0 ? ` ${source.imapBackupBins}×5 min` : ""}`);
  }
  if (source.aceBackupUsed && source.id !== "ACE") {
    markers.push(`ACE-Backup${source.aceBackupBins > 0 ? ` ${source.aceBackupBins}×5 min` : ""}`);
  }
  return markers.length > 0 ? `${base} · ${markers.join(" · ")}` : base;
}

function fmtLatLon(lat: number, lon: number): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "O" : "W";
  return `${fmtNum(Math.abs(lat), 2)}° ${ns}, ${fmtNum(Math.abs(lon), 2)}° ${ew}`;
}

function probCategory(p: number): { label: string; color: string } {
  if (p < 0.15) return { label: "niedrig", color: "var(--good)" };
  if (p < 0.35) return { label: "erhöht", color: "var(--warn)" };
  return { label: "hoch", color: "var(--bad)" };
}

function mltSectorLabel(mlt: number): string {
  if (mlt === 0) return "Mitternacht (00)";
  if (mlt === 6) return "Morgen (06)";
  if (mlt === 12) return "Mittag (12)";
  if (mlt === 18) return "Abend (18)";
  return `${String(mlt).padStart(2, "0")} MLT`;
}

function fmtWindow(startIso: string, endIso: string): string {
  const a = new Date(startIso);
  const b = new Date(endIso);
  if (!Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime())) return "–";
  const sameDay =
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate();
  if (sameDay) return `${fmtShortTime(startIso)}–${fmtShortTime(endIso)} UTC`;
  return `${fmtTime(startIso)}–${fmtTime(endIso)}`;
}

function outlookText(p: number): string {
  if (p < 0.15) return "Für dieses Fenster ist ein Substurm unwahrscheinlich.";
  if (p < 0.35) return "Ein Substurm ist in diesem Fenster möglich, aber nicht sicher.";
  return "Die Wahrscheinlichkeit für einen Substurm ist in diesem Fenster deutlich erhöht.";
}

const TABS = [
  { id: "live", label: "Live-Vorhersage" },
  { id: "beispiele", label: "Beispiele" },
  { id: "magnetometer", label: "Live-Magnetometer" },
  { id: "gem", label: "GEM-Reproduktion 2000" },
  { id: "pruefung", label: "Prüfung" },
  { id: "methode", label: "Methodik" },
  { id: "grenzen", label: "Grenzen" },
  { id: "quellen", label: "Quellen" },
  { id: "datenschutz", label: "Datenschutz" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const MOBILE_MENU_TABS = TABS.filter((t) => t.id !== "live");

const LIVE_SUBTABS = [
  { id: "uebersicht", label: "Übersicht" },
  { id: "vor-ort", label: "Vor Ort" },
  { id: "einstellungen", label: "Einstellungen" },
  { id: "daten", label: "Daten & Modelle" },
] as const;

type LiveSubTab = (typeof LIVE_SUBTABS)[number]["id"];

interface ThresholdRow {
  threshold: number;
  hitRateEventsAl: number;
  falseAlertEpisodesPerDayAl: number;
}

const THRESHOLD_ROWS: ThresholdRow[] = Object.values(
  (modelValidationRaw as unknown as { candidate: { thresholdSweep: Record<string, ThresholdRow> } })
    .candidate.thresholdSweep,
).sort((a, b) => a.threshold - b.threshold);

const panelId = (id: TabId) => (id === "magnetometer" ? "magnetometer" : id);

const LIVE_REFRESH_MS = 5 * 60_000;
const LIVE_RETRY_MS = 60_000;
const CLOCK_TICK_MS = 15_000;

export default function Home() {
  const [tab, setTab] = useState<TabId>("live");
  const [liveSubTab, setLiveSubTab] = useState<LiveSubTab>("uebersicht");
  const [onsetDetailsOpen, setOnsetDetailsOpen] = useState(false);
  const [pendingScrollTarget, setPendingScrollTarget] = useState<string | null>(null);
  const [threshold, setThreshold] = useState(ALERT_THRESHOLD_DEFAULT);
  const thresholdRow = THRESHOLD_ROWS.find((r) => Math.abs(r.threshold - threshold) < 1e-9) ?? null;
  const [initialAlertSettings, setInitialAlertSettings] = useState<AlertSettings | null>(null);
  const [showLocalTime, setShowLocalTime] = useState(false);
  const [activityHintEnabled, setActivityHintEnabled] = useState(false);
  const [activityHintMinStage, setActivityHintMinStage] = useState<ActivityHintStage>(
    ACTIVITY_HINT_DEFAULT_MIN_STAGE,
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const currentTabLabel = TABS.find((t) => t.id === tab)?.label ?? "Menü";

  // Load saved warning switches and threshold once on the client; defaults stay
  // active when localStorage is blocked. Triggered alert state is never stored.
  useEffect(() => {
    let parsed = parseAlertSettings(null);
    try {
      parsed = parseAlertSettings(window.localStorage.getItem(ALERT_STORAGE_KEY));
    } catch {
      // localStorage can be blocked; defaults stay active.
    }
    setThreshold(parsed.threshold);
    setShowLocalTime(parsed.showLocalTime);
    setActivityHintEnabled(parsed.activityHint);
    setActivityHintMinStage(parsed.activityHintMinStage);
    setInitialAlertSettings(parsed);
  }, []);

  // Deep links from release notes: ?tab=...&sub=...#section opens the tab and scrolls
  // to the section once it is rendered.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (tabParam && TABS.some((t) => t.id === tabParam)) {
      setTab(tabParam as TabId);
    }
    const hash = normalizeActivityHash(window.location.hash);
    const subParam = params.get("sub");
    const nextSubTab = resolveLiveSubTabFromLink({
      tab: tabParam,
      sub: subParam,
      hash,
      liveSubTabs: LIVE_SUBTABS.map((t) => t.id),
    });
    if (nextSubTab !== null) setLiveSubTab(nextSubTab as LiveSubTab);
    let cancelled = false;
    let timer = 0;
    let attempts = 0;
    const openDetailsAround = (target: HTMLElement) => {
      let node: HTMLElement | null = target;
      while (node) {
        if (node instanceof HTMLDetailsElement) node.open = true;
        node = node.parentElement;
      }
    };
    const openDetailsForHash = (hash: string) => {
      const target = document.getElementById(hash);
      if (target) openDetailsAround(target);
    };
    const scrollToHash = (hash: string) => {
      cancelled = false;
      attempts = 0;
      window.clearTimeout(timer);
      const tryScroll = () => {
        if (cancelled) return;
        const target = document.getElementById(hash);
        if (target) {
          openDetailsAround(target);
          target.scrollIntoView({ block: "start" });
          return;
        }
        attempts += 1;
        // Activity history renders only after live data and models have loaded.
        if (attempts < 300) timer = window.setTimeout(tryScroll, 100);
      };
      timer = window.setTimeout(tryScroll, 80);
    };
    if (hash) {
      if (isOnsetAnchorHash(hash)) setOnsetDetailsOpen(true);
      openDetailsForHash(hash);
      scrollToHash(hash);
    }
    const onHashChange = () => {
      const next = normalizeActivityHash(window.location.hash);
      if (!next) return;
      const target = activityHashChangeTarget(next);
      const onsetTarget = onsetHashChangeTarget(next);
      if (target || onsetTarget) {
        const destination = target ?? onsetTarget!;
        setTab(destination.tab);
        setLiveSubTab(destination.sub);
        if (onsetTarget) setOnsetDetailsOpen(true);
      }
      openDetailsForHash(next);
      scrollToHash(next);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  // Close the mobile menu whenever a tab changes (also via links that call setTab).
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [tab]);

  // While the mobile menu is open: focus stays inside, Escape closes, desktop closes it.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const menu = document.getElementById("mobile-nav-menu");
    if (!menu) return;
    const getFocusables = () =>
      Array.from(
        menu.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]"),
      ).filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(":disabled") &&
          !el.closest("[inert]") &&
          el.getClientRects().length > 0 &&
          window.getComputedStyle(el).visibility === "visible",
      );
    const initialFocusables = getFocusables();
    (initialFocusables.find((el) => el.getAttribute("aria-current") === "page") ??
      initialFocusables[0] ??
      menu).focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMobileMenuOpen(false);
        mobileMenuButtonRef.current?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const focusables = getFocusables();
      if (focusables.length === 0) {
        e.preventDefault();
        menu.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !focusables.includes(active as HTMLElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !focusables.includes(active as HTMLElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    const mobile = window.matchMedia("(max-width: 640px)");
    const onBreakpoint = () => {
      if (mobile.matches) return;
      if (mobileNavRef.current?.contains(document.activeElement) || document.activeElement === document.body) {
        document.getElementById(`tab-${tab}`)?.focus();
      }
      setMobileMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    mobile.addEventListener("change", onBreakpoint);
    onBreakpoint();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      mobile.removeEventListener("change", onBreakpoint);
    };
  }, [mobileMenuOpen, tab]);

  const selectMobileTab = (id: TabId) => {
    setTab(id);
    setMobileMenuOpen(false);
    window.requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 640px)").matches) {
        mobileMenuButtonRef.current?.focus();
      } else {
        document.getElementById(`tab-${id}`)?.focus();
      }
    });
  };

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    else return;
    e.preventDefault();
    setTab(TABS[next].id);
    document.getElementById(`tab-${TABS[next].id}`)?.focus();
  };
  const [live, setLive] = useState<LiveForecast | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveLoading, setLiveLoading] = useState(true);
  const [fetchedAtIso, setFetchedAtIso] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [nextRefreshAtMs, setNextRefreshAtMs] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const [connectionInterrupted, setConnectionInterrupted] = useState(false);
  const [liveConfirmed, setLiveConfirmed] = useState(false);
  const liveRefreshRef = useRef<ReturnType<typeof createLiveRefreshCoordinator<LiveForecast>> | null>(null);
  const [gem, setGem] = useState<GemResult | null>(null);
  const [gemError, setGemError] = useState<string | null>(null);
  const [activityModels, setActivityModels] = useState<ActivityModelSet | null>(null);
  const [activityModelState, setActivityModelState] = useState<OnsetModelLoadState>("loading");
  const [activityModelAttempt, setActivityModelAttempt] = useState(0);
  const [onsetModels, setOnsetModels] = useState<OnsetModelSet | null>(null);
  const [onsetModelState, setOnsetModelState] = useState<OnsetModelLoadState>("loading");
  const [onsetModelAttempt, setOnsetModelAttempt] = useState(0);
  const [onsetModelLoader] = useState(() =>
    createSharedLoad(() => {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
      const baseUrl = new URL(`${basePath}/models/substorm-onset/`, window.location.origin).href;
      return loadOnsetModels(baseUrl);
    }),
  );
  const retryOnsetModels = () => {
    onsetModelLoader.resetError();
    setOnsetModelAttempt((value) => value + 1);
  };
  const [activityHintState, setActivityHintState] = useState<ActivityHintState>(() =>
    createActivityHintState(),
  );
  const activityHintStateRef = useRef(activityHintState);
  const [tabVisible, setTabVisible] = useState(true);
  // The compact ampel on the main view needs the models, and so does the detailed tile in
  // "Daten & Modelle"; they load once live data is available or when the local hint is on.
  const activityModelsNeeded =
    activityHintEnabled ||
    (tab === "live" && live !== null && (liveSubTab === "uebersicht" || liveSubTab === "daten"));

  // Activity hints must only fire while the browser tab is visible; returning re-evaluates.
  useEffect(() => {
    const update = () => setTabVisible(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  // Shared by the quick status at the top and the "Lokale Sichtbarkeit" card below.
  const localConditions = useLocalConditions(live?.oval ?? null);

  const loadLive = useCallback(async () => {
    liveRefreshRef.current?.request();
  }, []);

  useEffect(() => {
    const coordinator = createLiveRefreshCoordinator(() => getLiveForecast(true), {
      start: () => setLiveLoading(true),
      success: (next) => {
        setLive(next);
        setFetchedAtIso(next.fetchedAt);
        setLiveError(null);
        setLiveConfirmed(true);
        setNextRefreshAtMs(Date.now() + LIVE_REFRESH_MS);
      },
      failure: (e) => {
        setLiveConfirmed(false);
        setLiveError(e instanceof Error ? e.message : "Unbekannter Fehler");
        setNextRefreshAtMs(Date.now() + LIVE_RETRY_MS);
      },
      settled: () => {
        setLiveLoading(false);
        setNowMs(Date.now());
      },
    }, navigator.onLine);
    liveRefreshRef.current = coordinator;
    const onOffline = () => {
      coordinator.offline();
      setOnline(false);
      setConnectionInterrupted(true);
      setLiveConfirmed(false);
      setLiveLoading(false);
      setNextRefreshAtMs(null);
    };
    const onOnline = () => {
      setOnline(true);
      setLiveLoading(true);
      coordinator.online();
      onsetModelLoader.reconnected();
      setOnsetModelAttempt((value) => value + 1);
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    if (navigator.onLine) coordinator.request();
    else onOffline();
    try {
      setGem(getGemReproduction());
    } catch (e) {
      setGemError(e instanceof Error ? e.message : "Unbekannter Fehler");
    }
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      coordinator.stop();
      liveRefreshRef.current = null;
    };
  }, [onsetModelLoader]);

  // Clock for the refresh countdown and the data-age check.
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    tick();
    const id = window.setInterval(tick, CLOCK_TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  // Auto-refresh every 5 minutes; a hidden tab does not fetch and catches up when visible.
  useEffect(() => {
    if (!online || nextRefreshAtMs === null) return;
    const delay = Math.max(0, nextRefreshAtMs - Date.now());
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "hidden") return;
      if (!liveLoading) void loadLive();
    }, delay + 250);
    return () => window.clearTimeout(timer);
  }, [nextRefreshAtMs, liveLoading, loadLive, online]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      setNowMs(Date.now());
      if (nextRefreshAtMs !== null && Date.now() >= nextRefreshAtMs && !liveLoading) {
        void loadLive();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [nextRefreshAtMs, liveLoading, loadLive]);

  const liveChart = useMemo(() => {
    if (!live?.windmi) return null;
    return {
      times: live.windmi.times.map((t) => Date.parse(t)),
      bz: live.windmi.bz,
      al: live.windmi.al,
    };
  }, [live]);

  const gemChart = useMemo(() => {
    if (!gem) return null;
    return {
      times: gem.series.times.map((t) => Date.parse(t)),
      alObs: gem.series.alObs,
      alModel: gem.series.alModel,
      bz: gem.series.bz,
    };
  }, [gem]);

  const drivers = useMemo(() => {
    if (!live?.probability) return [];
    return [...live.probability.features]
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      .slice(0, 5);
  }, [live]);

  const outlook = useMemo(() => {
    if (!live || !live.source.magLatest) return null;
    const anchor = Date.parse(live.source.magLatest);
    if (!Number.isFinite(anchor) || live.delayMinutes === null) return null;
    const arrivalMs = anchor + live.delayMinutes * 60_000;
    return {
      arrival: new Date(arrivalMs).toISOString(),
      start: new Date(arrivalMs).toISOString(),
      end: new Date(arrivalMs + 60 * 60_000).toISOString(),
    };
  }, [live]);

  const prob = live?.probability?.probability ?? null;
  const cat = prob !== null ? probCategory(prob) : null;
  const v = PROB_MODEL.validation;

  // One shared quick verdict for the outdoor summary and the local observation alert.
  const quickStatus = useMemo(() => {
    if (!live) return null;
    const magMs = live.source.magLatest ? Date.parse(live.source.magLatest) : Number.NaN;
    const dataAgeMinutes = Number.isFinite(magMs)
      ? Math.max(0, Math.floor((nowMs - magMs) / 60_000))
      : null;
    return deriveQuickStatus({
      probability: live.probability?.probability ?? null,
      threshold,
      trendPp: live.probabilityTrend?.deltaPp ?? null,
      sunAlt: localConditions.result?.sunAlt ?? null,
      cloudPct: localConditions.cloud,
      cloudLowPct: localConditions.cloudLowPct,
      cloudState: cloudStateFromWeather(localConditions),
      locationValid: localConditions.valid,
      dataAgeMinutes,
      weatherAgeMinutes: localConditions.weatherAgeMinutes,
      ovalView: localConditions.ovalView,
      moon: localConditions.moon,
    });
  }, [live, threshold, nowMs, localConditions]);
  const preWarningSample = useMemo<BzPreWarningSample | null>(() => {
    if (!live) return null;
    const observedAtMs = live.source.magLatest ? Date.parse(live.source.magLatest) : Number.NaN;
    return {
      observedAtMs: Number.isFinite(observedAtMs) ? observedAtMs : null,
      bzGsm: live.current?.bz ?? null,
      speedKmS: live.current?.v ?? null,
    };
  }, [live]);
  const observerAlert = useObserverAlert(
    quickStatus?.verdict ?? null,
    preWarningSample,
    initialAlertSettings,
    quickStatus?.contextNote ?? null,
  );

  // Persist only the warning preferences (not triggered episodes) after the saved
  // switches were restored, so defaults never overwrite stored values before load.
  useEffect(() => {
    if (initialAlertSettings === null || !observerAlert.prefsRestored) return;
    try {
      window.localStorage.setItem(
        ALERT_STORAGE_KEY,
        serializeAlertSettings({
          observerAlert: observerAlert.state.armed,
          bzPreWarning: observerAlert.preWarningState.armed,
                      systemNotify: observerAlert.notifyEnabled,
          activityHint: activityHintEnabled,
          activityHintMinStage,
          showLocalTime,
          threshold,
        }),
      );
    } catch {
      // Ignore storage errors; switches still work for this page view.
    }
  }, [
    initialAlertSettings,
    observerAlert.prefsRestored,
    observerAlert.state.armed,
    observerAlert.preWarningState.armed,
    observerAlert.notifyEnabled,
    activityHintEnabled,
    activityHintMinStage,
    showLocalTime,
    threshold,
  ]);

  // Shared frozen Onset bundle: load once for the overview, and keep the same state for
  // details/retries/tab switches. It is not loaded for other main tabs.
  const onsetModelsNeeded =
    tab === "live" && live !== null && (liveSubTab === "uebersicht" || liveSubTab === "daten");
  useEffect(() => {
    if (!onsetModelsNeeded) return;
    if (onsetModelState === "ready" && onsetModels) return;
    let cancelled = false;
    if (navigator.onLine) onsetModelLoader.resetErrorAfterReconnect();
    setOnsetModelState("loading");
    onsetModelLoader.load().then(
      (loaded) => {
        if (cancelled) return;
        setOnsetModels(loaded);
        setOnsetModelState("ready");
      },
      () => {
        if (cancelled) return;
        // The connection can return while the original request is still in flight.
        if (navigator.onLine && onsetModelLoader.resetErrorAfterReconnect()) {
          setOnsetModelAttempt((value) => value + 1);
          return;
        }
        setOnsetModels(null);
        setOnsetModelState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [onsetModelsNeeded, onsetModelAttempt, onsetModelLoader]);

  // Load the four activity models when the overview or "Daten & Modelle" is visible (once
  // live data is available) or when the optional local activity hint is switched on; keep
  // them cached per page load.
  useEffect(() => {
    if (!activityModelsNeeded) return;
    let cancelled = false;
    setActivityModelState("loading");
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const baseUrl = new URL(`${basePath}/models/activity/`, window.location.origin).href;
    loadActivityForecastModels(baseUrl).then(
      (loaded) => {
        if (cancelled) return;
        setActivityModels(loaded);
        setActivityModelState("ready");
      },
      () => {
        if (cancelled) return;
        setActivityModels(null);
        setActivityModelState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [activityModelsNeeded, activityModelAttempt]);

  const activityStatus = useMemo(
    () =>
      buildActivityForecastStatus({
        data: live?.onset.data ?? null,
        dataError: live?.onset.error ?? null,
        models: activityModels,
        modelState: activityModelState,
        nowMs,
      }),
    [live, activityModels, activityModelState, nowMs],
  );
  const onsetStatus = useMemo(
    () =>
      buildSubstormOnsetStatus({
        data: live?.onset.data ?? null,
        dataError: live?.onset.error ?? null,
        models: onsetModels,
        modelState: onsetModelState,
        nowMs,
      }),
    [live, onsetModels, onsetModelState, nowMs],
  );
  const activityH60Mean =
    activityStatus.status === "ok"
      ? (activityStatus.predictions?.[60]?.tweedie15.valueNt ?? null)
      : null;
  useEffect(() => {
    const step = advanceActivityHint(activityHintStateRef.current, {
      enabled: activityHintEnabled,
      visible: tabVisible && document.visibilityState === "visible",
      minStage: activityHintMinStage,
      status: activityStatus.status,
      h60MeanNt: activityH60Mean,
      issueMs: activityStatus.issueMs,
      nowMs,
    });
    if (step.state !== activityHintStateRef.current) {
      activityHintStateRef.current = step.state;
      setActivityHintState(step.state);
    }
  }, [
    activityHintEnabled,
    tabVisible,
    activityHintMinStage,
    activityStatus.status,
    activityStatus.issueMs,
    activityH60Mean,
    nowMs,
  ]);
  const activityHintActive = activityHintVisible(activityHintState);
  const activityHintTriggeredInfo = activityHintState.triggeredStage
    ? ACTIVITY_STAGE_INFO[activityHintState.triggeredStage]
    : null;
  const activityHintTriggeredThreshold =
    activityHintState.triggeredStage !== null
      ? activityHintThresholdNt(activityHintState.triggeredStage)
      : null;
  const liveDataAgeMinutes = useMemo(() => {
    const reference = live?.onset.data?.referenceMs;
    return typeof reference === "number" && Number.isFinite(reference)
      ? Math.max(0, Math.ceil((nowMs - reference) / 60_000))
      : null;
  }, [live, nowMs]);

  const openLocationEditor = useCallback(() => {
    setLiveSubTab("vor-ort");
    setPendingScrollTarget("lokale-sichtbarkeit");
  }, []);

  useEffect(() => {
    if (!pendingScrollTarget || tab !== "live" || liveSubTab !== "vor-ort") return;
    const element = document.getElementById(pendingScrollTarget);
    if (element) {
      element.scrollIntoView({ block: "start" });
      setPendingScrollTarget(null);
    }
  }, [pendingScrollTarget, liveSubTab, tab]);

  const onLiveSubTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % LIVE_SUBTABS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + LIVE_SUBTABS.length) % LIVE_SUBTABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = LIVE_SUBTABS.length - 1;
    else return;
    e.preventDefault();
    setLiveSubTab(LIVE_SUBTABS[next].id);
    document.getElementById(`live-subtab-${LIVE_SUBTABS[next].id}`)?.focus();
  };

  const oval = live?.oval ?? null;
  const ovalDelayMinutes = live?.delayMinutes ?? null;
  const utcNowIso = new Date(nowMs).toISOString();
  const localNow = showLocalTime ? formatLocalTime(utcNowIso) : null;
  const localSuffix = (iso: string) => localTimeSuffix(iso, showLocalTime);
  const siteMlt = localConditions.result?.mlt ?? null;
  const siteGmLat = localConditions.result?.gmLat ?? null;
  const siteCoordSystem = localConditions.result?.coordSystem ?? null;
  const sitePosition = localConditions.ovalPosition;
  const siteMltLabel =
    siteMlt !== null
      ? siteGmLat !== null
        ? `Standort (MLT ${fmtNum(siteMlt, 1)} h, geomagn. Breite ${fmtNum(siteGmLat, 1)}°${siteCoordSystem === "dipole" ? ", Dipol" : ""})`
        : `Standort-MLT (${fmtNum(siteMlt, 1)} h)`
      : undefined;
  const ovalSection = oval ? (
    <div className="two-col" style={{ marginTop: 14 }} data-oval-section>
      <div className="card">
        <div className="section-head" style={{ marginBottom: 2 }}>
          <h3>Polarlicht-Oval (Breite und MLT)</h3>
          <span className="muted">
            |AL| = {fmtNum(Math.abs(oval.inputAl), 0)} nT (WINDMI-Modell)
          </span>
        </div>
        <p className="oval-utc-now" data-oval-utc-now>
          Aktuelle UTC-Zeit: <strong>{fmtTime(utcNowIso)}</strong>
          {localNow ? (
            <span className="oval-local-now" data-oval-local-now>
              {" "}· Aktuelle Ortszeit: <strong>{localNow}</strong>
            </span>
          ) : null}
        </p>
        <p className="oval-site-now" data-oval-site-mlt>
          {siteMlt !== null ? (
            <>
              <span>
                Standort-MLT: <strong>{fmtNum(siteMlt, 1)} h</strong>
                {siteGmLat !== null ? (
                  <>
                    {" "}· geomagn. Breite: <strong>{fmtNum(siteGmLat, 1)}°</strong>
                    {siteCoordSystem === "dipole" ? " (Dipol)" : ""}
                  </>
                ) : null}
              </span>{" "}
              <span className="oval-site-coords">
                ({fmtLatLon(localConditions.lat, localConditions.lon)})
              </span>{" "}
              <button type="button" className="linklike" onClick={openLocationEditor}>
                Ort ändern
              </button>
            </>
          ) : (
            <>
              Standort-MLT: <strong>–</strong>{" "}
              <span className="oval-site-coords">(kein gültiger Ort)</span>
            </>
          )}
        </p>
        {sitePosition ? (
          <p
            className={`oval-site-pos oval-site-pos-${sitePosition.zone}`}
            data-oval-site-position={sitePosition.zone}
          >
            <strong>{sitePosition.headline}</strong>{" "}
            <span className="oval-site-pos-detail">{sitePosition.detail}</span>
          </p>
        ) : null}
        {localConditions.ovalReach ? (
          <p className="oval-reach" data-oval-reach>
            {formatOvalReachLong(localConditions.ovalReach, Math.abs(oval.inputAl))}
          </p>
        ) : null}
        <AuroralOvalChart
          oval={oval}
          siteMlt={siteMlt}
          siteGmLat={siteGmLat}
          siteLabel={siteMltLabel}
        />
        <details className="overview-fold">
          <summary>
            Methode und Koordinaten
            <MaterialIcon name="expand_more" className="disclosure-icon" />
          </summary>
          <p className="muted">
            Statistisches Oval nach Feldstein-Starkov für die aktuelle Modell-Aktivität.
            Nordhalbkugel, korrigierte geomagnetische Breite (MLAT) über magnetischer Ortszeit
            (MLT, 0 = Mitternacht). MLT ist eine magnetische Ortszeit und keine UTC-Zeit; die
            aktuelle UTC-Zeit steht oben. Standort-MLT und Standortpunkt nutzen eine
            CGM-Näherung (Bezugsjahr 2025, 110 km) passend zum Oval; unter 20° N und auf der
            Südhalbkugel gilt eine Dipol-Näherung. Die Südhalbkugel ist das Spiegelbild.
          </p>
        </details>
      </div>
      <div className="card">
        <h3>Grenzen nach magnetischer Ortszeit</h3>
        <div className="table-scroll">
        <table className="oval-table">
          <thead>
            <tr>
              <th>MLT</th>
              <th className="num">Polwärts</th>
              <th className="num">Äquatorwärts</th>
              <th className="num">Diffus</th>
            </tr>
          </thead>
          <tbody>
            {oval.sectors.map((s) => (
              <tr key={s.mlt}>
                <td>{mltSectorLabel(s.mlt)}</td>
                <td className="num">{fmtNum(s.polewardLat, 1)}°</td>
                <td className="num">{fmtNum(s.equatorwardLat, 1)}°</td>
                <td className="num">{fmtNum(s.diffuseLat, 1)}°</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>
          Erwartete Erdezeit: {fmtTime(oval.earthTime)}
          {ovalDelayMinutes !== null ? ` (L1-Laufzeit ${ovalDelayMinutes} min)` : ""}
          . Eingabe: |WINDMI-Modell-AL| = {fmtNum(Math.abs(oval.inputAl), 1)} nT
          {oval.clamped
            ? `, auf ${fmtNum(oval.usedAl, 0)} nT begrenzt (Gültigkeitsbereich 18–650 nT)`
            : ""}
          .
        </p>
        <details className="overview-fold">
          <summary>
            Hinweis zur Nutzung des Ovals
            <MaterialIcon name="expand_more" className="disclosure-icon" />
          </summary>
          <p className="muted">
            Das Oval zeigt die typische Lage für diese Aktivität. Nach einem Substurm-Onset dehnt
            es sich aus. Der Substurm-Ausblick oben nennt die Wahrscheinlichkeit für das
            60-Minuten-Fenster nach Ankunft des Sonnenwinds an der Erde. Lokale Sichtbarkeit
            (Wolken, Tageslicht) ist darin nicht enthalten.
          </p>
        </details>
      </div>
    </div>
  ) : null;

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <h1>Substurm-Vorhersage für Polarlicht</h1>
          <p className="subtitle">
            Magnetische Rekonnexion im Sonnenwind lädt den Magnetschweif. Hauptmodell ist das
            60-Minuten-Modell 3.0.0 (WINDMI und logistische Regression) für die nächste Stunde.
            Die experimentelle Aktivitätsampel steht in der Übersicht, die ausführliche Kachel
            unter „Daten & Modelle“. Das eingefrorene v5-Onset-Modell (LightGBM + XGBoost)
            steht als zweites Modell in den Details der Live-Ansicht.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Link href="/sturm" className="pill pill-action">
            Gegenprobe: Stürme G1–G5
          </Link>
          <span className="badge">Kein operationeller Warndienst</span>
        </div>
      </header>

      <div
        role="status"
        aria-live="polite"
        className={!online || (!liveConfirmed && (connectionInterrupted || liveError)) ? "offline-status-sticky" : undefined}
      >
        {!online ? (
          <div className="offline-status">
            <strong>Offline – keine Verbindung.</strong> Angezeigte Werte sind zuletzt geladene
            Werte und nicht als aktuell bestätigt.
          </div>
        ) : !liveConfirmed && (connectionInterrupted || liveError) ? (
          <div className="offline-status">
            <strong>Sonnenwind-Daten nicht aktuell bestätigt.</strong> Eine gemeldete Verbindung
            bestätigt noch keinen erfolgreichen Abruf. Angezeigte Werte können veraltet sein.
          </div>
        ) : connectionInterrupted ? (
          <div className="offline-status">
            Sonnenwind-Daten erneut abgerufen. Andere Datenquellen wurden dadurch nicht
            automatisch aktualisiert; ihre angezeigten Werte können veraltet sein.
          </div>
        ) : null}
      </div>

      {activityHintActive &&
      activityStatus.status === "ok" &&
      activityHintState.triggeredStage !== null &&
      activityHintTriggeredInfo !== null &&
      activityHintTriggeredThreshold !== null ? (
        <aside
          className={`activity-hint-banner activity-hint-banner-${activityHintState.triggeredStage}`}
          role="status"
          aria-live="polite"
          data-activity-hint
          data-activity-hint-stage={activityHintState.triggeredStage}
        >
          <div>
            <strong>
              Experimenteller Aktivitätshinweis – Stufe {activityHintTriggeredInfo.colorName} (
              {activityHintTriggeredInfo.label}):
            </strong>{" "}
            H=60-Mittel erreichte{" "}
            {activityHintState.triggeredValueNt !== null
              ? `${fmtNum(activityHintState.triggeredValueNt, 1)} nT`
              : "–"}{" "}
            (Schwelle ≥ {activityHintTriggeredThreshold} nT). Einmal je Stufe und Episode,
            zurückgesetzt unter 180 nT; kein amtlicher Alarm, kein Push und kein Ersatz für
            Hauptmodell oder Oval – gilt nur bei geöffnetem, sichtbarem Tab.
          </div>
          <button
            type="button"
            className="linklike"
            onClick={() => {
              setTab("live");
              setLiveSubTab("uebersicht");
              window.setTimeout(
                () => document.getElementById("aktivitaetsampel")?.scrollIntoView({ block: "start" }),
                120,
              );
            }}
            data-activity-hint-open
          >
            Zur Aktivitätskachel
          </button>
        </aside>
      ) : null}

      <nav className="tabs tabs-desktop" role="tablist" aria-label="Themen">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={panelId(t.id)}
            tabIndex={tab === t.id ? 0 : -1}
            className={`tab${tab === t.id ? " active" : ""}`}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onTabKeyDown(e, i)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Mobile main navigation (CSS up to 640 px): Live stays visible, the rest opens in a menu. */}
      <div className="tabs-mobile" ref={mobileNavRef} data-mobile-nav>
        <nav className="tabs-mobile-bar" aria-label="Hauptnavigation">
          <button
            ref={mobileMenuButtonRef}
            type="button"
            className={`tab icon-btn${tab !== "live" || mobileMenuOpen ? " active" : ""}`}
            aria-haspopup="dialog"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-menu"
            aria-label={
              mobileMenuOpen
                ? "Menü schließen"
                : tab === "live"
                  ? "Menü öffnen: weitere Bereiche"
                  : `Menü öffnen: weitere Bereiche, aktuell ${currentTabLabel}`
            }
            title={
              mobileMenuOpen
                ? "Menü schließen"
                : tab === "live"
                  ? "Menü öffnen"
                  : `Menü öffnen – aktuell: ${currentTabLabel}`
            }
            onClick={() => setMobileMenuOpen((open) => !open)}
            data-mobile-menu-toggle
          >
            <MaterialIcon name={mobileMenuOpen ? "close" : "menu"} />
          </button>
          <button
            type="button"
            className={`tab mobile-live-tab${tab === "live" ? " active" : ""}`}
            aria-current={tab === "live" ? "page" : undefined}
            onClick={() => {
              setTab("live");
              setMobileMenuOpen(false);
            }}
            data-mobile-live-tab
          >
            Live-Vorhersage
          </button>
        </nav>
        {mobileMenuOpen ? (
          <>
            <div
              className="tabs-mobile-backdrop"
              aria-hidden="true"
              onClick={() => {
                setMobileMenuOpen(false);
                mobileMenuButtonRef.current?.focus();
              }}
              data-mobile-menu-backdrop
            />
            <div
              className="tabs-mobile-menu"
              id="mobile-nav-menu"
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-nav-menu-title"
              tabIndex={-1}
              data-mobile-menu
            >
              <p className="card-label tabs-mobile-heading" id="mobile-nav-menu-title">
                Weitere Bereiche
              </p>
              <ul className="tabs-mobile-list">
                {MOBILE_MENU_TABS.map((t) => {
                  const active = tab === t.id;
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        className={`tabs-mobile-item${active ? " active" : ""}`}
                        aria-current={active ? "page" : undefined}
                        onClick={() => selectMobileTab(t.id)}
                        data-mobile-menu-item={t.id}
                      >
                        <span>{t.label}</span>
                        {active ? <MaterialIcon name="check" className="tabs-mobile-check" /> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        ) : null}
      </div>

      {/* ---------------- LIVE ---------------- */}
      {tab === "live" ? (
      <section id="live" role="tabpanel" aria-labelledby="tab-live">
        <nav className="subtabs" role="tablist" aria-label="Bereiche der Live-Ansicht">
          {LIVE_SUBTABS.map((sub, i) => (
            <button
              key={sub.id}
              type="button"
              role="tab"
              id={`live-subtab-${sub.id}`}
              aria-selected={liveSubTab === sub.id}
              aria-controls={`live-panel-${sub.id}`}
              tabIndex={liveSubTab === sub.id ? 0 : -1}
              className={`subtab${liveSubTab === sub.id ? " active" : ""}`}
              onClick={() => setLiveSubTab(sub.id)}
              onKeyDown={(e) => onLiveSubTabKeyDown(e, i)}
            >
              {sub.label}
            </button>
          ))}
        </nav>

        {liveError ? (
          <div className="alert error">
            {liveError}.{" "}
            {live
              ? "Angezeigt werden die zuletzt geladenen Live-Daten; die Aktualisierung wird automatisch erneut versucht."
              : "Die Live-Daten sind derzeit nicht erreichbar. Die GEM-Reproduktion im Tab „GEM-Reproduktion 2000“ bleibt verfügbar."}
          </div>
        ) : null}

        {liveLoading && !live ? (
          <div className="alert">Live-Daten werden geladen …</div>
        ) : null}

        {live && live.warnings.length > 0 ? (
          <div className="alert warn">{live.warnings.join(" ")}</div>
        ) : null}

        <LiveRefreshBar
          fetchedAtIso={fetchedAtIso}
          nowMs={nowMs}
          refreshing={liveLoading}
          nextRefreshAtMs={nextRefreshAtMs}
          dataAgeMinutes={liveDataAgeMinutes}
          onRefresh={() => void loadLive()}
          online={online}
          confirmed={liveConfirmed}
          showLocalTime={showLocalTime}
        />

        {live ? (
          <>
            {liveSubTab === "uebersicht" && quickStatus ? (
              <div
                className="live-subpanel"
                id="live-panel-uebersicht"
                role="tabpanel"
                aria-labelledby="live-subtab-uebersicht"
              >
                <QuickStatus
                  live={live}
                  status={quickStatus}
                  nowMs={nowMs}
                  local={localConditions}
                  alert={observerAlert}
                  showLocalTime={showLocalTime}
                />
                <PositiveBayOverview
                  onOpenDetails={() => {
                    setLiveSubTab("daten");
                    window.setTimeout(
                      () =>
                        document
                          .getElementById("positivbucht")
                          ?.scrollIntoView({ block: "start" }),
                      120,
                    );
                  }}
                />
                <div style={{ marginTop: 14 }}>
                  <ActivitySummaryCard
                    status={activityStatus}
                    modelState={activityModelState}
                    onRetryModels={() => setActivityModelAttempt((value) => value + 1)}
                    onOpenDetails={() => {
                      setLiveSubTab("daten");
                      window.setTimeout(
                        () =>
                          document
                            .getElementById("aktivitaetsprognose")
                            ?.scrollIntoView({ block: "start" }),
                        120,
                      );
                    }}
                  />
                </div>
                <div style={{ marginTop: 14 }}>
                  <OnsetSummaryCard
                    status={onsetStatus}
                    modelState={onsetModelState}
                    onRetryModels={retryOnsetModels}
                    onOpenDetails={() => {
                      setOnsetDetailsOpen(true);
                      setLiveSubTab("daten");
                      if (window.location.hash !== "#zweites-modell") {
                        window.location.hash = "zweites-modell";
                      }
                      window.setTimeout(
                        () =>
                          document
                            .getElementById("zweites-modell")
                            ?.scrollIntoView({ block: "start" }),
                        120,
                    );
                    }}
                  />
                </div>
                <div className="card forecast-hero">
              <div className="forecast-grid">
                <div>
                  <div className="card-label">Hauptmodell · 60-Minuten-Modell 3.0.0 · Fenster nach Ankunft an der Erde</div>
                  <p className="muted" data-main-model-source>
                    Quelle: <strong>{sourceText(live.source)}</strong>
                    {live.source.stale
                      ? " · SWPC-Daten veraltet"
                      : live.source.dataAgeMinutes !== null
                        ? ` · Datenalter ${live.source.dataAgeMinutes} min`
                        : ""}
                  </p>
                  {live.probability ? (
                    <>
                      <div className="big" style={{ color: cat?.color }}>
                        {fmtNum(live.probability.percent, 1)} <small>%</small>
                      </div>
                      <div className="gauge">
                        <div
                          className="gauge-fill"
                          style={{
                            width: `${Math.max(2, Math.min(100, live.probability.percent))}%`,
                            background: cat?.color,
                          }}
                        />
                      </div>
                      <div>
                        Einstufung: <span className="pill">{cat?.label}</span>
                      </div>
                      <div className="controls" style={{ marginTop: 8 }}>
                        <span className="pill" data-overview-threshold-state>
                          {live.probability.probability >= threshold
                            ? "über der Schwelle"
                            : "unter der Schwelle"}
                        </span>
                        <span className="muted">Schwelle {fmtNum(threshold * 100, 0)} %</span>
                        <button
                          type="button"
                          className="linklike"
                          onClick={() => setLiveSubTab("einstellungen")}
                          data-overview-open-threshold-settings
                        >
                          in Einstellungen ändern
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="muted">{live.probabilityError ?? "Nicht verfügbar."}</p>
                  )}
                </div>
                <div>
                  <h3 style={{ marginBottom: 4 }}>Ob und wann?</h3>
                  {live.probability && outlook ? (
                    <>
                      <p className="outlook-line" style={{ color: cat?.color }}>
                        {outlookText(live.probability.probability)}
                      </p>
                      <dl className="kv">
                        <dt>Aktueller Sonnenwind (L1)</dt>
                        <dd>{fmtTime(live.source.magLatest ?? "")}</dd>
                        <dt>Ankunft an der Erde</dt>
                        <dd>
                          ca. {fmtTime(outlook.arrival)} (+{live.delayMinutes} min)
                        </dd>
                        <dt>Prognosefenster</dt>
                        <dd>{fmtWindow(outlook.start, outlook.end)}</dd>
                      </dl>
                      <details className="overview-fold">
                        <summary>
                          Methode und Basisrate
                          <MaterialIcon name="expand_more" className="disclosure-icon" />
                        </summary>
                        <p className="muted">
                          Die Prozentzahl gilt für die 60 Minuten nach Ankunft des aktuellen
                          Sonnenwinds an der Erde. Ein genauer Onset-Zeitpunkt lässt sich nicht
                          vorhersagen. Das Modell erkennt Substürme irgendwo im Polarlichtoval,
                          nicht an einem einzelnen Ort.
                        </p>
                        <p className="muted">
                          Basisrate im Testzeitraum 2022–2024: {fmtNum(v.baseRate * 100, 1)} % pro 60 Minuten.
                          Werte über 35 % sind deutlich erhöht. Die Schwelle ändert nur die
                          Alarm-Einstufung, nicht die Wahrscheinlichkeit. Etwa 40 % der Substürme
                          werden intern ausgelöst; dabei ist kein Auslöser im Sonnenwind erkennbar.
                          Ihr genauer Zeitpunkt folgt nicht allein aus dem Sonnenwind.
                        </p>
                      </details>
                    </>
                  ) : (
                    <p className="muted">
                      Ohne Wahrscheinlichkeit und Laufzeit lässt sich derzeit kein Zeitfenster
                      angeben.
                    </p>
                  )}
                </div>
              </div>
            </div>

                {ovalSection}

                <details className="overview-fold">
                  <summary>
                    Weitere Details und Modellwahl
                    <MaterialIcon name="expand_more" className="disclosure-icon" />
                  </summary>
                  <p className="muted live-secondary-hint">
                    Hauptmodell für draußen ist das 60-Minuten-Modell 3.0.0. Die experimentelle
                    Aktivitätsampel steht direkt unter dem Schnellstatus; die ausführliche
                    Aktivitätskachel mit Daten und Modellen, weitere Diagramme und das zweite
                    Modell (v5, Onset 15/30/60 min) stehen unter{" "}
                    <button
                      type="button"
                      className="linklike"
                      onClick={() => setLiveSubTab("daten")}
                    >
                      Daten &amp; Modelle
                    </button>{" "}
                    in den Details.
                  </p>
                </details>
              </div>
            ) : null}

            {liveSubTab === "vor-ort" ? (
              <div
                className="live-subpanel"
                id="live-panel-vor-ort"
                role="tabpanel"
                aria-labelledby="live-subtab-vor-ort"
              >
                <LocalVisibility conditions={localConditions} />
                <NightWindowsCard conditions={localConditions} />
                <ExposureCard conditions={localConditions} />
              </div>
            ) : null}

            {liveSubTab === "einstellungen" ? (
              <SettingsPanel
                alert={observerAlert}
                threshold={threshold}
                thresholdRows={THRESHOLD_ROWS}
                thresholdRow={thresholdRow}
                onThresholdChange={setThreshold}
                local={localConditions}
                onOpenLocation={openLocationEditor}
                onOpenValidation={() => setTab("pruefung")}
                activityHintEnabled={activityHintEnabled}
                onActivityHintChange={setActivityHintEnabled}
                activityHintMinStage={activityHintMinStage}
                onActivityHintMinStageChange={setActivityHintMinStage}
                activityHintStatus={activityModelsNeeded ? activityStatus.status : "idle"}
                activityHintModelState={activityModelState}
                activityHintH60MeanNt={activityH60Mean}
                activityHintTriggeredAtMs={activityHintState.triggeredAtMs}
                activityHintTriggeredStage={activityHintState.triggeredStage}
                activityHintTriggeredValueNt={activityHintState.triggeredValueNt}
                activityHintActive={activityHintActive && activityStatus.status === "ok"}
                localTimeEnabled={showLocalTime}
                onLocalTimeChange={setShowLocalTime}
              />
            ) : null}

            {liveSubTab === "daten" ? (
              <div
                className="live-subpanel"
                id="live-panel-daten"
                role="tabpanel"
                aria-labelledby="live-subtab-daten"
              >
                <div className="section-head live-section-head">
                  <div>
                    <h2>Daten &amp; Modelle</h2>
                    <details className="overview-fold">
                      <summary>
                        Überblick und Einordnung
                        <MaterialIcon name="expand_more" className="disclosure-icon" />
                      </summary>
                      <p className="muted">
                        NOAA-SWPC-Echtzeitdaten am L1-Punkt (SOLAR-1 primär, IMAP-Backup füllt
                        Lücken von SOLAR-1 und ist gekennzeichnet, ACE als letzter Rückfall;
                        je 5-Minuten-Bin genau eine Quelle, DSCOVR nie verwendet). Hauptmodell
                        ist das 60-Minuten-Modell 3.0.0 (Fenster nach Ankunft des Sonnenwinds an der
                        Erde).
                        Das Polarlicht-Oval und die kompakte Aktivitätsampel stehen im Bereich
                        „Übersicht“. Die ausführliche experimentelle Aktivitätsprognose |AL|
                        (30/60 min, LightGBM) mit Daten und Modellen, WINDMI, Solarwind, Diagramm
                        und das zweite Modell (v5: Substurm-Onset, 15/30/60 min, LightGBM + XGBoost)
                        stehen hier als Details. Die Modelle werden nicht gemischt. Der
                        Positivbucht-Index aus INTERMAGNET-Stationen in mittleren Breiten steht
                        unten als unabhängige Gegenprobe bereit: Er zeigt nachträglich, ob ein
                        Substurm am Boden sichtbar war, prüft je Ereignis einen Hinweis der App in
                        den 30 Minuten davor und fließt in kein Modell ein.
                      </p>
                    </details>
                  </div>
                </div>

                <div className="grid grid-2" style={{ marginTop: 14 }}>
              <div className="card">
                <div className="card-label">Deterministisch · WINDMI</div>
                {live.windmi ? (
                  <>
                    <div className="big">
                      {fmtNum(live.windmi.alNow, 0)} <small>nT Modell-AL</small>
                    </div>
                    <dl className="kv" style={{ marginTop: 10 }}>
                      <dt>AL-Minimum (ca. 7 h)</dt>
                      <dd>{fmtNum(live.windmi.alMin, 0)} nT</dd>
                      <dt>Onsets im Modell-AL</dt>
                      <dd>{live.windmi.onsets.length}</dd>
                      <dt>Laufzeit L1 → Erde</dt>
                      <dd>{live.delayMinutes ?? "–"} min</dd>
                    </dl>
                    {live.delayMinutes !== null ? (
                      <p className="muted" style={{ marginTop: 8 }}>
                        Modell-AL am L1-Punkt; erreicht die Erde ca. +{live.delayMinutes} min später.
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="muted">Zu wenige Daten für den WINDMI-Lauf.</p>
                )}
              </div>

              <div className="card">
                <div className="card-label">Solarwind am L1-Punkt</div>
                {live.current ? (
                  <dl className="kv">
                    <dt>Bz (südwärts &lt; 0)</dt>
                    <dd>{fmtNum(live.current.bz, 2)} nT</dd>
                    <dt>By</dt>
                    <dd>{fmtNum(live.current.by, 2)} nT</dd>
                    <dt>Bt</dt>
                    <dd>{fmtNum(live.current.bt, 2)} nT</dd>
                    <dt>Geschwindigkeit</dt>
                    <dd>{fmtNum(live.current.v, 0)} km/s</dd>
                    <dt>Dichte</dt>
                    <dd>{fmtNum(live.current.n, 2)} cm⁻³</dd>
                    <dt>Newell-Reconnectionsrate</dt>
                    <dd>
                      {live.coupling ? fmtNum(live.coupling.newellNow, 0) : "–"}
                      {live.coupling
                        ? ` (Ø 30 min ${fmtNum(live.coupling.newellMean30, 0)})`
                        : ""}
                    </dd>
                  </dl>
                ) : (
                  <p className="muted">Keine aktuellen Werte.</p>
                )}
              </div>
            </div>

            {live.windmi && liveChart ? (
              <div className="card" style={{ marginTop: 14 }}>
                <div className="section-head" style={{ marginBottom: 4 }}>
                  <h3>Solarwind Bz und WINDMI-Modell-AL (L1-Zeit)</h3>
                  <span className="muted">
                    Stand: {live.current ? `${fmtTime(live.current.time)}${localSuffix(live.current.time)}` : "–"}
                    {live.delayMinutes !== null
                      ? ` · erreicht die Erde ca. +${live.delayMinutes} min später`
                      : ""}
                  </span>
                </div>
                <LineChart
                  times={liveChart.times}
                  timeMode="hm"
                  unit="nT"
                  ariaLabel="Bz und WINDMI Modell-AL der letzten Stunden"
                  tooltipMeta="L1-Zeit · Sonnenwind Bz und WINDMI-Modell-AL"
                  series={[
                    { name: "Bz (nT) · linke Achse", color: "var(--violet)", values: liveChart.bz, axis: "left" },
                    { name: "WINDMI AL (nT) · rechte Achse", color: "var(--accent)", values: liveChart.al, axis: "right" },
                  ]}
                />
              </div>
            ) : null}

            {live.windmi && live.windmi.onsets.length > 0 ? (
              <div className="alert warn">
                WINDMI erkennt im Datenfenster (ca. 7 h) {live.windmi.onsets.length} Onset
                {live.windmi.onsets.length === 1 ? "" : "s"} im Modell-AL, zuletzt vor{" "}
                {live.windmi.onsets[live.windmi.onsets.length - 1].minutesAgo} min.
                {live.delayMinutes !== null
                  ? ` Diese Onsets beziehen sich auf die L1-Zeit; an der Erde ca. +${live.delayMinutes} min später.`
                  : " Diese Onsets beziehen sich auf die L1-Zeit."}
              </div>
            ) : null}

            {drivers.length > 0 ? (
              <details>
                <summary>
                  Was treibt die Wahrscheinlichkeit? (größte Beiträge)
                  <MaterialIcon name="expand_more" className="disclosure-icon" />
                </summary>
                <p className="muted activity-table-hint">
                  Tabelle seitlich wischen, um alle Spalten zu sehen.
                </p>
                <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Merkmal</th>
                      <th className="num">Rohwert</th>
                      <th className="num">Standardisiert</th>
                      <th className="num">Beitrag zum Logit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drivers.map((f) => (
                      <tr key={f.name}>
                        <td>{f.label}</td>
                        <td className="num">{fmtNum(f.raw, 2)}</td>
                        <td className="num">{fmtNum(f.standardized, 2)}</td>
                        <td className="num" style={{ color: f.contribution >= 0 ? "var(--bad)" : "var(--good)" }}>
                          {f.contribution >= 0 ? "+" : ""}
                          {fmtNum(f.contribution, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                <p className="muted">
                  Positive Beiträge erhöhen die Wahrscheinlichkeit, negative senken sie. Die
                  Standardisierung nutzt Mittelwert und Streuung der Trainingsdaten (2001–2019).
                </p>
              </details>
            ) : null}

                <p className="muted" style={{ marginTop: 8 }} data-main-model-data-note>
                  Modellstand: {live.source.magLatest ? fmtTime(live.source.magLatest) : "–"}
                  {live.source.magLatest ? localSuffix(live.source.magLatest) : ""} · Quelle:{" "}
                  {sourceText(live.source)}
                  {live.source.stale ? " · SWPC-Daten veraltet" : ""}.
                  Berechnet um {fmtTime(live.fetchedAt)}
                  {localSuffix(live.fetchedAt)}. Hauptmodell: 60-Minuten-Modell 3.0.0.
                </p>

                <details
                  className="secondary-model"
                  id="zweites-modell"
                  open={onsetDetailsOpen}
                  onToggle={(e) => setOnsetDetailsOpen(e.currentTarget.open)}
                >
                  <summary>
                    Zweites Modell (v5): Substurm-Onset-Prognose 15 / 30 / 60 min mit Verlauf
                    <MaterialIcon name="expand_more" className="disclosure-icon" />
                  </summary>
                  <details className="overview-fold">
                    <summary>
                      Hinweise zum zweiten Modell
                      <MaterialIcon name="expand_more" className="disclosure-icon" />
                    </summary>
                    <p className="muted secondary-model-intro">
                      Zusätzliches, eingefrorenes Modell (LightGBM + XGBoost) aus 1-Minuten-Rohdaten
                      der aktiven SWPC-Quelle. Für draußen gilt das 60-Minuten-Modell 3.0.0 im
                      Bereich „Übersicht“; die Modelle werden nicht gemischt. Die Modellgewichte
                      (ca. 16,8 MB) werden für die Übersicht oder diesen Bereich geladen, sobald
                      Live-Daten vorliegen; die ausführliche Kachel und der Verlauf bleiben in
                      diesem Details-Aufklapper.
                    </p>
                  </details>
                  {onsetDetailsOpen ? (
                    <OnsetLiveSection
                      live={live.onset}
                      fetchedAtIso={fetchedAtIso}
                      nowMs={nowMs}
                      models={onsetModels}
                      modelState={onsetModelState}
                      status={onsetStatus}
                      onRetryModels={retryOnsetModels}
                    />
                  ) : null}
                </details>

                <div style={{ marginTop: 14 }}>
                  <ActivityForecastSection
                    status={activityStatus}
                    manifest={activityModels?.manifest ?? null}
                    modelState={activityModelState}
                    onRetryModels={() => setActivityModelAttempt((value) => value + 1)}
                    onOpenAmpel={() => {
                      setLiveSubTab("uebersicht");
                      window.setTimeout(
                        () =>
                          document
                            .getElementById("aktivitaetsampel")
                            ?.scrollIntoView({ block: "start" }),
                        120,
                      );
                    }}
                    nowMs={nowMs}
                    activityHintEnabled={activityHintEnabled}
                    activityHintState={activityHintState}
                  />
                </div>

                <PositiveBayIndex />
              </div>
            ) : null}
          </>
        ) : null}
      </section>
      ) : null}

      {/* ---------------- BEISPIELE ---------------- */}
      {tab === "beispiele" ? (
      <section id="beispiele" role="tabpanel" aria-labelledby="tab-beispiele">
        <StormDemos
          onOpenLive={(target) => {
            setTab("live");
            setLiveSubTab(target?.sub ?? "uebersicht");
            const hash = target?.hash;
            window.setTimeout(() => {
              if (hash) {
                const el = document.getElementById(hash);
                if (el) {
                  let node: HTMLElement | null = el;
                  while (node) {
                    if (node instanceof HTMLDetailsElement) node.open = true;
                    node = node.parentElement;
                  }
                  el.scrollIntoView({ block: "start" });
                  return;
                }
              }
              window.scrollTo({ top: 0, behavior: "smooth" });
            }, 180);
          }}
        />
      </section>
      ) : null}

      {tab === "magnetometer" ? <LiveMagnetometers /> : null}

      {/* ---------------- GEM ---------------- */}
      {tab === "gem" ? (
      <section id="gem" role="tabpanel" aria-labelledby="tab-gem">
        <div className="section-head">
          <div>
            <h2>GEM-Reproduktion: Sturm vom 3.–7. Oktober 2000</h2>
            <p className="muted">
              WINDMI mit nominellen Parametern (Mays et al. 2009) und gleichgerichteter v·Bs-Kopplung,
              getrieben mit OMNI-5-Minuten-Daten. Vergleich mit dem beobachteten AL-Index.
            </p>
          </div>
          {gem ? (
            <span className="muted">
              {fmtTime(gem.window.start)} – {fmtTime(gem.window.end)} · Rechenzeit{" "}
              {fmtNum(gem.computedMs, 0)} ms
            </span>
          ) : null}
        </div>

        {gemError ? <div className="alert error">{gemError}</div> : null}
        {!gem && !gemError ? <div className="alert">Reproduktion wird geladen …</div> : null}

        {gem ? (
          <>
            <div className="two-col">
              <div className="card">
                <h3>Kennzahlen gegen beobachtetes AL</h3>
                <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Zeitraum</th>
                      <th className="num">ARV</th>
                      <th className="num">Korrelation</th>
                      <th className="num">RMSE</th>
                      <th className="num">Min. AL (Modell / Beob.)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Gesamt (5 Tage)</td>
                      <td className="num">{fmtNum(gem.metrics.full.arv, 3)}</td>
                      <td className="num">{fmtNum(gem.metrics.full.cor, 3)}</td>
                      <td className="num">{fmtNum(gem.metrics.full.rmse, 1)} nT</td>
                      <td className="num">
                        {fmtNum(gem.metrics.full.minModel, 0)} / {fmtNum(gem.metrics.full.minObs, 0)} nT
                      </td>
                    </tr>
                    <tr>
                      <td>Ohne 12 h Einschwingzeit</td>
                      <td className="num">{fmtNum(gem.metrics.afterSpinup.arv, 3)}</td>
                      <td className="num">{fmtNum(gem.metrics.afterSpinup.cor, 3)}</td>
                      <td className="num">{fmtNum(gem.metrics.afterSpinup.rmse, 1)} nT</td>
                      <td className="num">
                        {fmtNum(gem.metrics.afterSpinup.minModel, 0)} / {fmtNum(gem.metrics.afterSpinup.minObs, 0)} nT
                      </td>
                    </tr>
                  </tbody>
                </table>
                </div>
                <p className="muted" style={{ marginTop: 10 }}>
                  Veröffentlichte Referenz für diesen Sturm: ARV {fmtNum(gem.published.arvNominalRectified, 2)} mit
                  physikalischen Nominellwerten und {fmtNum(gem.published.arvOptimizedRectified, 2)} mit optimierten
                  Parametern (Horton et al. 2005). Modell-AL = −I₁ / {gem.lambdaAL} (Spencer et al. 2009).
                </p>
                <p className="muted">
                  Onsets mit der 5-Minuten-Regel: beobachtet {gem.onsets.observed}, im Modell{" "}
                  {gem.onsets.model}.
                </p>
              </div>

              <div className="card">
                <h3>Eingabe: interplanetares Magnetfeld Bz (GSM)</h3>
                {gemChart ? (
                  <LineChart
                    times={gemChart.times}
                    timeMode="dm"
                    unit="nT"
                    height={230}
                    ariaLabel="Bz während des GEM-Sturms"
                    series={[{ name: "Bz GSM (nT)", color: "var(--violet)", values: gemChart.bz }]}
                  />
                ) : null}
              </div>
            </div>

            {gemChart ? (
              <div className="card" style={{ marginTop: 14 }}>
                <h3>WINDMI-Modell-AL gegen beobachtetes AL</h3>
                <LineChart
                  times={gemChart.times}
                  timeMode="dm"
                  unit="nT"
                  height={300}
                  ariaLabel="Modelliertes und beobachtetes AL im Oktober 2000"
                  series={[
                    { name: "AL beobachtet (OMNI 5-min)", color: "var(--warn)", values: gemChart.alObs },
                    { name: "WINDMI Modell-AL", color: "var(--accent)", values: gemChart.alModel },
                  ]}
                />
                <p className="muted" style={{ marginTop: 8 }}>
                  Das Modell startet am 3. Oktober um 00:00 UTC aus dem Ruhezustand. Die erste
                  Stunde enthält das Einschwingen; deshalb sind beide Kennzahlen angegeben. Die
                  Modellkurve trifft die beobachteten Substürme in der Zeit und Größenordnung,
                  unterschätzt aber die stärksten Peaks (GEM-Sturm). Der Dst-Output ist in dieser
                  Darstellung nicht gezeigt.
                </p>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
      ) : null}

      {/* ---------------- PRÜFUNG ---------------- */}
      {tab === "pruefung" ? (
        <ValidationTab threshold={threshold} onThresholdChange={setThreshold} />
      ) : null}

      {/* ---------------- METHODE ---------------- */}
      {tab === "methode" ? (
      <section id="methode" role="tabpanel" aria-labelledby="tab-methode">
        <h2>Methodik</h2>
        <div className="two-col">
          <div className="card">
            <h3>Deterministisch: WINDMI</h3>
            <p className="muted">
              Acht gekoppelte nichtlineare Differenzialgleichungen (Runge-Kutta 4. Ordnung,
              Zeitschritt 5 s) beschreiben Energiefluss zwischen Magnetosphärenschweif,
              Zentrum der Plasmaschicht, Ringstrom und ionosphärischem Stromkreis.
            </p>
            <ul className="tight">
              <li>Eingabe: gleichgerichtete Kopplungsspannung v·Bs mit L_eff = 10 R_E, Basis 4 kV.</li>
              <li>
                Entladen (Substurm) beginnt, wenn der Schweifstrom I die kritische Schwelle I_c
                überschreitet; die Übergangsfunktion Θ(U) mit U = (I − I_c)/ΔI steuert den
                Energieverlust.
              </li>
              <li>Ausgabe: AL = −I₁ / λ_AL, λ_AL = 3275 A/nT für den Sturm im Oktober 2000.</li>
              <li>
                Parameter: L = 90 H, C = 5·10⁴ F, Σ = 8 S, I_c = 1,78·10⁷ A, Ω_cps = 2,6·10²⁴ m³,
                u₀ = 4·10⁻⁹, α = 8·10¹¹, τ_E = 30 min, τ_∥ = 10 min, L₁ = 20 H, C_I = 800 F,
                Σ_I = 3 S, L₂ = 8 H, R_prc = 0,1 Ω, R_A2 = 0,3 Ω, B_tr = 5 nT, A_eff = 8,14·10¹³ m²,
                L_y = 3,2·10⁷ m, ΔI = 1,25·10⁵ A (Mays et al. 2009, Tabelle 1).
              </li>
              <li>Gleiche Eingabe ergibt immer die gleiche Ausgabe. Keine Zufallszahlen.</li>
            </ul>
          </div>

          <div className="card">
            <h3>Probabilistisch: logistische Regression</h3>
            <p className="muted">
              Ziel: Wahrscheinlichkeit für einen Substurm-Onset innerhalb der nächsten 60 Minuten.
              Onsets wurden mit den Kriterien von Newell &amp; Gjerloev (2011) aus dem 1-Minuten-AL
              bestimmt.
            </p>
            <ul className="tight">
              <li>
                Merkmale: Newell-Reconnectionsrate (Mittel über 30/60/120/240 min), südwärts
                gerichtetes IMF (60/180 min), Geschwindigkeit, Dichte, Anstieg der
                Reconnectionsrate, Querfeldstärke Bt.
              </li>
              <li>
                Training: 2001–2019 (5-min-Daten, 1 997 503 Beispiele, Basisrate 13,2 %).
                2001–2018: OMNI 5-min; 2019: ACE 5-min.
              </li>
              <li>
                Zeitgetrennte Prüfung: 2022–2024 (315 420 Beispiele, Basisrate{" "}
                {fmtNum(v.baseRate * 100, 1)} %). Die Jahre 2020–2021 dienten nur zur Wahl der
                Schwelle. 2019–2024: Solarwind aus ACE-Echtzeitdaten, AL aus WDC Kyoto (CDAWeb
                war nicht erreichbar).
              </li>
              <li>
                ROC-AUC {fmtNum(v.auc, 3)} · Brier-Score {fmtNum(v.brier, 3)} · TSS {fmtNum(v.tss, 3)}{" "}
                bei Schwelle 0,5 (Trefferquote {fmtNum(v.tpr * 100, 1)} %, Fehlalarmquote{" "}
                {fmtNum(v.fpr * 100, 1)} %).
              </li>
              <li>
                Aktuelles Modell im Test 2022–2024 (Schwelle 0,5): 27,1 % der AL-Onsets und
                28,2 % der SML-Onsets erkannt, 0,15 bzw. 0,15 Fehlalarm-Episoden pro Tag,
                Median-Vorlaufzeit 56 min. Einzeljahre und Schwellen 0,2–0,6 im Tab „Prüfung“.
              </li>
              <li>
                Frühere Prüfung des Modells mit Training nur auf 2001 (Rücktest 2002–2004,
                Schwelle 0,5): 34 % der Onsets erkannt, 0,31 Fehlalarm-Episoden pro Tag (AL),
                Median-Vorlaufzeit 56 min. Details in VALIDATION.md.
              </li>
              <li>
                Der TSS ist bei Schwelle 0,5 niedrig, weil die Basisrate klein ist. Die
                Wahrscheinlichkeit ist deshalb als kontinuierlicher Wert zu lesen, nicht als Ja/Nein-Alarm.
              </li>
            </ul>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Substurm-Onset-Prognose: LightGBM und XGBoost (v5, eingefroren)</h3>
          <p className="muted">
            Eigenes, eingefrorenes Modell für die Wahrscheinlichkeit eines Substurm-Onsets in den
            nächsten 15, 30 oder 60 Minuten. Es ist unabhängig von der logistischen Regression
            (60 min) und nutzt 1-Minuten-Rohdaten der aktiven SWPC-Quelle. Die Gewichte liegen
            unverändert unter <code>public/models/substorm-onset/</code> und werden im Browser
            ausgewertet.
          </p>
          <ul className="tight">
            <li>
              Zwei Modellfamilien (LightGBM, XGBoost) × drei Horizonte (15, 30, 60 min), je nach
              Horizont 256 bis 300 Bäume. 99 kausale Features: 64 Basismerkmale (Statistik über
              120 Minuten für Bt,
              Bx/By/Bz (GSM), vx (GSE), Dichte, Temperatur und Druck; Newell-, Epsilon- und
              VBs-Kopplungen über 30/60/120 min; Dipolneigung sowie UT- und Jahreszeit-Terme)
              plus 35 per Validierungs-Ablation ausgewählte erweiterte Merkmale (kurze Fenster,
              Steigungen, Bz-Südwärts-Anteile, Kopplungsspitzen, 360-min-Kontext, EWMA,
              Clock-Angle, Druckverhältnis).
            </li>
            <li>
              Erdzeit kausal aus L1:{" "}
              <code>earth_time = floor_minute(observation_time + 1.410.000 km / speed)</code>;
              Zeilen mit speed außerhalb 150–2200 km/s oder Lag &gt; 180 min entfallen, mehrere
              Zeilen derselben Erde-Minute werden gemittelt. Nur Erde-Minuten vor der Ausgabezeit
              werden verwendet. Geschlossene Lücken ≤ 5 min werden vorwärts gefüllt und maskiert,
              offene Randlücken nie; <code>*_last</code> ist der ungefüllte Rohwert der Minute
              t − 1.
            </li>
            <li>
              Quellenpolitik: SOLAR-1 primär, IMAP-Backup füllt fehlende SOLAR-1-Minuten
              (gekennzeichnet), ACE als letzter Rückfall; je Minute genau eine Quelle, DSCOVR nie
              verwendet. SOLAR-1/ACE-Zeilen brauchen <code>active: true</code>; SWPC markiert
              IMAP-Zeilen als inaktiv, vollständige IMAP-Messpaare werden als Backup genutzt.
              <code>vx</code> ist <code>proton_vx_gse</code>;
              nur bei fehlendem Wert gilt <code>−speed</code>. Druck ={" "}
              <code>2e-6 · Dichte · speed²</code>.
            </li>
            <li>
              Kalibrierung: <code>isotonic_linear</code> (365 Tage nominal), stückweise lineare
              Interpolation der gespeicherten Stützstellen. Die Kachel zeigt zusätzlich rohe
              Margins, die Schwellen (<code>tss_optimal</code>,{" "}
              <code>alarm_budget_1pct</code>, <code>alarm_budget_5pct</code>) sowie
              Kalibrierfenster-Kennzahlen 2025-11 bis 2026-10 aus{" "}
              <code>public/data/onset-holdout.json</code> (ausführlich im Tab „Prüfung“). Diese
              Kennzahlen sind in-sample und keine unabhängige Holdout-Leistung. Es ist kein
              operativer Betriebspunkt festgelegt.
            </li>
            <li>
              Labels: ausschließlich Newell &amp; Gjerloev (2011), Onsetliste von SuperMAG.
              Training auf 1995-01-01 bis 2024-12-31 20:59 UTC (Early Stopping auf Validierung
              2025), Refit auf Training + Validierung bis 2025-10-31 23:59 UTC. Kalibrierung und
              Schwellen nutzen ausschließlich das Kalibrierfenster 2025-11-01 bis 2026-10-31
              20:59 UTC. Das Testfenster 2026-11-01 bis 2027-10-31 ist gesperrt und wurde nicht
              ausgewertet; die einmalige Endauswertung folgt, sobald die Daten vorliegen.
            </li>
            <li>
              Verlauf (Archiv): Die Diagramm-Kachel unter der Prognose zeigt standardmäßig das
              Archiv der tatsächlich ausgegebenen Onset-Prognosen (GitHub-Actions-Workflow{" "}
              <code>onset-check.yml</code>, etwa alle 15 Minuten, Branch <code>onset-log</code>, ca.
              32 Tage Aufbewahrung, Zeitraum 24 h / 7 Tage / 30 Tage). Jede Ausgabe speichert nur
              abgeleitete Modellwerte, Status, Quelle, Datenalter, Qualitätsgates und fünf
              kompakte Eingabewerte – keine SuperMAG-Daten und keine SWPC-Rohdaten. Die App fragt
              SuperMAG zur Laufzeit nie ab; das Archiv enthält nur SWPC-Modellwerte. Lücken durch
              verpasste oder fehlgeschlagene Läufe bleiben Brüche (keine Interpolation). Quelle
              ist die öffentliche Datei <code>onset_history.json</code> auf dem Branch{" "}
              <code>onset-log</code> (überschreibbar per{" "}
              <code>NEXT_PUBLIC_ONSET_ARCHIVE_URL</code>).
            </li>
            <li>
              Verlauf (Rückblick 6/12/24 h): Alternativ rechnet die Kachel den Verlauf mit
              denselben eingefrorenen Modellen, derselben kausalen Feature-Pipeline und denselben
              Mindestgrenzen (≥ 50 % Rohabdeckung, ≥ 50 % gültige IMF-/Plasma-Minuten, Randlücke ≤
              15 min) rückblickend aus den aktuellen SWPC-Rohdaten im 15-Minuten-Raster. Das
              Archiv bleibt bei veralteten Live-Daten sichtbar (mit Warnhinweis), der Rückblick
              bleibt dann ausgeblendet. SWPC liefert etwa 24 h, daher fehlen am Anfang des
              Rückblicks meist die ersten ~2 h Vorgeschichte. Das Diagramm bietet Horizont- und
              Modellfilter, Schwellenlinien, Quellenband, AL-Onset-Marker, Antippen/Tastatur für
              Werte und eine Wertetabelle; die Berechnung läuft in einem Web Worker (mit
              Main-Thread-Fallback).
            </li>
            <li>
              Automatische Aktualisierung: Die Live-Ansicht lädt alle 5 Minuten neu, pausiert bei
              verstecktem Tab und lädt beim Zurückkehren nach, wenn das Intervall abgelaufen ist.
              „Jetzt aktualisieren“ lädt manuell; der Countdown zeigt das nächste Update. Schlägt
              ein Abruf fehl, bleiben die zuletzt geladenen Live-Daten sichtbar und es wird nach
              60 s erneut versucht.
            </li>
            <li>
              Schnellstatus „Jetzt beobachten?“: fasst im Bereich „Übersicht“ oben vorhandene Werte
              zusammen, ohne neue Vorhersage. Grundlage sind die 60-Minuten-Wahrscheinlichkeit des
              Modells 3.0.0 mit der gewählten Schwelle, die Tendenz (aktueller Modellwert gegen
              denselben Modellwert auf Daten von vor 60 Minuten), die Sonnenhöhe (dunkel unter −6°)
              und die aktuelle Bewölkung von Open-Meteo für den gewählten Ort (gespeicherte Orte
              oder Standort aus „Lokale Sichtbarkeit“). Tiefe Wolken ab 80 % sperren; fehlen
              Schichtwerte, gilt die Gesamtwolke. Wetter älter als 60 Minuten gilt als veraltet
              und zählt nicht als freie Sicht. Ein heller Mond ergänzt nur einen
              Kontrast-Hinweis, er sperrt nicht. Schnellstatus und Beobachtungsalarm nennen
              außerdem die Oval-Lage als kurzen Zusatz (Unterkante bei 120 km, mögliche rote
              Beamer bis rund 250 km). Fehlen Wahrscheinlichkeit, Standort oder Wolken oder sind
              die Solarwind-Daten älter als 15 Minuten, bleibt die Aussage vorsichtig oder lautet
              „Keine Aussage“; fehlende Werte zählen nie als null. Die Tendenz ist ein
              nachträglicher Vergleich, keine Prognose. Der Schnellstatus ist ein Hinweis und
              kein Warndienst. Zusätzlich zeigt die Oval-Karte und der Schnellstatus die
              Modell-AL-Schwelle, ab der diffuses Licht und Hauptoval den gewählten Ort bei
              seiner jetzigen MLT erreichen (Rückwärtssuche im Feldstein-Starkov-Oval, Näherung,
              Modellgrenze 650 nT; kein neues Modell). Die Schwelle wird im Untertab
              „Einstellungen“ gewählt; dieselbe Wahl gilt im Tab „Prüfung“.
            </li>
            <li>
              Live-Ansicht in vier Untertabs: „Übersicht“ (Schnellstatus, die bis zur
              Live-Absicherung als experimentell gekennzeichnete Aktivitätsampel |AL| mit
              Verweis auf „Daten &amp; Modelle“, Hauptmodell 60-Minuten-Modell 3.0.0 und
              Polarlicht-Oval), „Vor Ort“ (lokale Sichtbarkeit,
              gespeicherte Orte, Himmelsrichtung, Fotografie-Fenster, Belichtungsrechner),
              „Einstellungen“ (Beobachtungsalarm, Bz-Vorwarnung, Systemhinweis, Alarmtest,
              Wahrscheinlichkeitsschwelle, Standortübersicht mit Wechsel zu „Vor Ort“) und
              „Daten &amp; Modelle“ (ausführliche Aktivitätskachel mit Daten und Modellen,
              WINDMI, Solarwind, Diagramm, Drivers, Modellstand). Die
              Übersicht zeigt Status, Prognose, Oval, die kompakte Aktivitätsampel und
              ausgelöste Hinweise; Schalter und
              Erklärungen stehen unter „Einstellungen“, die beiden Alarm-Statusanzeigen in der
              Outdoor-Leiste unten (ein- und ausblendbar). Die vier Aktivitätsmodelle
              (ca. 7,8 MB) werden mit der Übersicht geladen, sobald Live-Daten vorliegen, oder
              beim Einschalten der Hinweise. Das zweite Modell (v5:
              Substurm-Onset-Prognose 15/30/60 min mit Verlauf) steht unter „Daten &amp; Modelle“
              in einem eingeklappten Detailbereich und wird erst beim Öffnen geladen; die
              Gewichte (ca. 16,8 MB) werden nicht beim Seitenaufruf übertragen. Die Modelle werden
              nicht gemischt: Für draußen gilt das 60-Minuten-Modell 3.0.0. Die
              Aktualisierungsleiste bleibt in allen Untertabs sichtbar. Auf schmalen Bildschirmen
              bis 640 px bleibt „Live-Vorhersage“ als einziger fester Haupt-Tab sichtbar; links
              davor öffnet ein Menü-Symbol die übrigen Haupt-Tabs. Ab 641 px bleibt die gewohnte
              Tab-Leiste.
            </li>
            <li>
              Gespeicherte Orte, Himmelsrichtung und Kompass: Bis zu 5 benannte Orte (Name und
              Koordinaten, Duplikate werden abgelehnt) werden nur lokal im Browser gespeichert
              (localStorage, Schlüssel <code>substorm-places-v1</code>) und lassen sich im
              Schnellstatus oder unter „Vor Ort“ wechseln und löschen. Die Himmelsrichtung zum
              Polarlicht-Oval ist eine Näherung: CGM-Pol 83,71° N, 276,51° O (Bezugsjahr 2025,
              110 km), gerade Peilung zum Pol, Ovalgrenze aus der Feldstein-Starkov-Näherung in
              120 km Höhe als Unterkante und zusätzlich in rund 250 km Höhe für mögliche rote
              Beamer.
              Daraus folgen eine Peilung, ein Himmelsrichtungswort und Höhenangaben über dem
              Horizont; ist die Unterkante verdeckt, die 250-km-Höhe aber darüber, nennt die
              Überschrift direkt die möglichen roten Beamer. Zusätzlich sucht die Karte im
              Feldstein-Starkov-Oval, ab welchem |Modell-AL| Unterkante und 250-km-Höhe den
              Horizont überschreiten (Näherung bei jetziger MLT, 18–650 nT, auf 5 nT gerundet).
              Liegt der Ort im Oval, lautet der Hinweis „Blick nach … oder über den
              Kopf“. Die Kompasshilfe nutzt den Browser-Kompass (webkitCompassHeading oder
              absoluter Geräteausrichtungswinkel), fragt die Berechtigung ab und zeigt die
              Differenz zur Zielpeilung (±15° gelten als passend). Ohne Sensor oder Berechtigung
              erscheint nach 3 s eine Meldung; die Peilung bleibt als Zahlenangabe sichtbar.
            </li>
            <li>
              Nacht- und Dunkelheitsfenster (Fotografie-Fenster): Für die nächsten 48 h werden bis
              zu 3 zusammenhängende Zeitfenster aus den stündlichen Open-Meteo-Werten gezeigt.
              Kriterien: astronomisch dunkel (Sonne unter −18°), Bewölkung ≤ 50 %, Regen ≤ 0,1
              mm/h und Regenrisiko ≤ 50 %. Fehlende Stundenwerte gelten nie als klar oder trocken;
              eine Lücke unterbricht das Fenster. Für jedes Fenster werden Beginn und Ende in UTC,
              Dauer, Bewölkungsspanne, Regen, gefühlte Temperatur, Wind, Mondphase, Mondhöhe und
              Mondbeleuchtung genannt. Der Mond schließt ein Fenster nicht aus; ein Hinweis
              markiert helle Monde (Höhe über dem Horizont und Beleuchtung ≥ 50 %).
              Dämmerungszeiten (Sonne −18° bis −6°) werden in 5-Minuten-Schritten angenähert. Die
              Schwelle im Schnellstatus bleibt bei −6°; die Fenster nutzen −18° und sind so
              beschriftet. Die Fenster sind ein Wegweiser für klares, dunkles Wetter, keine
              Garantie für freie Sicht.
            </li>
            <li>
              Belichtungsrechner für Polarlichtfotos (Untertab „Vor Ort“, Näherung): Aus
              Brennweite, Sensorformat, Auflösung und Blende werden die NPF-Regel
              ((35 × Blende + 30 × Pixelgröße in µm) / Brennweite) und die 500-Regel
              (500 / (Brennweite × Crop)) berechnet; die Pixelgröße ist aus Sensorfläche und
              Auflösung geschätzt. Der kleinere Wert gilt als vorsichtigerer Startwert. Dazu
              werden Dämmerung (Sonne über −6°: zu hell; −6° bis −18°: Dämmerung; unter −18°:
              astronomisch dunkel) und Mondhöhe/-beleuchtung eingeordnet sowie ISO-Startwerte bei
              offener Blende (400–800 bei hellem Mond, 800–1600 in der Dämmerung, 1600–3200 bei
              dunklem Himmel) und ein Blendenhinweis genannt. Keine Kamerasteuerung, keine
              Speicherung, keine Garantie für die Belichtung.
            </li>
            <li>
              Beobachtungsalarm (Untertab „Einstellungen“): Eine lokale Hilfe, die nur bei
              geöffnetem, sichtbarem Tab arbeitet. Die Schalter für Beobachtungsalarm,
              Bz-Vorwarnung und Systemhinweis, die Wahrscheinlichkeitsschwelle sowie die
              optionalen Aktivitätshinweise (an/aus) und ihre Mindeststufe (Gelb, Orange oder
              Rot) werden lokal im Browser gespeichert (localStorage, Schlüssel{" "}
              <code>substorm-alert-v1</code>); ausgelöste Zustände und Zeitpunkte werden nicht
              gespeichert. Nach dem Neuladen kann ein
              weiterhin aktiver Alarm deshalb erneut auslösen; Ton gibt der Browser erst nach
              der ersten Berührung frei. Die Outdoor-Leiste zeigt den Alarmstatus auf jedem
              Tab, solange sie eingeblendet ist;
              die Übersicht zeigt ausgelöste Hinweise. Nach dem Einschalten löst sie
              einmal pro zusammenhängender „Jetzt
              beobachten“-Phase (Alarm aktiv, dunkel, tiefe Wolken unter 80 % bzw. Gesamtwolken
              ohne Schichtwerte, Wetter höchstens 60 Minuten alt, frische Solarwind-Daten)
              einen Ton (Web Audio, 880/1175 Hz) und Vibration aus. Hinweis und optionaler
              Systemhinweis nennen zusätzlich die Oval-Lage und bei hellem Mond den
              Kontrast-Hinweis. „Alarm testen“ spielt Ton und
              Vibration sofort; ein optionaler Systemhinweis wird nur nach ausdrücklicher Freigabe
              und nur bei eingeschaltetem Schalter angezeigt (Test hinzufügen). Dafür registriert
              die App nur bei Bedarf einen Service Worker, der lokale Hinweise anzeigt (nötig
              für Android-Chrome) und keine Seiten cached. Bleibt das Verdikt
              gleich, wird nicht erneut erinnert; erst ein anderes Verdikt setzt die Phase zurück.
              Bei verstecktem Tab wird nicht ausgelöst und nach dem Sichtbarwerden nachgeholt. Der
              Der ausgelöste Alarmzustand wird nicht gespeichert; der Alarm nutzt keinen
              Push-Dienst und ist kein Warndienst. Ton, Vibration und Systemhinweis hängen vom
              Browser und den Geräteeinstellungen ab.
              Zusätzlich lässt sich unabhängig davon eine <strong>Bz-Vorwarnung</strong>
              im selben Untertab einschalten: Sie meldet einmal je Episode mit Ton, Vibration und optionalem
              Systemhinweis, wenn der letzte Bz-Wert (GSM) auf −8 nT oder tiefer fällt oder der
              Sonnenwind 550 km/s oder mehr erreicht – auch bevor die Wahrscheinlichkeitsschwelle
              greift. Die Episode bleibt aktiv, solange Bz ≤ −5 nT oder der Sonnenwind ≥ 500 km/s
              ist; erst danach ist eine neue Vorwarnung möglich. Daten, die älter als 15 Minuten
              sind, lösen nicht aus. Die Vorwarnung hat eine höhere Fehlalarmgefahr, gilt nur bei
              geöffnetem, sichtbarem Tab und ist kein Warndienst.
            </li>
            <li>
              Outdoor-Bedienung: Eine Leiste unten bietet Nachtmodus (Rot-/Bernsteinpalette
              auf Schwarz), Dimmer (0–80 % in 10-%-Schritten, dunkelt nur die Seite ab, nicht die
              Systemhelligkeit), „Bildschirm wach halten“ über die Browser-Funktion Screen Wake
              Lock sowie die beiden Statusanzeigen für Beobachtungsalarm und Bz-Vorwarnung.
              Über den Pfeil-Knopf rechts oben lässt sich die Leiste ausblenden; ausgeblendet
              erscheint unten rechts „Outdoor-Leiste einblenden“. Nachtmodus, Dimmer und der
              Ein-/Ausblendzustand werden nur lokal im Browser gespeichert und vor dem ersten
              Bild angewendet. Das Wachhalten gilt nur für die sichtbare Seite, wird vom Browser
              beim Ausblenden des Tabs freigegeben und beim Zurückkehren erneut angefordert;
              unterstützt der Browser es nicht oder lehnt er es ab, zeigt die Leiste das an. Das
              Wachhalten belastet den Akku. Die Leiste ist in allen Tabs der Hauptseite verfügbar
              und steht bewusst nicht im Untertab „Einstellungen“, damit Nachtmodus, Dimmer,
              Wachhalten und die beiden Alarm-Statusanzeigen nachts ohne Umweg im Blick sind.
            </li>
            <li>
              Rückblickende Prüfung und Drift: Der Workflow wertet das Archiv einmal täglich gegen
              AL-Onsets aus OMNI 1-min aus (Newell &amp; Gjerloev 2011; Label y = 1 bei AL-Onset im
              Fenster [Ausgabezeit, Ausgabezeit + Horizont), Abdeckung bis +30 min). OMNI ist
              verzögert; anfangs lautet der Status „keine OMNI-Abdeckung“, danach „zu wenige
              Stichproben“. Die App liest nur die kompakte Datei{" "}
              <code>onset-verification.json</code> aus dem Daten-Repo (täglich vom Workflow
              aktualisiert; bei Ausfall nutzt die App den eingebauten Datenstand). Die Details
              der Verlaufskachel prüfen Archivabdeckung,
              Quellenwechsel, Abweichungen zwischen archivierten und rückblickend berechneten
              Werten, den Kalibrierstützstellen-Bereich, Plausibilität der Eingaben und die
              Aktivitäts-Terzile des Manifests; eine vollständige Eingabe-Drift-Analyse fehlt,
              weil der App Trainings-Quantile je Feature fehlen. Die AL-Kennzahlen sind
              rollierend und ersetzen keine Testfenster-Auswertung.
            </li>
            <li>
              Mindestqualität und Datenalter: Eine Wahrscheinlichkeit erscheint nur bei mindestens
              50 % Rohabdeckung im 120-Minuten-Fenster und mindestens 50 % gültigen IMF- und
              Plasma-Minuten; sonst zeigt die Kachel „Keine Aussage – Eingaben unvollständig“ mit
              den Abdeckungswerten. Ist die jüngste aktive SWPC-Beobachtung älter als 15 Minuten
              (gegenüber Abruf-/Anzeigezeit), zeigt die Kachel „Keine Aussage – SWPC-Daten
              veraltet“ und keine Wahrscheinlichkeit. Fehlt eine nutzbare SOLAR-1-/IMAP-/ACE-Quelle, bleibt
              die Kachel ohne Aussage. Feature-Vertrag, Herkunft und Prüfsummen:{" "}
              <code>public/models/substorm-onset/README.md</code>.
            </li>
          </ul>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Experimentelle Aktivitätsprognose |AL| (30/60 min)</h3>
          <p className="muted">
            Zusätzliches, experimentelles Modell für die mittlere |AL| in einem 5-Minuten-Fenster
            ab t+30 bzw. t+60 Minuten. Es steht in der Übersicht, ist dort bis zur Absicherung
            gegen den Live-Betrieb als experimentell gekennzeichnet und lädt seine vier
            Gewichte (ca. 7,8 MB) mit der Übersicht, sobald Live-Daten vorliegen (oder beim
            Einschalten des optionalen lokalen Hinweises in den Einstellungen); Daten und
            Modelle stehen unter „Daten &amp; Modelle“. Es ist kein amtlicher Alarm- oder
            Ersatzmodell. Der optionale lokale Hinweis ist standardmäßig aus, nutzt keinen Push
            und keine neuen Dienste. Die Kachel zeigt eine experimentelle vierstufige
            Aktivitätsanzeige auf Basis des H=60-Mittels (Grün unter 200, Gelb 200 bis unter
            300, Orange 300 bis unter 500, Rot ab 500 nT); Farbe steht nie allein, sondern mit
            Stufe und Wert. Optionale lokale Hinweise sind standardmäßig aus, nutzen keinen Push
            und lösen ab wählbarer Mindeststufe (Standard Orange, wählbar Gelb/Orange/Rot)
            höchstens einmal je Stufe und Episode aus, zurückgesetzt unter 180 nT, und gelten nur
            bei geöffnetem, sichtbarem Tab; die Texte bezeichnen alles ausdrücklich als
            experimentell, nicht als amtlichen Alarm, nicht als Wahrscheinlichkeit und nicht als
            Aussage zu Polarlichtsichtbarkeit.
          </p>
          <ul className="tight">
            <li>
              Ziel: <code>|AL| = max(0, −Mittel(AL))</code> über{" "}
              <code>[t+H, t+H+5 min)</code>, 5-Minuten-UTC-Raster; Ziel und Prüfung ausschließlich
              aus AL/AE (OMNI). Kein Kp, kein OVATION und keine SuperMAG-Eingaben.
            </li>
            <li>
              Vier LightGBM-Modelle: <code>tweedie15</code> (Mittel, Rohwert per{" "}
              <code>exp</code>) und <code>quantile75_full</code> (oberes Quartil, α = 0,75,
              direkte nT-Prognose), je H=30 und H=60; Ausgabe bei 0 nT begrenzt. Nur für H=60
              folgt beim Mittel die monotone obere Hinge-Tail-Abbildung{" "}
              <code>p + 0,7826·max(0, p − 200 nT)</code> (ohne 0-Klemmung); H=30 und oberes
              Quartil bleiben ohne Tail-Abbildung. Kein Baseline-Modell.
            </li>
            <li>
              Gleiche 99 kausalen Features, gleiche L1→Erde-Verschiebung, gleiche Quellenpolitik
              (SOLAR-1 primär, IMAP-Backup gekennzeichnet, ACE als letzter Rückfall) und
              gleiche Qualitätsgates wie die v5-Onset-Kachel:
              Ausgabezeit = jüngste aktive Beobachtungsminute + 1 min (Erdzeit), keine Aussage bei
              Datenalter über 15 Minuten oder weniger als 50 % Abdeckung/gültigen Minuten.
            </li>
            <li>
              Training 1995–2024, Early Stopping auf Validierung 2025; Kalibrierfenster
              2025-11 bis 2026-10 zur Auswertung und zum Fit der H=60-Tail-Abbildung (Ziel
              Top-Dezil-Bias −8 %). Die Abbildung senkt den Top-Dezil-Bias, hebt aber den
              Mittelwert an (Kalibrierung +16,9 %, Validierung +22,6 %, Vorwärts +13,8 %, Live
              +10,6 %); das ist der Preis für eine monotone Abbildung ohne 0-Klemmung. Testfenster
              2026-11 bis 2027-10 gesperrt und nicht ausgewertet.
            </li>
            <li>
              Die Modelle wurden auf 5-Minuten-OMNI trainiert und laufen auf 1-Minuten-SWPC-Daten;
              die Live-Domäne wurde mit archivierten ACE-1-Minuten-Daten gegen OMNI geprüft
              (2025-01 bis 2026-10; 99,99 % Gates, Merkmalskorrelation Median 0,883, Rohabdeckung
              76,4 %). Für das H=60-Mittel roh ohne Tail-Abbildung liegt der Live-RMSE +2,6 % über
              OMNI auf denselben Zeiten; mit Tail-Abbildung beträgt der Live-Top-Dezil-Bias −10,3 %.
              Ohne SOLAR-1-Historie; Grenzen siehe Modell-README:{" "}
              <code>public/models/activity/</code>.
            </li>
          </ul>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Polarlicht-Oval: Feldstein-Starkov</h3>
          <p className="muted">
            Die Breite und MLT des Polarlicht-Ovals werden aus dem Betrag des WINDMI-Modell-AL mit
            dem statistischen Modell von Starkov (1994a) berechnet. Die Koeffizienten stehen in
            Sigernes et al. (2011), Anhang A.
          </p>
          <ul className="tight">
            <li>
              In korrigierter geomagnetischer Kolatitude θ und magnetischer Ortszeit t: θ_m = A_0m +
              A_1m cos[15(t + α_1m)] + A_2m cos[15(2t + α_2m)] + A_3m cos[15(3t + α_3m)]. m = 0 ist die
              polwärtige Grenze, m = 1 die äquatorwärtige Grenze des Ovals, m = 2 die äquatorwärtige
              Grenze des diffusen Polarlichts.
            </li>
            <li>
              Jeder Koeffizient A_im und α_im ist ein kubisches Polynom in log10|AL| (Starkov 1994a;
              Sigernes et al. 2011, Gl. 3). Die Breite ist MLAT = 90° − θ.
            </li>
            <li>
              Eingabe ist |AL| aus dem WINDMI-Lauf (Modell-AL, kein beobachtetes AL). Der
              Gültigkeitsbereich ist auf 18–650 nT begrenzt; das entspricht Kp 0–9 nach der
              Umrechnung von Starkov (1994b): AL = 18 − 12,3 Kp + 27,2 Kp² − 2,0 Kp³.
            </li>
            <li>
              Die Zeiten sind magnetische Ortszeit (MLT, 12 = Mittag, 0 = Mitternacht) und beziehen
              sich auf die Nordhalbkugel; die Südhalbkugel ist das Spiegelbild. Das Oval ist eine
              statistische Klimatologie für die aktuelle Aktivität, keine Vorhersage der Feinstruktur.
            </li>
            <li>
              Abgleich: Gegen IMAGE-FUV-WIC-Satellitengrenzen (Version 2) an allen 734 Tagen mit
              gültigen Grenzen (Mai 2000 – Oktober 2002, 171 311 Zeitpunkte, 1 539 677 MLT-Sektoren)
              in gemeinsamen CGM-Koordinaten passt die polwärtige Grenze gut (Abweichung +1,4°,
              MAE 2,9°); die äquatorwärtige WIC-Grenze liegt im Mittel 5,1° weiter äquatorwärts
              (MAE 5,3°, aktiv 6,0°, ruhig 4,4°) und das WIC-Oval ist 6,6° breiter. Gegen die
              Modellgrenze des diffusen Polarlichts (m = 2) sinkt die äquatorwärtige Abweichung
              auf −1,9° (MAE 2,9°). Die Umrechnung von AACGM nach CGM ändert den Bias um 0,2°; für
              die vielen Punkte wird eine geprüfte Näherung genutzt (Fehler in der Breite höchstens
              0,08°). Die frühere 7-Tage-Stichprobe zeigt dieselbe Richtung. Eine Live-Stichprobe
              gegen NOAA OVATION (18.12.2026, ruhig) hängt stark von der Schwelle ab: Bei 10 % liegt
              die äquatorwärtige OVATION-Grenze 4,5° weiter äquatorwärts, bei 20 % stimmen die
              Nachtgrenzen auf etwa 1° überein (Details in VALIDATION.md und im Tab „Prüfung“).
            </li>
          </ul>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Boden-Substurmerkennung: Breitengrad-Ring</h3>
          <ul className="tight">
            <li>
              Neun Stationen an acht Standorten bei 62,9–68,9° geomagnetischer Breite
              (Dipol-Näherung, Pol 80,85° N, 72,76° W): CMO (College), YKC02 (Yellowknife), FCC
              und FCC02 (Fort Churchill; FCC02 ist die Reserve am selben Standort), SNK
              (Sanikiluaq), NAQ (Narsarsuaq), ABK (Abisko), LYC (Lycksele), SOD (Sodankylä). Fünf
              sind INTERMAGNET-Stationen über BGS GIN/HAPI; YKC02, FCC, FCC02 und SNK sind
              NRCan-Stationen über NRCan-FDSN. Sie liegen auf einem Breitengrad-Gürtel des
              Polarlichtgürtels und verteilen sich über Längengrade von Alaska bis Skandinavien.
            </li>
            <li>
              Pro Station: ΔX(t) = X(t) − Median von X über [t − 120 min, t − 60 min]. Der
              Abstand von 60 min hält die Onset-Bucht aus der Referenz heraus.
            </li>
            <li>
              Index IL(t) = Minimum von ΔX(t) über alle Stationen mit gültigem Wert (mindestens 3
              Stationen), analog zum IL-Index von Newell &amp; Gjerloev (2011).
            </li>
            <li>
              Onsets: dieselben Regeln wie für AL (Newell &amp; Gjerloev 2011) auf IL: Abfall um
              mehr als 15/30/45 nT in 1/2/3 min und mittlere Abnahme um mehr als 100 nT in den
              folgenden 26 min (mindestens 21 gültige Werte), 30 min Sperrzeit. Bestätigt wird
              ein Onset nur, wenn mindestens 2 Stationen in 1–3 min um mehr als 15 nT abfallen;
              ein Ausreißer einer einzelnen Station löst keinen Onset aus.
            </li>
            <li>
              Geprüft gegen AL-Onsets aus OMNI 2016 (1 600 auswertbare Onsets): 44,4 % innerhalb
              von ±15 min erkannt (710), 67,6 % der Boden-Onsets passen zu einem AL-Onset
              (709/1 049), Median des Zeitversatzes 0 min, Korrelation IL–AL 0,74. Gültige
              IL-Werte in 99,98 % der Minuten. Einzelheiten in VALIDATION.md.
            </li>
          </ul>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Gegenprobe: Stürme G1 bis G5 (2023–2026)</h3>
          <p className="muted">
            Eigene Seiten mit 179 Stürmen der Stufen G1 bis G5 (Kp ≥ 5−) seit 2023, außerhalb des
            Trainingszeitraums 2001–2019 (2023–2024 im Testzeitraum 2022–2024, 2025–2026 danach);
            4 weitere G1-Stürme hatten zu wenige ACE-Daten und sind nicht enthalten. Die Auswertung ist nach Stufe getrennt und zeigt, wo die Modelle
            zuverlässig arbeiten. Je Sturm: beobachtetes AL (WDC Kyoto) gegen WINDMI-Modell-AL und
            die Wahrscheinlichkeit des Modells 3.0.0, mit Kennzahlen (ARV, Korrelation, AUC,
            Brier, Trefferquote, Fehlalarme pro Tag) und Zeitreihen.
          </p>
          <ul className="tight">
            <li>
              Daten: ACE-1-min-Echtzeitdaten (NOAA-SWPC-Archiv über NASA Solarsoft), mit
              (1,5·10⁹ m − 10 R_E)/v auf Erde verschoben und zu 5-min-Mitteln gemittelt, sowie
              Kyoto-AL/Dst (vorläufig) und GFZ-Kp. Die Zeitverschiebung ist genähert und ersetzt
              keine OMNI-Korrektur.
            </li>
            <li>
              Ergebnis WINDMI: Am zuverlässigsten bei G2 und G3 (Median-ARV 0,83 und 0,82;
              Median-r 0,68 und 0,66; ARV ≤ 1 bei 67 % bzw. 72 % der Stürme). Bei G1 schwächer
              (Median-ARV 0,98, nur 52 % mit ARV ≤ 1), weil die AL-Schwankung im Fenster klein
              ist. Bei G4 stark schwankend (Median-ARV 0,83, aber 5 von 11 über 1), bei G5
              unzuverlässig (ARV 5,28; Mai 2024: −6089 statt −3338 nT).
            </li>
            <li>
              Ergebnis Wahrscheinlichkeitsmodell: Die Rangordnung bleibt bei G1 bis G4 ähnlich
              (Median-AUC 0,72–0,77; je Sturm 0,45–0,96), bei G5 0,86. Die Trefferquote steigt
              mit der Basisrate (Median 30 % bei G1 bis 59 % bei G4, 94 % bei G5), die
              Median-Alarmzeit von 3,3 h (G1) auf 14,7 h (G4) und 52,7 h (G5). Für sich allein
              ist die Trefferquote deshalb kein Maß für Zuverlässigkeit. Details in VALIDATION.md.
            </li>
          </ul>
          <p style={{ marginBottom: 0 }}>
            <Link href="/sturm">
              Zur Gegenprobe der Stürme G1 bis G5
              <MaterialIcon name="arrow_forward" className="material-icon-inline" />
            </Link>
          </p>
          <p className="muted" style={{ marginBottom: 0 }}>
            Drei Beispiel-Stürme (G3, G4 und G5) werden im Tab „Beispiele“ Schritt für Schritt
            gelesen; G5 als kompakter Grenzfall.
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h3>Daten</h3>
          <ul className="tight">
            <li>
              Echtzeit: NOAA SWPC Real-Time Solar Wind (RTSW, 1-Minuten-Werte von SOLAR-1,
              IMAP und ACE am L1-Punkt), Felder Bz GSM, By GSM, Geschwindigkeit, Protonendichte.
              Das Hauptmodell 3.0.0 nutzt je 5-Minuten-Bin genau eine Quelle: SOLAR-1 primär,
              IMAP füllt Lücken von SOLAR-1 (gekennzeichnet), ACE als letzter Rückfall;
              DSCOVR und unbekannte Quellen werden verworfen.
              Fester 5-Minuten-Raster mit Lücken: Höchstens 30 Minuten werden vorwärts
              aufgefüllt, längere Lücken unterbrechen die Reihe; die Wahrscheinlichkeit braucht
              49 durchgehende gültige Bins bis zum neuesten Bin und ein Datenalter von höchstens
              15 Minuten. WINDMI und Oval nutzen nur die Historie der gewählten Quelle (maximal
              48 Stunden).
            </li>
            <li>
              Onset-Kachel (v5, eingefroren): NOAA-SWPC-RTSW-1-Minuten-Rohdaten (Magnetfeld
              Bt, Bx/By/Bz GSM; Plasma Geschwindigkeit, vx GSE, Dichte, Temperatur) der als aktiv
              Quelle (SOLAR-1 primär, IMAP-Backup für Lücken von SOLAR-1 gekennzeichnet, ACE als
              letzter Rückfall; DSCOVR nie). Label-Quelle der
              eingefrorenen Modelle: SuperMAG-Onsetliste nach Newell &amp; Gjerloev (2011).
              Gewichte, Kalibratoren, Schwellen und Prüfsummen unter{" "}
              <code>public/models/substorm-onset/</code>, beschrieben in{" "}
              <code>public/models/substorm-onset/README.md</code>. Aggregierte
              Kalibrierfenster-Kennzahlen (in-sample; Testfenster gesperrt) unter{" "}
              <code>public/data/onset-holdout.json</code>.
            </li>
            <li>
              Live-Magnetometer: FMI Open Data WFS (finnische Stationen, 1-Minuten-X-Werte,
              CC BY 4.0), USGS Geomagnetism Web Service (Alaska: Barrow, Deadhorse, College,
              Sitka, Shumagin; 1-Minuten-Variation, Public Domain) und INTERMAGNET über den
              BGS-Dienst GIN/HAPI (Sodankylä, Kiruna, Abisko, Lycksele, Hornsund; 1-Minuten-Werte,
              frei mit Quellenangabe). Die Anzeige zeigt ΔX über 2 h.
            </li>
            <li>
              Boden-Substurmerkennung: neun Stationen an acht Standorten auf einem
              Breitengrad-Gürtel bei 63–69° geomagnetischer Breite (College, Yellowknife, Fort
              Churchill mit FCC und FCC02 als Reserve, Sanikiluaq, Narsarsuaq, Abisko, Lycksele,
              Sodankylä). Fünf INTERMAGNET-Stationen liefern „best-avail“-1-Minuten-X-Werte
              (xyzf) über BGS GIN/HAPI; YKC02, FCC, FCC02 und SNK liefern 1-Minuten-X (UFX) als
              miniSEED über NRCan-FDSN (Netz C2, R0). Geprüft gegen AL-Onsets 2016 mit FCC und
              YKC über BGS (Details in VALIDATION.md und im Tab „Prüfung“). Stationsdaten und
              Prüfwerte kommen aus dem Daten-Repo. Die Daten sind vorläufig; die
              Boden-Erkennung ist unabhängig von der Wahrscheinlichkeit aus dem Sonnenwind und
              fließt nicht in das Wahrscheinlichkeitsmodell ein. Quellenprüfung in VALIDATION.md.
            </li>
            <li>
              Historie: NASA CDAWeb HAPI, OMNI_HRO_1MIN (AL_INDEX, 2001–2018) und OMNI_HRO_5MIN
              (By, Bz, Geschwindigkeit, Vx, Dichte, T, AL) für Training (2001–2018),
              GEM-Reproduktion und Oval-Abgleich (2000–2002). 2019–2024 für Training und Test:
              ACE-1-min-Echtzeitdaten (auf Erde verschoben, 5-min-Mittel) und WDC Kyoto min_ae/AL,
              weil CDAWeb nicht erreichbar war. OMNI-Daten sind zeitlich auf die Magnetopause
              verschoben. SML-Onset-Listen von SuperMAG (2001–2024).
            </li>
            <li>
              Oval-Abgleich: NOAA OVATION (Live-Stichprobe) und IMAGE-FUV-WIC-Grenzen (Version 2,
              alle verfügbaren Tage 2000–2002) des UK Polar Data Centre.
            </li>
            <li>
              Lokale Sichtbarkeit und Fotografie-Fenster: Korrigierte geomagnetische Breite
              (CGM) und MLT als Näherung aus einer statischen Tabelle (NASA OMNIWeb, IGRF-14,
              Bezugsjahr 2025, 110 km; unter 20° N und auf der Südhalbkugel Dipol-Fallback, Pol
              80,85° N, 72,76° W), Sonnenhöhe, Dämmerung, Mondphase, Mondhöhe und
              Mondbeleuchtung aus einer Astronomie-Näherung (nach Schlyter, keine Ephemeride).
              Aktuelle Bewölkung (gesamt und tief/mittel/hoch), gefühlte Temperatur, Wind und
              Regen sowie stündliche Werte (Bewölkung gesamt und nach Schicht, Regen,
              Regenrisiko, gefühlte Temperatur, Wind) für 3 Tage von Open-Meteo (CC BY 4.0). Das
              Wetter wird bei sichtbarem Tab alle 10 Minuten aktualisiert und beim Zurückkehren
              nachgeholt; Abruf- und Beobachtungszeit werden im Browser gehalten und als Alter
              angezeigt. Gespeicherte Orte (höchstens 5) und die zuletzt gültigen
              Koordinaten bleiben nur lokal im Browser (localStorage, <code>substorm-places-v1</code>).
              Die Werte sind ein Anhaltspunkt, keine Vorhersage für den Ort.
            </li>
            <li>
              Ortssuche: GeoNames (CC BY 4.0), Snapshot 25.12.2026. Enthalten sind Städte ab 5.000
              Einwohnern weltweit (cities5000) sowie bewohnte Orte in Norwegen, Schweden,
              Finnland, Island, Grönland, Svalbard, Färöer und Åland. Deutsche Anzeigenamen und
              Alternativnamen stammen aus den GeoNames-Alternativnamen. Die kompakte Datei{" "}
              <code>public/data/places.json</code> (ca. 3,9 MB, 73.832 Orte) wird beim ersten
              Suchen einmal geladen und danach lokal im Browser durchsucht; es gibt keine
              Geokodierungsabfrage pro Eingabe.
            </li>
            <li>
              Operative Prüfung: Ein GitHub-Actions-Workflow protokolliert die Live-Vorhersage
              alle 15 Minuten und vergleicht sie täglich mit AL-Onsets aus OMNI.
            </li>
            <li>
              Gegenprobe G1–G5-Stürme (Seiten /sturm und /sturm/&lt;Datum&gt;):
              ACE-1-min-Echtzeitdaten (MAG, SWEPAM) aus dem NOAA-SWPC-Archiv über NASA Solarsoft, mit
              (1,5·10⁹ m − 10 R_E)/v auf Erde verschoben und zu 5-min-Mitteln gemittelt;
              1-min-AL und Stunden-Dst vom WDC for Geomagnetism, Kyoto (vorläufig); Kp von GFZ
              Potsdam (CC BY 4.0). Die Modelle wurden für diese Stürme nicht verändert.
            </li>
            <li>
              Alle Zeiten in UTC. Die Live-Kurve zeigt L1-Zeit; die Laufzeit zur Erde steht an
              jedem Wert.
            </li>
          </ul>
        </div>

        <div className="card" id="ki-transparenz" style={{ marginTop: 14 }} data-ai-transparency>
          <h3>KI-Transparenz</h3>
          <p className="muted">
            Teile der Prognose nutzen Methoden des maschinellen Lernens: das
            60-Minuten-Modell 3.0.0 (logistische Regression), das eingefrorene Onset-Modell v5
            (LightGBM + XGBoost) und die experimentelle Aktivitätsprognose |AL| (LightGBM).
            WINDMI, das Polarlicht-Oval und die lokalen Näherungen sind Physik- oder
            Erfahrungsmodelle, keine gelernten Modelle.
          </p>
          <p className="muted">
            Die App ist kein Chatbot und erzeugt keine Texte oder Bilder. Es gibt kein Training
            mit Nutzerdaten, kein Profiling und keine automatische Entscheidung über Personen;
            die Modelle werden nach dem Laden der öffentlichen Dateien im Browser ausgewertet.
            Alle Hinweise sind Modellwerte, kein amtlicher Alarm und keine Sichtgarantie.
          </p>
          <p className="muted">
            Entwicklung mit KI-Unterstützung: Teile dieses Projekts wurden mit Hilfe eines
            Code-Agenten erstellt und überarbeitet. Auswahl, Prüfung, Tests und Verantwortung
            für die veröffentlichte Anwendung liegen beim Betreiber. Zur Laufzeit der App wird
            kein KI-Dienst aufgerufen.
          </p>
        </div>
      </section>
      ) : null}

      {/* ---------------- GRENZEN ---------------- */}
      {tab === "grenzen" ? (
      <section id="grenzen" role="tabpanel" aria-labelledby="tab-grenzen">
        <h2>Grenzen und Einordnung</h2>
        <div className="card">
          <ul className="tight">
            <li>
              <strong>Kein sicherer Warndienst.</strong> Beide Modelle sind Forschungs- und
              Demonstrationswerkzeuge. Für operationelle Warnungen gelten die Produkte der NOAA
              (z. B. SWPC, OVATION-Auroravorhersage).
            </li>
            <li>
              <strong>Substürme sind teilweise intern ausgelöst.</strong> Horton et al. (2003)
              ordnen in einer Modellklassifikation etwa 40 % der Substürme einer internen
              Auslösung zu, etwa 40 % einem externen Auslöser und 20 % einer linearen
              Filterantwort ohne eigenen Auslöser. Bei intern ausgelösten Substürmen ist kein
              Auslöser im Sonnenwind erkennbar; ihr genauer Zeitpunkt folgt nicht allein aus
              dem Sonnenwind. Die Arbeit warnt, dass Zeitunsicherheiten eine scharfe Trennung
              von Typ I und Typ II erschweren.
            </li>
            <li>
              <strong>WINDMI trifft nicht jeden Onset.</strong> Adhya et al. (2025) finden eine
              Übereinstimmung mit beobachteten Substürmen bei etwa 32 % der Fälle. Der Modell-AL
              unterschätzt außerdem starke Spitzen.
            </li>
            <li>
              <strong>Onset-Listen sind unsicher.</strong> Verschiedene Verfahren zur
              Substurm-Erkennung stimmen oft zu weniger als 50 % überein (Lao et al. 2024). Auch
              die hier genutzte AL-basierte Erkennung ist eine Näherung an die SML-basierte Liste
              von Newell &amp; Gjerloev (2011).
            </li>
            <li>
              <strong>Statistik: ein Testzeitraum, mittlere Aktivität.</strong> Das
              Wahrscheinlichkeitsmodell (Version 3.0.0) ist auf 2001–2019 mit AL-Onsets trainiert;
              2020–2021 dienten nur zur Wahl der Schwelle, getestet wurde auf 2022–2024. Bei
              Schwelle 0,5 erkennt es 27,1 % der AL-Onsets und 28,2 % der SML-Onsets; niedrigere
              Schwellen liefern mehr Treffer, aber auch mehr Fehlalarme (Tab „Prüfung“). Die
              Einzeljahre schwanken (24,6 % bis 30,0 % erkannt). Extreme Sonnenstürme sind nur
              schwach vertreten (der Mai-2024-Sturm ist Testjahr); für solche Ereignisse ist das
              Modell nicht validiert. Die Jahre 2019–2024 nutzen ACE-Echtzeitdaten und Kyoto-AL
              statt OMNI (CDAWeb war nicht erreichbar); das ist eine Näherung. Die frühere
              Prüfung 2002–2004 mit Training nur auf 2001 ergab 34 % erkannte Onsets bei 0,31
              Fehlalarm-Episoden pro Tag (Validierung des früheren Modells, VALIDATION.md).
            </li>
            <li>
              <strong>Onset-Kachel (v5, eingefroren): keine operationelle Warnung.</strong> Die
              Wahrscheinlichkeiten für 15/30/60 min stammen aus eingefrorenen
              LightGBM-/XGBoost-Modellen (99 Features, 1-Minuten-Raster, 360-min-Kontext), die mit der
              SuperMAG-Onsetliste nach Newell &amp; Gjerloev (2011) trainiert wurden. Kalibrierung
              und Schwellen wurden ausschließlich im Kalibrierfenster 2025-11-01 bis 2026-10-31
              bestimmt; die dort gemessenen Kennzahlen (TSS, HSS, PR-AUC, Brier, ECE,
              Betriebspunkte) sind in-sample und in der Kachel und im Tab „Prüfung“ dokumentiert.
              Das chronologische Testfenster 2026-11-01 bis 2027-10-31 ist gesperrt und nicht
              ausgewertet. Die in der Kachel als vorläufig angezeigte Schwelle ist das
              5-%-Alarmbudget (untere der beiden Modellschwellen); ein operativer Betriebspunkt
              ist nicht festgelegt. Bei weniger als 50 % Rohabdeckung im
              120-Minuten-Fenster oder weniger als
              50 % gültigen IMF-/Plasma-Minuten erscheint keine Zahl; das gilt auch, wenn die
              jüngste aktive SWPC-Beobachtung älter als 15 Minuten ist („Keine Aussage – SWPC-Daten
              veraltet“). Die Verlaufskachel zeigt standardmäßig das Archiv der tatsächlich
              ausgegebenen Prognosen (Branch onset-log, ca. 32 Tage, 15-Minuten-Takt, Lücken
              bleiben Lücken) und nur als Rückblick die aus aktuellen SWPC-Rohdaten berechnete
              24-h-Historie (SWPC liefert etwa 24 h, daher fehlen am Anfang meist die ersten ~2 h
              Vorgeschichte). Archiv und Rückblick sind klar getrennt; die AL-Prüfung nutzt
              verzögertes OMNI und zeigt anfangs keine Kennzahlen; das Monitoring prüft
              Kalibrierbereich, Quellenwechsel, Revisionen und Plausibilität, aber keine
              vollständige Eingabe-Drift. Die
              L1-Verschiebung ist ein flaches Ballistikmodell
              (1,41 Mio. km, 150–2200 km/s, Lag ≤ 180 min) und keine OMNI-Korrektur. Fehlen aktive
              SOLAR-1-, IMAP- oder ACE-Zeilen, bleibt die Kachel ohne Aussage (DSCOVR wird nie
              verwendet, je Minute genau eine Quelle). Intern ausgelöste Substürme kann auch dieses Modell
              nicht vorhersagen. Die Gewichte wurden mit SuperMAG-Labels trainiert; die
              SuperMAG-Nutzungsregeln sind zu beachten (siehe{" "}
              <code>public/models/substorm-onset/README.md</code>).
            </li>
            <li>
              <strong>Aktivitätsprognose (experimentell): kein amtlicher Alarm, Testfenster nicht
              ausgewertet.</strong> Die Kachel zeigt eine experimentelle vierstufige
              Aktivitätsanzeige auf Basis des H=60-Mittels (Grün unter 200, Gelb 200 bis unter
              300, Orange 300 bis unter 500, Rot ab 500 nT; Farbe immer mit Stufe und Wert).
              Optional lassen sich in den Einstellungen lokale experimentelle Hinweise
              einschalten (Standard aus, kein Push, kein neuer Dienst): wählbare Mindeststufe
              (Standard Orange), höchstens einmal je Stufe und Episode, ein direkter Sprung löst
              nur die höchste Stufe aus, zurückgesetzt unter 180 nT, nur bei geöffnetem,
              sichtbarem Tab. Kein amtlicher Alarm und keine Aussage zu Polarlichtsichtbarkeit.
              Die Kachel „Aktivitätsprognose |AL| (30/60 min)“ sagt Mittel und
              oberes Quartil der mittleren |AL| in 5-Minuten-Fenstern voraus (nT, keine
              Wahrscheinlichkeit) und ist nicht mit Hauptmodell, Oval oder Onset-Wahrscheinlichkeit
              zu mischen. Das H=60-Mittel nutzt die monotone obere Hinge-Tail-Abbildung
              p + 0,7826·max(0, p − 200 nT): Top-Dezil-Bias im Kalibrierfenster −8,0 %, in der
              Vorwärtsprüfung −12,9 % und live −10,3 %; der Mittelwertbias steigt auf +16,9 %
              (Kalibrierung), +22,6 % (Validierung), +13,8 % (Vorwärts) und +10,6 % (live). H=30
              bleibt ohne Tail-Abbildung (Top-Dezil-Bias −24,3 % im Kalibrierfenster); das obere
              Quartil liegt im Mittel etwa 28–30 % über der beobachteten Aktivität. Die Live-Domäne
              wurde mit archivierten ACE-1-Minuten-Daten gegen OMNI geprüft (2025-01 bis 2026-10;
              99,99 % Gates bestanden, Merkmalskorrelation Median 0,883, Rohabdeckung 76,4 %). Für das
              H=60-Mittel roh ohne Tail-Abbildung liegt der Live-RMSE +2,6 % über OMNI auf denselben
              Zeiten; eine SOLAR-1-Historie fehlt. Das
              Testfenster 2026-11-01 bis 2027-10-31 bleibt gesperrt und nicht ausgewertet. Bei
              veralteten oder unvollständigen Eingaben erscheint keine Zahl. Kein amtlicher
              Alarm, kein Schnellstatus und kein Ersatz für das 60-Minuten-Modell 3.0.0 oder das
              Polarlicht-Oval. Die Anzeige nutzt vier experimentelle Stufen auf Basis des
              H=60-Mittels (Grün unter 200, Gelb 200 bis unter 300, Orange 300 bis unter 500, Rot
              ab 500 nT; Farbe nie ohne Stufe und Wert). Optionale lokale Hinweise (Standard aus,
              kein Push) erscheinen ab wählbarer Mindeststufe (Standard Orange) höchstens einmal
              je Stufe und Episode, werden unter 180 nT zurückgesetzt und sind ausdrücklich kein
              amtlicher Alarm sowie keine Aussage zu Polarlichtsichtbarkeit.
            </li>
            <li>
              <strong>Das Polarlicht-Oval ist statistisch.</strong> Breite (MLAT) und MLT werden mit
              dem Feldstein-Starkov-Modell (Starkov 1994a; Sigernes et al. 2011) aus dem Betrag des
              WINDMI-Modell-AL geschätzt. Es ist eine Klimatologie für die Nordhalbkugel
              (Südhalbkugel gespiegelt). Geprüft wurde es in einer Live-Stichprobe gegen NOAA
              OVATION und an allen 734 Tagen mit gültigen IMAGE-FUV-WIC-Grenzen (2000–2002,
              VALIDATION.md). Die äquatorwärtige WIC-Grenze liegt im Mittel 5,1° weiter
              äquatorwärts als das Hauptoval; die diffuse Modellgrenze (m = 2) erklärt den größten
              Teil. Südhalbkugel und Zeit nach Oktober 2002 fehlen. Das Oval zeigt nicht, ob das
              Polarlicht an einem Ort sichtbar ist (Wolken, Tageslicht, Helligkeit). WINDMI
              unterschätzt starke AL-Spitzen; deshalb ist die Ausdehnung bei starken Stürmen unsicher.
            </li>
            <li>
              <strong>Magnetometer-Anzeige und Boden-Erkennung getrennt vom Modell.</strong> FMI-,
              USGS-, INTERMAGNET- und NRCan-Daten sind vorläufig. ΔX der drei Netze ist ein lokales
              Maß für magnetische Unruhe. Die Substurmerkennung vom Boden nutzt einen Ring aus fünf
              INTERMAGNET-Stationen und vier NRCan-Stationen (SNK, FCC, FCC02, YKC02) bei 63–69°
              geomagnetischer Breite (Alaska bis Skandinavien); FCC02 ist die Reserve am Standort
              Fort Churchill. Die Lücke in Asien, die fehlende Südhalbkugel und verspätete oder
              fehlende Stationen senken die Trefferquote. Im Testjahr 2016 wurden 44,4 % der
              AL-Onsets innerhalb von ±15 min erkannt (Korrelation IL–AL 0,74; damals mit sieben
              Stationen, FCC und YKC über BGS); ein Onset wird erst nach etwa 30 min
              Bestätigungszeit gemeldet und ist keine Vorhersage. IL ist ein Näherungsindex aus
              wenigen Stationen, nicht das globale AL. Weder Anzeige noch Boden-Erkennung sind Teil
              des Wahrscheinlichkeitsmodells (siehe VALIDATION.md). Die INTERMAGNET-Kurven können
              einige Minuten bis etwa eine Stunde zurückliegen, einzelne Stationen auch länger;
              SNK, FCC, FCC02 und YKC02 liefern in der Regel innerhalb von 1–2 Minuten.
            </li>
            <li>
              <strong>Gegenprobe G1–G5 nur mit Echtzeitdaten und außerhalb des Trainings.</strong>{" "}
              Die 179 Stürme 2023–2026 (G1 bis G5, Kp ≥ 5−) nutzen ACE-Echtzeitdaten am L1-Punkt
              statt OMNI; die Verschiebung auf Erde mit (1,5·10⁹ m − 10 R_E)/v ist genähert, AL
              und Dst von WDC Kyoto sind vorläufig. 4 G1-Stürme mit großen ACE-Lücken sind nicht
              enthalten. WINDMI arbeitet bei G2 und G3 am besten (Median-ARV 0,83 und 0,82), bei
              G1 schwächer (0,98, nur 52 % mit ARV ≤ 1) und bei G4/G5 unzuverlässig (ARV je Sturm
              0,56 bis 5,28; Mai 2024 −6089 statt −3338 nT). Das Wahrscheinlichkeitsmodell hat bei
              G1 bis G4 einen Median-AUC von 0,72 bis 0,77, warnt aber je nach Stufe im Median 3,3
              bis 14,7 h lang (G5 52,7 h); der längste Einzelsturm dauerte 55,9 h. Die Stürme
              2023–2024 liegen im Testzeitraum 2022–2024, die von 2025–2026
              danach; die Kennzahlen sind eine Gegenprobe, keine unabhängige Validierung.
            </li>
            <li>
              <strong>Lokale Sichtbarkeit ist eine Näherung.</strong> Die geomagnetische Breite
              und MLT werden aus einer statischen CGM-Tabelle (Bezugsjahr 2025, 110 km)
              interpoliert; unter 20° N und auf der Südhalbkugel gilt eine Dipol-Näherung. Das
              ist eine Näherung, keine vollständige Feldberechnung. Die Bewölkung ist ein
              Momentwert von Open-Meteo für den eingegebenen Punkt, ergänzt um Schichtwerte und
              einen 6-Stunden-Verlauf aus Stundenwerten. Wetter älter als 60 Minuten oder eine
              fehlgeschlagene Aktualisierung wird gekennzeichnet und zählt im Schnellstatus nicht
              als freie Sicht; dünne hohe Wolken können den Himmel schleiern. Dunkelheit,
              Wolken und die Lage im Oval sagen nichts über die tatsächliche Stärke eines
              Substurms oder über lokale Polarlichthelligkeit aus. Die Ortssuche nutzt einen
              GeoNames-Snapshot (Stand 25.12.2026); Namen und Koordinaten sind ohne Gewähr und
              werden nicht live abgefragt.
            </li>
            <li>
              <strong>Richtung, Kompass, Oval-Schwelle, Belichtungsrechner und Fotografie-Fenster sind Näherungen.</strong> Die
              Himmelsrichtung nutzt den CGM-Pol und eine gerade Peilung, keine Ausbreitung entlang
              der Feldlinien; die Höhenangaben über dem Horizont sind aus der Ovalentfernung in
              120 km Höhe (Unterkante) und rund 250 km Höhe (mögliche rote Beamer) abgeleitet und
              keine Sichtvorhersage. Die
              Horizont-Schwellen in |Modell-AL| nutzen dasselbe statistische Ovalmodell bei der
              jetzigen MLT, sind auf 5 nT gerundet und auf 18–650 nT begrenzt. Die
              Oval-Schwelle ist eine Rückwärtssuche im statistischen Ovalmodell bei der jetzigen
              MLT und auf 18–650 nT begrenzt; sie verschiebt sich mit der MLT und sagt keine
              tatsächliche Sichtbarkeit voraus. Der Belichtungsrechner nutzt die NPF- und
              500-Regel mit geschätzter Pixelgröße und gerundeten Crop-Faktoren; Sensor, Objektiv
              und Polarlichthelligkeit weichen davon ab, die ISO-Werte sind nur Startpunkte. Der Kompasswert
              hängt vom Gerät ab und kann durch Magnetstörungen oder fehlende Kalibrierung
              abweichen; ohne Freigabe oder Sensor bleibt nur die Zahlenpeilung. Die
              Fotografie-Fenster beruhen auf stündlichen Open-Meteo-Werten und einer
              Astronomie-Näherung für Sonne und Mond; sie sind keine Minute-für-Minute-Vorhersage
              und keine Garantie für freie Sicht. Fehlende Stundenwerte werden nicht gefüllt und
              unterbrechen ein Fenster. Der Beobachtungsalarm und die Bz-Vorwarnung laufen nur im
              geöffneten, sichtbaren Tab, speichern keinen ausgelösten Zustand und senden keine
              Push-Mitteilung; ihre Schalter, die Wahrscheinlichkeitsschwelle sowie die
              optionalen Aktivitätshinweise (an/aus, Mindeststufe) stehen im Untertab
              „Einstellungen“ und werden lokal im Browser gespeichert (localStorage, Schlüssel{" "}
              <code>substorm-alert-v1</code>). Nach dem Neuladen kann
              ein weiterhin aktiver Alarm erneut auslösen; Ton gibt der Browser erst nach der
              ersten Berührung frei. Der optionale Systemhinweis erscheint nur nach
              Browser-Freigabe und solange die Seite offen ist; sein Schalter wird nur
              wiederhergestellt, wenn die Freigabe weiter besteht. Er nutzt einen kleinen
              Service Worker nur zur Anzeige und für Klicks (kein Caching, kein Push).
              Verpasste Phasen werden nicht nachgemeldet. Wo Web Audio, Vibration, Systemhinweise
              oder der Kompass fehlen, zeigt die App das an.
            </li>
            <li>
              <strong>Datenlücken.</strong> SWPC-Daten können fehlen, veraltete Werte enthalten
              oder die aktive Quelle wechseln. Das Hauptmodell nutzt je 5-Minuten-Bin genau eine
              Quelle (SOLAR-1, IMAP-Backup gekennzeichnet, ACE als letzter Rückfall); bei
              fehlender Quelle, Datenalter über 15 Minuten oder weniger als 49 durchgehenden
              5-Minuten-Werten gibt es keine Wahrscheinlichkeit. Kurze Lücken bis 30 Minuten
              werden vorwärts aufgefüllt, längere unterbrechen die Reihe.
              Auch FMI-, USGS- und INTERMAGNET-Magnetometer können
              fehlen, NaN-Werte liefern oder eine Station nur unvollständig melden; die App zeigt
              dann nur die verfügbaren Werte. Die operative Prüfung im Tab „Prüfung“ ist ein
              Protokoll der Live-Vorhersagen; GitHub-Zeitpläne können sich verzögern, und die
              Erdezeit ist aus der geschätzten Laufzeit abgeleitet.
            </li>
            <li>
              <strong>GEM-Reproduktion.</strong> Nominelle Parameter liefern ARV ≈{" "}
              {gem ? fmtNum(gem.metrics.full.arv, 2) : "–"} (veröffentlicht: 0,78 mit
              Nominellwerten, 0,58 optimiert). Die Abweichung ist erwartbar, weil Spencer et al.
              (2007) für diesen Sturm Parameter optimierten und hier 5-Minuten-Mittel verwendet
              werden. Es wurde nichts an das Ergebnis angepasst.
            </li>
          </ul>
        </div>
      </section>
      ) : null}

      {/* ---------------- QUELLEN ---------------- */}
      {tab === "quellen" ? (
      <section id="quellen" role="tabpanel" aria-labelledby="tab-quellen">
        <h2>Quellen</h2>
        <div className="card">
          <ol className="refs">
            <li>
              Horton, W., &amp; Doxas, I. (1996). A low-dimensional energy-conserving state space
              model for substorm dynamics. <em>JGR</em> 101(A12), 27223–27237.{" "}
              <a href="https://doi.org/10.1029/96JA01638" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Spencer, E., Horton, W., Mays, M. L., Doxas, I., &amp; Kozyra, J. (2007). Analysis of
              the 3–7 October 2000 and 15–24 April 2002 geomagnetic storms with an optimized
              nonlinear dynamical model. <em>JGR</em> 112, A05S21.{" "}
              <a href="https://doi.org/10.1029/2006JA012019" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Mays, M. L., Horton, W., Spencer, E., &amp; Kozyra, J. (2009). Real-time predictions
              of geomagnetic storms and substorms: Use of the Solar Wind Magnetosphere-Ionosphere
              System model. <em>Space Weather</em> 7, S07001.{" "}
              <a href="https://doi.org/10.1029/2008SW000459" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Spencer, E., et al. (2009). Evaluation of solar wind-magnetosphere coupling functions
              during geomagnetic storms with the WINDMI model. <em>JGR</em> 114, A02206.{" "}
              <a href="https://doi.org/10.1029/2008JA013530" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Horton, W., et al. (2005). Analysis of the October 3–7 2000 GEM storm with the WINDMI
              model. <em>GRL</em> 32, L22103.{" "}
              <a href="https://doi.org/10.1029/2005GL023515" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Spencer, E., et al. (2018). The dynamics of geomagnetic substorms with the WINDMI
              model. <em>Earth, Planets and Space</em> 70, 118.{" "}
              <a href="https://doi.org/10.1186/s40623-018-0882-9" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Newell, P. T., et al. (2007, 2008). Coupling function dΦ_MP/dt.{" "}
              <a href="https://doi.org/10.1029/2007JA012365" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Newell, P. T., &amp; Gjerloev, J. W. (2011). Evaluation of SuperMAG auroral electrojet
              indices as indicators of substorms and auroral power. <em>JGR</em> 116, A12211.{" "}
              <a href="https://doi.org/10.1029/2011JA016779" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Horton, W., et al. (2003). Substorm classification with the WINDMI model.{" "}
              <em>Nonlinear Processes in Geophysics</em> 10, 363–371.{" "}
              <a href="https://doi.org/10.5194/npg-10-363-2003" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Adhya, S., et al. (2025). Substorm identification with the WINDMI
              magnetosphere-ionosphere nonlinear physics model. <em>Space Weather</em>.{" "}
              <a href="https://doi.org/10.1029/2024SW003960" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Lao, et al. (2024). On the association of substorm identification methods.{" "}
              <em>JGR Space Physics</em>.{" "}
              <a href="https://doi.org/10.1029/2024JA032762" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Starkov, G. V. (1994a). Mathematical model of the auroral boundaries.{" "}
              <em>Geomagnetism and Aeronomy</em> 34(3), 331–336. Starkov, G. V. (1994b). Statistical
              dependences between the magnetic activity indices.{" "}
              <em>Geomagnetism and Aeronomy</em> 34(1), 101–103.
            </li>
            <li>
              Sigernes, F., Dyrland, M., Brekke, P., Chernouss, S., Lorentzen, D. A., Oksavik, K.,
              &amp; Deehr, C. S. (2011). Two methods to forecast auroral displays.{" "}
              <em>Journal of Space Weather and Space Climate</em> 1, A03.{" "}
              <a href="https://doi.org/10.1051/swsc/2011003" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Longden, N., Chisham, G., Freeman, M. P., Abel, G. A., &amp; Sotirelis, T. (2010).
              Estimating the location of the open-closed magnetic field line boundary from auroral
              images. <em>Annales Geophysicae</em> 28, 1659–1678.{" "}
              <a href="https://doi.org/10.5194/angeo-28-1659-2010" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Chisham, G. (2022). Ionospheric boundaries derived from IMAGE satellite mission data
              (May 2000 - October 2002) - VERSION 2.0 [Data set]. NERC EDS UK Polar Data Centre.{" "}
              <a href="https://doi.org/10.5285/fa592594-93e0-4ee1-8268-b031ce21c3ca" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Shepherd, S. G. (2014). Altitude-adjusted corrected geomagnetic coordinates:
              Definition and functional approximations. <em>JGR Space Physics</em> 119,
              7501–7521.{" "}
              <a href="https://doi.org/10.1002/2014JA020264" target="_blank" rel="noreferrer">doi</a>
              ; Hapgood, M. A. (1992). Space physics coordinate transformations: A user guide.{" "}
              <em>Planetary and Space Science</em> 40, 711–717.{" "}
              <a href="https://doi.org/10.1016/0032-0633(92)90012-D" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              Gjerloev, J. W. (2012). The SuperMAG data processing technique. <em>JGR</em> 117,
              A09213.{" "}
              <a href="https://doi.org/10.1029/2012JA017683" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              SuperMAG (Newell &amp; Gjerloev, 2011): Onsetliste (Listentyp <code>newell</code>),
              Labels der eingefrorenen Onset-Modelle.{" "}
              <a href="https://supermag.jhuapl.edu/" target="_blank" rel="noreferrer">
                supermag.jhuapl.edu
              </a>
              .
            </li>
            <li>
              INTERMAGNET: International Real-time Magnetic Observatory Network.{" "}
              <a href="https://intermagnet.org" target="_blank" rel="noreferrer">intermagnet.org</a>
              ; Daten über den BGS-Dienst GIN/HAPI:{" "}
              <a href="https://imag-data.bgs.ac.uk/GIN_V1/hapi" target="_blank" rel="noreferrer">imag-data.bgs.ac.uk</a>
              . Natural Resources Canada (NRCan): Geomagnetism Canada, Stationen Sanikiluaq (SNK),
              Fort Churchill (FCC und FCC02, Reserve) und Yellowknife (YKC02) über den{" "}
              <a href="https://www.earthquakescanada.nrcan.gc.ca/fdsnws/" target="_blank" rel="noreferrer">
                FDSN-Dienst
              </a>{" "}
              (Quellenangabe erforderlich, nicht für kommerzielle Nutzung). Open-Meteo:{" "}
              <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">open-meteo.com</a>
              (CC BY 4.0).
            </li>
            <li>
              Newell, P. T., Sotirelis, T., &amp; Wing, S. (2009). Diffuse, monoenergetic, and
              broadband aurora: The global precipitation budget. <em>JGR</em> 114, A09207.{" "}
              <a href="https://doi.org/10.1029/2009JA014326" target="_blank" rel="noreferrer">doi</a>
              ; Machol, J. L., et al. (2012). Evaluation of OVATION Prime as a forecast model for
              visible aurorae. <em>Space Weather</em> 10.{" "}
              <a href="https://doi.org/10.1029/2011SW000746" target="_blank" rel="noreferrer">doi</a>
            </li>
            <li>
              NASA CDAWeb HAPI:{" "}
              <a href="https://cdaweb.gsfc.nasa.gov/hapi/info?id=OMNI_HRO_1MIN" target="_blank" rel="noreferrer">
                OMNI_HRO_1MIN
              </a>{" "}
              und{" "}
              <a href="https://cdaweb.gsfc.nasa.gov/hapi/info?id=OMNI_HRO_5MIN" target="_blank" rel="noreferrer">
                OMNI_HRO_5MIN
              </a>
              . NOAA SWPC:{" "}
              <a href="https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json" target="_blank" rel="noreferrer">
                RTSW Magnetfeld
              </a>{" "}
              und{" "}
              <a href="https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json" target="_blank" rel="noreferrer">
                RTSW Plasma
              </a>{" "}
              und{" "}
              <a href="https://services.swpc.noaa.gov/json/ovation_aurora_latest.json" target="_blank" rel="noreferrer">
                OVATION-Auroraraster
              </a>{" "}
              und{" "}
              <a href="https://data.bas.ac.uk/full-record.php?id=GB/NERC/BAS/PDC/01631" target="_blank" rel="noreferrer">
                IMAGE-FUV-Grenzen (Version 2)
              </a>
              .
            </li>
            <li>
              FMI Open Data:{" "}
              <a href="https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=GetCapabilities" target="_blank" rel="noreferrer">
                Magnetometer-WFS
              </a>{" "}
              (CC BY 4.0). USGS Geomagnetism:{" "}
              <a href="https://geomag.usgs.gov/ws/docs" target="_blank" rel="noreferrer">
                Web Service
              </a>{" "}
              (Public Domain). Gegenprobe:{" "}
              <a href="https://sohoftp.nascom.nasa.gov/sdb/goes/ace/daily/" target="_blank" rel="noreferrer">
                ACE-Echtzeitarchiv (NASA Solarsoft/NOAA SWPC)
              </a>,{" "}
              <a href="https://wdc.kugi.kyoto-u.ac.jp/hapi" target="_blank" rel="noreferrer">
                WDC Kyoto HAPI (AL, Dst)
              </a>{" "}
              und{" "}
              <a href="https://kp.gfz.de/" target="_blank" rel="noreferrer">
                GFZ Potsdam Kp (CC BY 4.0)
              </a>. INTERMAGNET über BGS GIN/HAPI:{" "}
              <a href="https://imag-data.bgs.ac.uk/GIN_V1/hapi" target="_blank" rel="noreferrer">
                GIN/HAPI
              </a>{" "}
              (Daten der Observatorien, Quellenangabe erforderlich). Natural Resources Canada
              (NRCan), FDSN-Dienst:{" "}
              <a href="https://www.earthquakescanada.nrcan.gc.ca/fdsnws/" target="_blank" rel="noreferrer">
                earthquakescanada.nrcan.gc.ca
              </a>{" "}
              (Stationen SNK, FCC, FCC02 und YKC02, Quellenangabe erforderlich). Open-Meteo:{" "}
              <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
                open-meteo.com
              </a>{" "}
              (CC BY 4.0).
            </li>
            <li>
              Ortssuche:{" "}
              <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
                GeoNames
              </a>{" "}
              (CC BY 4.0, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
                Lizenz
              </a>
              ), Snapshot 25.12.2026; deutsche Namen und Alternativnamen aus dem GeoNames-Dump.
            </li>
          </ol>
        </div>
      </section>
      ) : null}

      {/* ---------------- DATENSCHUTZ ---------------- */}
      {tab === "datenschutz" ? (
      <section id="datenschutz" role="tabpanel" aria-labelledby="tab-datenschutz">
        <h2>Datenschutz</h2>
        <PrivacyNotice />
      </section>
      ) : null}

      <footer>
        <p>
          Substurm-Vorhersage-Demo · Hauptmodell 60-Minuten-Modell 3.0.0 (WINDMI,
          logistische Regression) · zweites Modell v5-Onset (LightGBM/XGBoost) und ausführliche
          Aktivitätsprognose |AL| (30/60 min) in den Details · kompakte Aktivitätsampel in der
          Übersicht · Zeiten in UTC, optional zusätzlich Ortszeit in Kopfzeile und
          Stand-Anzeigen · Datenquellen NASA
          OMNI, NOAA SWPC, FMI, USGS, INTERMAGNET, NRCan,
          Open-Meteo, GeoNames (Ortssuche), UK Polar Data Centre (IMAGE) und SuperMAG (Labels der
          Onset-Modelle). Kein operationeller Warndienst.{" "}
          {live
            ? `Letzter Sonnenwind-Abruf: ${fmtTime(live.fetchedAt)}${localSuffix(live.fetchedAt)}.`
            : ""}
        </p>
        <AppVersion />
      </footer>

      <OutdoorControls
        alertOn={observerAlert.state.armed}
        preWarningOn={observerAlert.preWarningState.armed}
        notifyEnabled={observerAlert.notifyEnabled}
      />
    </main>
  );
}
