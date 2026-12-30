"use client";

import type { LocalSkyResult } from "@/lib/local-sky";
import {
  computeOvalView,
  formatOvalElevation,
  OVAL_RED_BEAM_HEIGHT_KM,
  OVAL_TARGET_HEIGHT_KM,
} from "@/lib/oval-view";
import CompassGuide from "@/components/CompassGuide";

interface OvalDirectionProps {
  lat: number;
  lon: number;
  result: LocalSkyResult;
}

/**
 * Coarse viewing direction and height of the oval, plus an optional device compass.
 * Clearly labelled as an approximation for framing, not a visibility forecast.
 */
export default function OvalDirection({ lat, lon, result }: OvalDirectionProps) {
  const view = computeOvalView({
    lat,
    lon,
    gmLat: result.gmLat,
    mainBoundary: result.mainBoundary,
    polewardBoundary: result.polewardBoundary,
  });

  return (
    <section
      className="oval-direction"
      aria-labelledby="oval-direction-title"
      data-oval-direction={view.relation}
      data-oval-bearing={view.targetBearingDeg === null ? "" : String(view.targetBearingDeg)}
    >
      <div className="section-head oval-direction-head">
        <h4 id="oval-direction-title">Blickrichtung zum Oval</h4>
        <span className="chip">Näherung · keine Sichtvorhersage</span>
      </div>
      <p className="oval-direction-headline" data-oval-direction-headline>
        {view.headline}
      </p>
      <p className="muted">{view.detail}</p>
      {view.elevationDeg !== null && view.redBeamElevationDeg !== null ? (
        <p
          className="oval-heights"
          data-oval-heights
          data-oval-red-beam-visible={view.redBeamVisible === null ? "" : String(view.redBeamVisible)}
        >
          <span data-oval-lower-edge>
            Unterkante ({OVAL_TARGET_HEIGHT_KM} km):{" "}
            <strong>{formatOvalElevation(view.elevationDeg)}</strong>
          </span>
          <span data-oval-red-beams>
            Mögliche rote Beamer (bis rund {OVAL_RED_BEAM_HEIGHT_KM} km):{" "}
            <strong>{formatOvalElevation(view.redBeamElevationDeg)}</strong>
          </span>
        </p>
      ) : null}
      {view.targetBearingDeg !== null && view.directionWord !== null ? (
        <div className="oval-compass">
          <div className="oval-target">
            <span className="muted">Zielrichtung</span>
            <strong>
              {view.compassPoint} · {view.targetBearingDeg}° ({view.directionWord})
            </strong>
          </div>
          <CompassGuide
            targetBearingDeg={view.targetBearingDeg}
            directionWord={view.directionWord}
          />
        </div>
      ) : null}
    </section>
  );
}
