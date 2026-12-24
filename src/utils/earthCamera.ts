import type {LatLngPoint} from '../types/travel';
import {haversineKm} from './geo';

export interface Earth3DCamera {
  center: {
    lat: number;
    lng: number;
    altitude: number;
  };
  range: number;
  tilt: number;
  heading: number;
  roll?: number;
}

export interface LatLngAltitudePoint {
  lat: number;
  lng: number;
  altitude: number;
}

export const EARTH_DEFAULT_TILT = 62;
export const EARTH_DEFAULT_HEADING = 18;
export const EARTH_MIN_RANGE_M = 220;
export const EARTH_MAX_RANGE_M = 18_000_000;

/**
 * Clamp tilt within comfortable Google Earth 3D viewing angles (0° zenith → 82° horizon).
 */
export function clampTilt(tilt: number): number {
  if (!Number.isFinite(tilt)) return EARTH_DEFAULT_TILT;
  return Math.max(0, Math.min(82, Math.round(tilt * 10) / 10));
}

/**
 * Normalize compass heading into [0, 360).
 */
export function normalizeHeading(heading: number): number {
  if (!Number.isFinite(heading)) return 0;
  const wrapped = ((heading % 360) + 360) % 360;
  return Math.round(wrapped * 10) / 10;
}

/**
 * Clamp camera distance range in meters between street-level (220m) and orbital globe (18,000km).
 */
export function clampRangeMeters(range: number): number {
  if (!Number.isFinite(range)) return 12_000;
  return Math.max(EARTH_MIN_RANGE_M, Math.min(EARTH_MAX_RANGE_M, Math.round(range)));
}

/**
 * Convert a classic 2D Google Maps zoom level (2..20) into a physically matched
 * Google Earth 3D camera range in meters, adjusted for latitude cosine scaling.
 */
export function zoomToRangeMeters(zoom: number, lat = 45): number {
  const safeZoom = Number.isFinite(zoom) ? Math.max(2, Math.min(20, zoom)) : 11;
  const cosLat = Math.max(0.25, Math.cos((Math.max(-80, Math.min(80, lat)) * Math.PI) / 180));
  // Calibrated so zoom=11 @ 45°N ≈ 12,500m (panoramic Chamonix massif),
  // zoom=13 ≈ 3,100m (town/valley), zoom=15 ≈ 780m (3D buildings), zoom=4 ≈ 1,600km
  const baseAtZoom11 = 17_600;
  const raw = baseAtZoom11 * cosLat * Math.pow(2, 11 - safeZoom);
  return clampRangeMeters(raw);
}

/**
 * Convert a Google Earth 3D camera range in meters back to an approximate 2D zoom level
 * so switching between 3D Earth and 2D Google Maps preserves viewport scale seamlessly.
 */
export function rangeMetersToZoom(range: number, lat = 45): number {
  const safeRange = clampRangeMeters(range);
  const cosLat = Math.max(0.25, Math.cos((Math.max(-80, Math.min(80, lat)) * Math.PI) / 180));
  const baseAtZoom11 = 17_600 * cosLat;
  const z = 11 - Math.log2(safeRange / baseAtZoom11);
  return Math.max(2, Math.min(19, Math.round(z)));
}

/**
 * Compute an ideal cinematic 3D camera framing any set of geographic points
 * (e.g., trip stops, a hiking day, a route polyline, or a multi-point circuit).
 */
export function computeBounds3DCamera(
  points: LatLngPoint[],
  options?: {
    tilt?: number;
    heading?: number;
    minRange?: number;
    maxRange?: number;
    altitudeOffset?: number;
  },
): Earth3DCamera | null {
  const valid = points.filter(
    (p) =>
      p &&
      typeof p.lat === 'number' &&
      typeof p.lng === 'number' &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng),
  );
  if (valid.length === 0) return null;

  const tilt = clampTilt(options?.tilt ?? EARTH_DEFAULT_TILT);
  const heading = normalizeHeading(options?.heading ?? EARTH_DEFAULT_HEADING);
  const minRange = options?.minRange ?? 1_400;
  const maxRange = options?.maxRange ?? EARTH_MAX_RANGE_M;
  const altitude = options?.altitudeOffset ?? 0;

  if (valid.length === 1) {
    return {
      center: {lat: valid[0].lat, lng: valid[0].lng, altitude},
      range: clampRangeMeters(Math.max(minRange, 2_800)),
      tilt,
      heading,
      roll: 0,
    };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const pt of valid) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLng = (minLng + maxLng) / 2;
  const diagonalKm = haversineKm({lat: minLat, lng: minLng}, {lat: maxLat, lng: maxLng});

  // Account for tilted perspective foreshortening so all pins remain comfortably in frame
  const tiltFactor = 1 / Math.max(0.42, Math.cos((tilt * Math.PI) / 180));
  const rawRange = Math.max(minRange, diagonalKm * 1000 * 1.15 * Math.min(2.1, tiltFactor));

  // Automatically ease tilt closer to zenith when viewing continental/global distances
  const effectiveTilt =
    rawRange > 1_500_000 ? Math.min(tilt, 22) : rawRange > 350_000 ? Math.min(tilt, 42) : tilt;

  return {
    center: {lat: centerLat, lng: centerLng, altitude},
    range: clampRangeMeters(Math.min(maxRange, rawRange)),
    tilt: effectiveTilt,
    heading,
    roll: 0,
  };
}

/**
 * Offsets a map camera center along the camera's screen-left axis so that `target`
 * appears centered in the *visible* right portion of the viewport when a left drawer
 * (Studio IA or Trajets) covers `leftInsetPx` pixels on desktop.
 */
export function offsetCenterForLeftPanel(
  target: LatLngPoint,
  options: {
    leftInsetPx: number;
    viewportWidthPx: number;
    rangeMeters?: number;
    zoom?: number;
    headingDeg?: number;
  },
): LatLngPoint {
  const {leftInsetPx, viewportWidthPx, rangeMeters, zoom, headingDeg = 0} = options;
  if (
    !Number.isFinite(target.lat) ||
    !Number.isFinite(target.lng) ||
    !Number.isFinite(leftInsetPx) ||
    !Number.isFinite(viewportWidthPx) ||
    leftInsetPx <= 24 ||
    viewportWidthPx <= 320
  ) {
    return {lat: target.lat, lng: target.lng};
  }

  // Clamp shift ratio so narrow viewports never over-shift off-screen
  const effectiveInset = Math.min(leftInsetPx, viewportWidthPx * 0.68);
  const shiftPx = effectiveInset / 2;

  let metersPerPx = 0;
  if (typeof rangeMeters === 'number' && Number.isFinite(rangeMeters) && rangeMeters > 0) {
    // At orbital globe scale (> 3 500 km range), don't distort longitude across hemispheres
    if (rangeMeters > 3_500_000) {
      return {lat: target.lat, lng: target.lng};
    }
    // Calibrated for Google Earth 3D horizontal FOV (~46°)
    metersPerPx = (rangeMeters * 0.85) / Math.max(320, viewportWidthPx);
  } else if (typeof zoom === 'number' && Number.isFinite(zoom)) {
    const cosLat = Math.max(0.2, Math.cos((Math.max(-80, Math.min(80, target.lat)) * Math.PI) / 180));
    metersPerPx = (156543.03392 * cosLat) / Math.pow(2, Math.max(2, Math.min(20, zoom)));
  } else {
    return {lat: target.lat, lng: target.lng};
  }

  const shiftMeters = shiftPx * metersPerPx;
  // Moving the camera toward screen-left (heading - 90°) places `target` to screen-right (visible center)
  const leftBearingRad = (((headingDeg - 90) % 360) + 360) * (Math.PI / 180);
  const northMeters = Math.cos(leftBearingRad) * shiftMeters;
  const eastMeters = Math.sin(leftBearingRad) * shiftMeters;

  const dLat = northMeters / 111_320;
  const cosLat = Math.max(0.2, Math.cos((Math.max(-80, Math.min(80, target.lat)) * Math.PI) / 180));
  const dLng = eastMeters / (111_320 * cosLat);

  const nextLat = Math.max(-85, Math.min(85, target.lat + dLat));
  let nextLng = target.lng + dLng;
  if (nextLng > 180) nextLng -= 360;
  if (nextLng < -180) nextLng += 360;

  return {
    lat: Math.round(nextLat * 1e6) / 1e6,
    lng: Math.round(nextLng * 1e6) / 1e6,
  };
}

/**
 * Generates a smooth spherical great-circle 3D parabolic flight trajectory arcing above
 * the WGS84 ellipsoid between two coordinates.
 *
 * Uses unit-sphere slerp (never linear lat/lng) and an optional tapered lateral offset
 * (`lateralOffsetFraction`: e.g. +0.028 North for Outbound, -0.028 South for Return) so
 * round-trip flight arcs are cleanly separated with zero z-fighting or terrain-seam kinks.
 */
export function buildElevated3DFlightPath(
  start: LatLngPoint,
  end: LatLngPoint,
  segments = 64,
  options?: {
    lateralOffsetFraction?: number;
    maxPeakAltitudeM?: number;
  },
): LatLngAltitudePoint[] {
  const safeSegments = Math.max(4, Math.min(120, Math.round(segments)));
  const distKm = haversineKm(start, end);
  // Smooth altitude scaling: 1.2 km (short hop) up to 160 km (transoceanic)
  const maxPeak = options?.maxPeakAltitudeM ?? 160_000;
  const peakAltitudeM = Math.max(1_200, Math.min(maxPeak, Math.round(distKm * 28)));
  const lateralFrac = Number.isFinite(options?.lateralOffsetFraction)
    ? Math.max(-0.09, Math.min(0.09, options!.lateralOffsetFraction!))
    : 0;

  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;

  const lat1 = start.lat * toRad;
  const lng1 = start.lng * toRad;
  const lat2 = end.lat * toRad;
  const lng2 = end.lng * toRad;

  // Unit 3D Cartesian vectors on the sphere
  const v1 = {
    x: Math.cos(lat1) * Math.cos(lng1),
    y: Math.cos(lat1) * Math.sin(lng1),
    z: Math.sin(lat1),
  };
  const v2 = {
    x: Math.cos(lat2) * Math.cos(lng2),
    y: Math.cos(lat2) * Math.sin(lng2),
    z: Math.sin(lat2),
  };

  const dot = Math.max(-1, Math.min(1, v1.x * v2.x + v1.y * v2.y + v1.z * v2.z));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);

  // Unit normal perpendicular to the great-circle plane (v1 × v2) for clean lateral separation
  const cross = {
    x: v1.y * v2.z - v1.z * v2.y,
    y: v1.z * v2.x - v1.x * v2.z,
    z: v1.x * v2.y - v1.y * v2.x,
  };
  const crossLen = Math.hypot(cross.x, cross.y, cross.z);
  const normal =
    crossLen > 1e-9
      ? {x: cross.x / crossLen, y: cross.y / crossLen, z: cross.z / crossLen}
      : {x: 0, y: 0, z: 0};

  // Keep lateral offset oriented consistently by geographic hemisphere (positive = northward bulge)
  const northSign = normal.z >= 0 ? 1 : -1;
  const lateralAngularOffset = lateralFrac * Math.min(omega, 1.4) * northSign;

  const path: LatLngAltitudePoint[] = [];
  for (let i = 0; i <= safeSegments; i++) {
    const t = i / safeSegments;
    let x: number;
    let y: number;
    let z: number;

    if (sinOmega < 1e-6) {
      x = v1.x + (v2.x - v1.x) * t;
      y = v1.y + (v2.y - v1.y) * t;
      z = v1.z + (v2.z - v1.z) * t;
    } else {
      const a = Math.sin((1 - t) * omega) / sinOmega;
      const b = Math.sin(t * omega) / sinOmega;
      x = a * v1.x + b * v2.x;
      y = a * v1.y + b * v2.y;
      z = a * v1.z + b * v2.z;
    }

    // Apply smooth sin(πt) tapered lateral separation so endpoints touch exact coordinates
    if (Math.abs(lateralAngularOffset) > 1e-7 && crossLen > 1e-9) {
      const shift = Math.sin(Math.PI * t) * lateralAngularOffset;
      x += normal.x * shift;
      y += normal.y * shift;
      z += normal.z * shift;
    }

    const norm = Math.hypot(x, y, z) || 1;
    const ux = x / norm;
    const uy = y / norm;
    const uz = z / norm;

    const lat = Math.atan2(uz, Math.hypot(ux, uy)) * toDeg;
    const lng = Math.atan2(uy, ux) * toDeg;
    const arc = Math.sin(Math.PI * t);
    const altitude = Math.round(60 + peakAltitudeM * arc);

    path.push({
      lat: Math.round(lat * 1e5) / 1e5,
      lng: Math.round(lng * 1e5) / 1e5,
      altitude,
    });
  }
  return path;
}

/**
 * Safe runtime check for WebGL2 support (required by Google Photorealistic 3D Maps).
 */
export function detectWebGL2Support(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {failIfMajorPerformanceCaveat: false});
    return Boolean(gl);
  } catch {
    return false;
  }
}
