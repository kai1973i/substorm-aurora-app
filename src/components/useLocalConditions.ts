"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AuroralOval } from "@/lib/auroral-oval";
import {
  computeLocalSky,
  isValidCoordinates,
  moonInfo,
  type LocalSkyResult,
  type MoonInfo,
} from "@/lib/local-sky";
import { computeNightWindows, type NightWindowsResult } from "@/lib/night-windows";
import {
  WEATHER_REFRESH_MS,
  isWeatherStale,
  parseOpenMeteoWeather,
  weatherAgeMinutes as weatherAgeFromTimestamps,
  type LocalHourlyWeatherPoint,
  type ParsedLocalWeather,
} from "@/lib/local-weather";
import { classifyOvalPosition, type OvalPosition } from "@/lib/oval-position";
import { computeOvalView, type OvalViewGuide } from "@/lib/oval-view";
import { computeOvalReach, type OvalReachResult } from "@/lib/oval-threshold";
import {
  PLACES_STORAGE_KEY,
  addPlace as addPlacePure,
  createPlacesState,
  parsePlacesState,
  removePlace as removePlacePure,
  selectPlace as selectPlacePure,
  serializePlacesState,
  type PlacesState,
  type SavedPlace,
} from "@/lib/places";

export type OvalWithTime = AuroralOval & { earthTime: string };

export interface LocalConditionsState {
  latText: string;
  lonText: string;
  setLatText: (value: string) => void;
  setLonText: (value: string) => void;
  lat: number;
  lon: number;
  valid: boolean;
  geoError: string | null;
  geoLoading: boolean;
  locate: () => void;
  cloud: number | null;
  /** Current cloud layers in percent (Open-Meteo), null when unavailable. */
  cloudLowPct: number | null;
  cloudMidPct: number | null;
  cloudHighPct: number | null;
  cloudError: string | null;
  cloudLoading: boolean;
  /** Age of the current weather observation in whole minutes, null if unknown. */
  weatherAgeMinutes: number | null;
  /** True if weather is older than the stale limit (60 minutes). */
  weatherStale: boolean;
  /** Current Open-Meteo values (null when unavailable). */
  apparentTempC: number | null;
  windKmh: number | null;
  precipMm: number | null;
  /** Hourly Open-Meteo values for the clear/dark photography windows and cloud trend. */
  weatherHourly: LocalHourlyWeatherPoint[];
  nowMs: number;
  moon: MoonInfo | null;
  result: LocalSkyResult | null;
  /** Coarse viewing direction, heights and horizon thresholds for the oval card. */
  ovalView: OvalViewGuide | null;
  /** Plain-language position of the location relative to the northern oval. */
  ovalPosition: OvalPosition | null;
  /** Model-AL thresholds at which diffuse light and main oval reach the place (approximation). */
  ovalReach: OvalReachResult | null;
  /** Clear, astronomically dark photography windows for the next 48 h. */
  nightWindows: NightWindowsResult | null;
  oval: OvalWithTime | null;
  /** Saved places (max 5) and quick switching; stored only in localStorage. */
  places: SavedPlace[];
  activePlaceId: string | null;
  selectPlace: (id: string) => void;
  /** Saves the current valid coordinates under `name`. Returns an error text or null. */
  savePlace: (name: string) => string | null;
  removePlace: (id: string) => void;
}

interface WeatherState {
  locationKey: string | null;
  data: ParsedLocalWeather | null;
  loading: boolean;
  error: string | null;
  fetchedAtMs: number | null;
}

const EMPTY_WEATHER: WeatherState = {
  locationKey: null,
  data: null,
  loading: false,
  error: null,
  fetchedAtMs: null,
};

const INITIAL_WEATHER: WeatherState = { ...EMPTY_WEATHER, loading: true };
const NO_HOURLY: LocalHourlyWeatherPoint[] = [];

function parseCoordinate(text: string): number {
  return Number(text.replace(",", "."));
}

function formatCoordInput(value: number): string {
  return String(+value.toFixed(4));
}

function makePlaceId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to a timestamp id.
  }
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Shared local conditions for the Live tab: location inputs, saved places (local),
 * browser geolocation, current weather (with cloud layers and refresh/staleness) and
 * hourly cloud/precipitation/feels-like/wind from Open-Meteo, local sky geometry,
 * moon and the oval viewing guide. Used by the quick status, "Lokale Sichtbarkeit",
 * the photography windows and the viewing-direction guide.
 */
export function useLocalConditions(oval: OvalWithTime | null): LocalConditionsState {
  // Same default as before: Helsinki area. Replaced by locally saved coordinates on mount.
  const [latText, setLatTextState] = useState("60.17");
  const [lonText, setLonTextState] = useState("24.94");
  const [placesState, setPlacesState] = useState<PlacesState>(createPlacesState);
  const [placesHydrated, setPlacesHydrated] = useState(false);

  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [weather, setWeather] = useState<WeatherState>(INITIAL_WEATHER);
  const [weatherRefreshTick, setWeatherRefreshTick] = useState(0);
  const lastWeatherRequestAtRef = useRef(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const placesRef = useRef(placesState);
  placesRef.current = placesState;

  const lat = parseCoordinate(latText);
  const lon = parseCoordinate(lonText);
  const valid = isValidCoordinates(lat, lon);

  // Load saved places and the last selected coordinates once on the client.
  useEffect(() => {
    let parsed = createPlacesState();
    try {
      parsed = parsePlacesState(window.localStorage.getItem(PLACES_STORAGE_KEY));
    } catch {
      // localStorage can be blocked; defaults stay active.
    }
    setPlacesState(parsed);
    setLatTextState(formatCoordInput(parsed.lat));
    setLonTextState(formatCoordInput(parsed.lon));
    setPlacesHydrated(true);
  }, []);

  // Persist the saved places and the current valid coordinates locally.
  useEffect(() => {
    if (!placesHydrated || !valid) return;
    try {
      window.localStorage.setItem(
        PLACES_STORAGE_KEY,
        serializePlacesState({
          places: placesState.places,
          activeId: placesState.activeId,
          lat,
          lon,
        }),
      );
    } catch {
      // Ignore storage errors; places still work for this page view.
    }
  }, [placesHydrated, valid, placesState.places, placesState.activeId, lat, lon]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const setLatText = useCallback((value: string) => {
    setLatTextState(value);
    setPlacesState((prev) => (prev.activeId === null ? prev : { ...prev, activeId: null }));
  }, []);
  const setLonText = useCallback((value: string) => {
    setLonTextState(value);
    setPlacesState((prev) => (prev.activeId === null ? prev : { ...prev, activeId: null }));
  }, []);

  const selectPlace = useCallback((id: string) => {
    const current = placesRef.current;
    const place = current.places.find((p) => p.id === id);
    if (!place) return;
    setPlacesState(selectPlacePure(current, id));
    setLatTextState(formatCoordInput(place.lat));
    setLonTextState(formatCoordInput(place.lon));
  }, []);

  const removePlace = useCallback((id: string) => {
    setPlacesState((prev) => removePlacePure(prev, id));
  }, []);

  const savePlace = useCallback(
    (name: string): string | null => {
      if (!valid) return "Bitte gültige Koordinaten eingeben.";
      const current = placesRef.current;
      const result = addPlacePure(current, { id: makePlaceId(), name, lat, lon });
      if (result.error) return result.error;
      setPlacesState(result.state);
      setLatTextState(formatCoordInput(result.state.lat));
      setLonTextState(formatCoordInput(result.state.lon));
      return null;
    },
    [valid, lat, lon],
  );

  useEffect(() => {
    if (!valid) {
      setWeather(EMPTY_WEATHER);
      return;
    }
    const locationKey = `${lat},${lon}`;
    const controller = new AbortController();
    lastWeatherRequestAtRef.current = Date.now();
    setWeather((prev) =>
      prev.locationKey === locationKey
        ? { ...prev, loading: true, error: null }
        : { ...EMPTY_WEATHER, locationKey, loading: true },
    );
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      "&current=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,apparent_temperature,wind_speed_10m,precipitation" +
      "&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,precipitation_probability,apparent_temperature,wind_speed_10m" +
      "&forecast_days=3&timezone=UTC";
    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<unknown>;
      })
      .then((json) => {
        const parsed = parseOpenMeteoWeather(json);
        if (!parsed) throw new Error("Keine Bewölkung in der Antwort");
        setWeather({
          locationKey,
          data: parsed,
          loading: false,
          error: null,
          fetchedAtMs: Date.now(),
        });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        const message = e instanceof Error ? e.message : "Unbekannter Fehler";
        setWeather((prev) => {
          if (prev.locationKey === locationKey && prev.data !== null) {
            return { ...prev, loading: false, error: message };
          }
          return { ...EMPTY_WEATHER, locationKey, loading: false, error: message };
        });
      });
    return () => controller.abort();
  }, [lat, lon, valid, weatherRefreshTick]);

  // Refresh weather every 10 minutes while the tab is visible and catch up on return.
  useEffect(() => {
    if (!valid) return;
    const maybeRefresh = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastWeatherRequestAtRef.current >= WEATHER_REFRESH_MS) {
        setWeatherRefreshTick((value) => value + 1);
      }
    };
    const timer = window.setInterval(maybeRefresh, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") maybeRefresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [valid]);

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setGeoError("Standortbestimmung wird von diesem Browser nicht unterstützt.");
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatTextState(pos.coords.latitude.toFixed(3));
        setLonTextState(pos.coords.longitude.toFixed(3));
        setPlacesState((prev) => (prev.activeId === null ? prev : { ...prev, activeId: null }));
        setGeoLoading(false);
      },
      (err) => {
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Standort nicht freigegeben. Bitte Breite und Länge unten eingeben."
            : "Standort konnte nicht bestimmt werden. Bitte Breite und Länge unten eingeben.",
        );
        setGeoLoading(false);
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const result = useMemo(
    () => (valid ? computeLocalSky(lat, lon, nowMs, oval) : null),
    [valid, lat, lon, nowMs, oval],
  );

  const moon = useMemo(
    () => (valid ? moonInfo(lat, lon, nowMs) : null),
    [valid, lat, lon, nowMs],
  );

  const ovalView = useMemo(
    () =>
      result
        ? computeOvalView({
            lat,
            lon,
            gmLat: result.gmLat,
            mlt: result.mlt,
            mainBoundary: result.mainBoundary,
            polewardBoundary: result.polewardBoundary,
          })
        : null,
    [result, lat, lon],
  );

  const ovalPosition = useMemo(
    () =>
      result
        ? classifyOvalPosition({
            lat,
            gmLat: result.gmLat,
            mainBoundary: result.mainBoundary,
            polewardBoundary: result.polewardBoundary,
            diffuseBoundary: result.diffuseBoundary,
          })
        : null,
    [result, lat],
  );

  const ovalReach = useMemo(
    () =>
      result
        ? computeOvalReach({ lat, gmLat: result.gmLat, mlt: result.mlt })
        : null,
    [result, lat],
  );

  const weatherHourly = weather.data?.hourly ?? NO_HOURLY;
  const nightWindows = useMemo(
    () => (valid ? computeNightWindows({ lat, lon, nowMs, hourly: weatherHourly }) : null),
    [valid, lat, lon, nowMs, weatherHourly],
  );

  const weatherAge = weatherAgeFromTimestamps(
    nowMs,
    weather.fetchedAtMs,
    weather.data?.observedAtMs ?? null,
  );

  return {
    latText,
    lonText,
    setLatText,
    setLonText,
    lat,
    lon,
    valid,
    geoError,
    geoLoading,
    locate,
    cloud: weather.data?.cloud ?? null,
    cloudLowPct: weather.data?.cloudLowPct ?? null,
    cloudMidPct: weather.data?.cloudMidPct ?? null,
    cloudHighPct: weather.data?.cloudHighPct ?? null,
    cloudError: weather.error,
    cloudLoading: weather.loading,
    weatherAgeMinutes: weatherAge,
    weatherStale: isWeatherStale(weatherAge),
    apparentTempC: weather.data?.apparentTempC ?? null,
    windKmh: weather.data?.windKmh ?? null,
    precipMm: weather.data?.precipMm ?? null,
    weatherHourly,
    nowMs,
    moon,
    result,
    ovalView,
    ovalPosition,
    ovalReach,
    nightWindows,
    oval,
    places: placesState.places,
    activePlaceId: placesState.activeId,
    selectPlace,
    savePlace,
    removePlace,
  };
}
