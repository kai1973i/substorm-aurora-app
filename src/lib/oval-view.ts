/**
 * Coarse viewing direction and height of the auroral oval for a location.
 * Pure geometry only: clearly an approximation for photo framing, not a visibility forecast.
 */
import { geomagneticPoleBearingDeg } from "./local-sky.ts";
import { CGM_POLE_LAT_DEG, CGM_POLE_LON_DEG } from "./cgm.ts";
import {
  STARKOV_AL_MAX,
  STARKOV_AL_MIN,
  starkovBoundaryLatitude,
} from "./auroral-oval.ts";

const DEG = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;
/** Typical green aurora emission altitude used for the lower edge. */
export const OVAL_TARGET_HEIGHT_KM = 120;
/** Coarse upper reach of possible red auroral rays ("rote Beamer"). */
export const OVAL_RED_BEAM_HEIGHT_KM = 250;

const COMPASS_16 = [
  "N",
  "NNO",
  "NO",
  "ONO",
  "O",
  "OSO",
  "SO",
  "SSO",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
] as const;

const DIRECTIONS_8 = [
  "Norden",
  "Nordosten",
  "Osten",
  "Südosten",
  "Süden",
  "Südwesten",
  "Westen",
  "Nordwesten",
] as const;

function norm360(value: number): number {
  return ((value % 360) + 360) % 360;
}

function decimalDeg(value: number): string {
  return Math.abs(value).toFixed(1).replace(".", ",");
}

export function compassPoint(bearingDeg: number): string {
  const idx = Math.round(norm360(bearingDeg) / 22.5) % 16;
  return COMPASS_16[idx];
}

export function directionWord(bearingDeg: number): string {
  const idx = Math.round(norm360(bearingDeg) / 45) % 8;
  return DIRECTIONS_8[idx];
}

/**
 * Elevation angle in degrees of an oval point at `deltaLatDeg` angular distance
 * (along the great circle towards the target) and `targetHeightKm` over the Earth's
 * surface. Negative values mean below the horizon.
 */
export function ovalElevationDeg(
  deltaLatDeg: number,
  targetHeightKm = OVAL_TARGET_HEIGHT_KM,
): number | null {
  if (!Number.isFinite(deltaLatDeg) || !Number.isFinite(targetHeightKm) || targetHeightKm <= 0) {
    return null;
  }
  const delta = Math.min(179, Math.abs(deltaLatDeg)) * DEG;
  const r = EARTH_RADIUS_KM;
  const top = r + targetHeightKm;
  const up = top * Math.cos(delta) - r;
  const horizontal = top * Math.sin(delta);
  return Math.atan2(up, horizontal) / DEG;
}

export function formatOvalElevation(elevationDeg: number | null): string {
  if (elevationDeg === null || !Number.isFinite(elevationDeg)) return "–";
  const value = Math.abs(elevationDeg);
  if (value < 0.05) return "0,0° am Horizont";
  const text = value.toFixed(1).replace(".", ",");
  return `${text}° ${elevationDeg > 0 ? "über" : "unter"} dem Horizont`;
}

export type OvalRelation = "equatorward" | "inside" | "poleward" | "unavailable";

/** "above" = already over the horizon; "beyond" = not within model range; number = threshold in nT. */
export type OvalHorizonAl = number | "above" | "beyond";

export interface OvalHorizonAlThresholds {
  lowerEdge: OvalHorizonAl;
  redBeam: OvalHorizonAl;
}

export interface OvalViewInput {
  lat: number;
  lon: number;
  gmLat: number;
  /** Magnetic local time at the location in hours; required for |AL| horizon thresholds. */
  mlt?: number | null;
  mainBoundary: number | null;
  polewardBoundary?: number | null;
}

export interface OvalViewGuide {
  relation: OvalRelation;
  /** Compass bearing to look at, degrees clockwise from true north; null if unavailable. */
  targetBearingDeg: number | null;
  compassPoint: string | null;
  directionWord: string | null;
  /** Elevation of the target in degrees; null when overhead (inside) or unavailable. */
  elevationDeg: number | null;
  /** True if the target is above the horizon; null when unknown/overhead. */
  visible: boolean | null;
  /** Elevation of possible red beams at 250 km along the same coarse sight line. */
  redBeamElevationDeg: number | null;
  /** Coarse model-|AL| values at which the heights clear the horizon; null if not applicable. */
  horizonAl: OvalHorizonAlThresholds | null;
  headline: string;
  detail: string;
}

function roundDeg(value: number): number {
  return Math.round(norm360(value));
}

/** Central angle from the observer to the geometric horizon at the given height. */
function horizonClearanceDeltaDeg(heightKm: number): number {
  return Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + heightKm)) / DEG;
}

/**
 * Scan the Feldstein-Starkov model from 18 to 650 nT |AL| for the first activity
 * at which the given height clears the horizon along the current viewing line.
 */
function horizonAlThreshold(
  relation: "equatorward" | "poleward",
  gmLat: number,
  mlt: number | null,
  heightKm: number,
  currentlyVisible: boolean,
): OvalHorizonAl | null {
  if (mlt === null || !Number.isFinite(mlt)) return null;
  if (currentlyVisible) return "above";
  const maxDelta = horizonClearanceDeltaDeg(heightKm);
  const boundary = relation === "equatorward" ? 1 : 0;
  for (let al = STARKOV_AL_MIN; al <= STARKOV_AL_MAX; al++) {
    const boundaryLat = starkovBoundaryLatitude(al, mlt, boundary);
    const delta = relation === "equatorward" ? boundaryLat - gmLat : gmLat - boundaryLat;
    if (delta < maxDelta) return Math.round(al / 5) * 5;
  }
  return "beyond";
}

/** One-line summary of the model-|AL| horizon thresholds for the oval card. */
export function formatOvalHorizonAl(horizon: OvalHorizonAlThresholds | null): string | null {
  if (!horizon) return null;
  if (horizon.lowerEdge === "above" && horizon.redBeam === "above") {
    return "Unterkante und rote Beamer stehen bereits über dem Horizont.";
  }
  const describe = (name: string, threshold: OvalHorizonAl): string => {
    if (threshold === "above") return `${name} schon über dem Horizont`;
    if (threshold === "beyond") {
      return `${name} auch bei ${STARKOV_AL_MAX} nT |AL| nicht über dem Horizont`;
    }
    return `${name} ab ca. ${threshold} nT |AL| über dem Horizont`;
  };
  return (
    `Horizont-Schwelle (Näherung bei jetziger MLT): ${describe("Unterkante", horizon.lowerEdge)}; ` +
    `${describe("rote Beamer", horizon.redBeam)}.`
  );
}

/**
 * Coarse view guide:
 * - equatorward of the oval: look toward the geomagnetic pole (usually north) at the
 *   equatorward boundary, elevation from 120 km lower-edge height, plus the coarse
 *   250 km height for possible red beams;
 * - inside the oval: look toward the pole or overhead;
 * - poleward of the oval: look equatorward (opposite the pole direction).
 * The app only models the northern hemisphere oval; southern latitudes return unavailable.
 */
export function computeOvalView(input: OvalViewInput): OvalViewGuide {
  const { lat, lon, gmLat, mainBoundary } = input;
  const polewardBoundary =
    typeof input.polewardBoundary === "number" && Number.isFinite(input.polewardBoundary)
      ? input.polewardBoundary
      : null;
  const mlt = typeof input.mlt === "number" && Number.isFinite(input.mlt) ? input.mlt : null;

  const unavailable = (headline: string, detail: string): OvalViewGuide => ({
    relation: "unavailable",
    targetBearingDeg: null,
    compassPoint: null,
    directionWord: null,
    elevationDeg: null,
    visible: null,
    redBeamElevationDeg: null,
    horizonAl: null,
    headline,
    detail,
  });

  if (![lat, lon, gmLat].every((v) => typeof v === "number" && Number.isFinite(v))) {
    return unavailable("Keine Richtungsangabe verfügbar.", "Bitte gültige Koordinaten eingeben.");
  }
  if (lat < 0) {
    return unavailable(
      "Keine Richtungsangabe für die Südhalbkugel.",
      "Die App zeigt das Oval für die Nordhalbkugel. Auf der Südhalbkugel wäre die Richtung spiegelbildlich.",
    );
  }
  if (mainBoundary === null || !Number.isFinite(mainBoundary)) {
    return unavailable(
      "Keine Richtungsangabe verfügbar.",
      "Das Oval ist derzeit nicht verfügbar; die Richtung lässt sich noch nicht ableiten.",
    );
  }

  // The oval is defined in CGM; use the CGM pole for the viewing direction.
  const poleBearing = geomagneticPoleBearingDeg(lat, lon, CGM_POLE_LAT_DEG, CGM_POLE_LON_DEG);
  if (poleBearing === null) {
    return unavailable("Keine Richtungsangabe verfügbar.", "Bitte gültige Koordinaten eingeben.");
  }

  const targetAt = (
    bearingDeg: number,
    deltaDeg: number,
    relation: "equatorward" | "poleward",
  ): OvalViewGuide => {
    const bearing = roundDeg(bearingDeg);
    const word = directionWord(bearing);
    const point = compassPoint(bearing);
    const elev = ovalElevationDeg(deltaDeg);
    const redElev = ovalElevationDeg(deltaDeg, OVAL_RED_BEAM_HEIGHT_KM);
    if (elev === null || redElev === null) {
      return unavailable("Keine Richtungsangabe verfügbar.", "Der Winkel konnte nicht berechnet werden.");
    }
    const visible = elev > 0;
    const redBeamVisible = redElev > 0;
    const lowerHorizon = horizonAlThreshold(
      relation,
      gmLat,
      mlt,
      OVAL_TARGET_HEIGHT_KM,
      visible,
    );
    const redHorizon = horizonAlThreshold(
      relation,
      gmLat,
      mlt,
      OVAL_RED_BEAM_HEIGHT_KM,
      redBeamVisible,
    );
    const horizonAl =
      lowerHorizon && redHorizon
        ? { lowerEdge: lowerHorizon, redBeam: redHorizon }
        : null;
    const deltaText = deltaDeg.toFixed(1).replace(".", ",");
    const baseDetail =
      `Näherung: Ziel ist die Ovalkante bei deiner magnetischen Ortszeit in ${OVAL_TARGET_HEIGHT_KM} km Höhe ` +
      `(ca. ${deltaText}° Abstand auf dem Großkreis). Bei höherer Aktivität dehnt sich das Oval zu dir aus. ` +
      `Mögliche rote Beamer reichen teils bis rund ${OVAL_RED_BEAM_HEIGHT_KM} km Höhe; dadurch kann Polarlicht früher über dem Horizont erscheinen. ` +
      "Keine Sichtvorhersage.";
    if (!visible) {
      const headline = redBeamVisible
        ? `Richtung ${word} (${bearing}°): Unterkante verdeckt (${formatOvalElevation(elev)}), ` +
          (redElev < 0.05
            ? "rote Beamer könnten knapp über dem Horizont liegen."
            : `rote Beamer könnten bis ${decimalDeg(redElev)}° über dem Horizont reichen.`)
        : `Richtung ${word} (${bearing}°): Unterkante (${OVAL_TARGET_HEIGHT_KM} km) und rote Beamer liegen unter dem Horizont.`;
      return {
        relation,
        targetBearingDeg: bearing,
        compassPoint: point,
        directionWord: word,
        elevationDeg: +elev.toFixed(1),
        visible: false,
        redBeamElevationDeg: +redElev.toFixed(1),
        horizonAl,
        headline,
        detail: baseDetail,
      };
    }
    const elevText =
      elev < 1
        ? "sehr niedrig, unter 1° über dem Horizont"
        : `etwa ${Math.round(elev)}° über dem Horizont`;
    return {
      relation,
      targetBearingDeg: bearing,
      compassPoint: point,
      directionWord: word,
      elevationDeg: +elev.toFixed(1),
      visible: true,
      redBeamElevationDeg: +redElev.toFixed(1),
      horizonAl,
      headline: `Blick nach ${word} (${bearing}°), ${elevText}.`,
      detail: baseDetail,
    };
  };

  if (gmLat < mainBoundary) {
    return targetAt(poleBearing, mainBoundary - gmLat, "equatorward");
  }
  if (polewardBoundary !== null && gmLat > polewardBoundary) {
    return targetAt(poleBearing + 180, gmLat - polewardBoundary, "poleward");
  }

  const bearing = roundDeg(poleBearing);
  const word = directionWord(bearing);
  const point = compassPoint(bearing);
  return {
    relation: "inside",
    targetBearingDeg: bearing,
    compassPoint: point,
    directionWord: word,
    elevationDeg: null,
    visible: true,
    redBeamElevationDeg: null,
    horizonAl: null,
    headline: `Blick nach ${word} (${bearing}°) oder über den Kopf – das Oval steht hoch am Himmel bis zum Zenit.`,
    detail:
      "Näherung: Dein Ort liegt im Bereich des Ovals. Schau nach Norden und über den Kopf; bei Aktivität sind auch andere Himmelsrichtungen möglich. Keine Sichtvorhersage.",
  };
}
