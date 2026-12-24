import type {LatLngPoint, TravelMode} from '../types/travel';
import {haversineKm} from './geo';

export interface AnimatedRoutePoint {
  lat: number;
  lng: number;
  altitude?: number;
}

export interface AnimatedRouteTimeline {
  points: AnimatedRoutePoint[];
  cumulativeKm: number[];
  totalKm: number;
  mode: TravelMode;
  isFlight: boolean;
  defaultDurationSec: number;
}

export interface RouteAnimationSample {
  position: AnimatedRoutePoint;
  bearingDeg: number;
  coveredKm: number;
  remainingKm: number;
  progress01: number;
  segmentIndex: number;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Computes initial geodesic bearing in degrees [0, 360) from point A to point B.
 */
export function computeBearingDeg(a: LatLngPoint, b: LatLngPoint): number {
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const dLng = (b.lng - a.lng) * DEG2RAD;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
  const brng = Math.atan2(y, x) * RAD2DEG;
  return (brng + 360) % 360;
}

/**
 * Smooth shortest-arc circular interpolation between two compass headings [0, 360).
 */
export function interpolateHeadingDeg(fromDeg: number, toDeg: number, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const a = ((fromDeg % 360) + 360) % 360;
  const b = ((toDeg % 360) + 360) % 360;
  let diff = b - a;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return (((a + diff * clamped) % 360) + 360) % 360;
}

/**
 * Builds an arc-length parameterized timeline from a route path for silky-smooth
 * TravelBoast / Mapbox-style playback at constant ground speed.
 */
export function buildAnimatedRouteTimeline(
  rawPoints: AnimatedRoutePoint[],
  mode: TravelMode,
): AnimatedRouteTimeline {
  const cleaned: AnimatedRoutePoint[] = [];
  for (const pt of rawPoints) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
    const prev = cleaned[cleaned.length - 1];
    if (
      prev &&
      Math.abs(prev.lat - pt.lat) < 1e-7 &&
      Math.abs(prev.lng - pt.lng) < 1e-7 &&
      Math.abs((prev.altitude ?? 0) - (pt.altitude ?? 0)) < 0.5
    ) {
      continue;
    }
    cleaned.push({
      lat: pt.lat,
      lng: pt.lng,
      ...(typeof pt.altitude === 'number' && Number.isFinite(pt.altitude)
        ? {altitude: pt.altitude}
        : {}),
    });
  }

  const cumulativeKm: number[] = [];
  let running = 0;
  for (let i = 0; i < cleaned.length; i++) {
    if (i > 0) {
      running += haversineKm(cleaned[i - 1], cleaned[i]);
    }
    cumulativeKm.push(running);
  }

  const totalKm = running;
  const isFlight = mode === 'FLIGHT';

  // Choose an enjoyable cinematic duration (9s to 20s) based on route length
  const defaultDurationSec = isFlight
    ? Math.max(9, Math.min(16, Math.round(9 + Math.log10(Math.max(10, totalKm)) * 2.2)))
    : Math.max(10, Math.min(20, Math.round(10 + Math.sqrt(Math.max(1, totalKm)) * 0.9)));

  return {
    points: cleaned,
    cumulativeKm,
    totalKm,
    mode,
    isFlight,
    defaultDurationSec,
  };
}

/**
 * Samples interpolated position, heading, and covered/remaining distance at progress in [0, 1].
 */
export function sampleRouteAtProgress(
  timeline: AnimatedRouteTimeline,
  rawProgress01: number,
): RouteAnimationSample | null {
  const {points, cumulativeKm, totalKm} = timeline;
  if (points.length === 0) return null;

  const progress01 = Math.max(0, Math.min(1, Number.isFinite(rawProgress01) ? rawProgress01 : 0));

  if (points.length === 1 || totalKm <= 1e-6) {
    return {
      position: {...points[0]},
      bearingDeg: 0,
      coveredKm: 0,
      remainingKm: 0,
      progress01,
      segmentIndex: 0,
    };
  }

  if (progress01 <= 0) {
    return {
      position: {...points[0]},
      bearingDeg: computeBearingDeg(points[0], points[1]),
      coveredKm: 0,
      remainingKm: totalKm,
      progress01: 0,
      segmentIndex: 0,
    };
  }

  if (progress01 >= 1) {
    const lastIdx = points.length - 1;
    return {
      position: {...points[lastIdx]},
      bearingDeg: computeBearingDeg(points[lastIdx - 1], points[lastIdx]),
      coveredKm: totalKm,
      remainingKm: 0,
      progress01: 1,
      segmentIndex: lastIdx - 1,
    };
  }

  const targetKm = progress01 * totalKm;

  // Binary search for segment where cumulativeKm[lo] <= targetKm <= cumulativeKm[lo + 1]
  let lo = 0;
  let hi = cumulativeKm.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulativeKm[mid] <= targetKm) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const segStartKm = cumulativeKm[lo];
  const segEndKm = cumulativeKm[lo + 1];
  const segLen = Math.max(1e-9, segEndKm - segStartKm);
  const t = Math.max(0, Math.min(1, (targetKm - segStartKm) / segLen));

  const a = points[lo];
  const b = points[lo + 1];
  const altA = a.altitude ?? 0;
  const altB = b.altitude ?? 0;
  const hasAlt = typeof a.altitude === 'number' || typeof b.altitude === 'number';

  const position: AnimatedRoutePoint = {
    lat: a.lat + (b.lat - a.lat) * t,
    lng: a.lng + (b.lng - a.lng) * t,
    ...(hasAlt ? {altitude: altA + (altB - altA) * t} : {}),
  };

  // Look slightly ahead for smoother bearing on tight multi-vertex road curves
  const lookAheadIdx = Math.min(points.length - 1, lo + 2);
  const rawBearing = computeBearingDeg(a, b);
  const nextBearing =
    lookAheadIdx > lo + 1 ? computeBearingDeg(b, points[lookAheadIdx]) : rawBearing;
  const bearingDeg = interpolateHeadingDeg(rawBearing, nextBearing, t * 0.35);

  return {
    position,
    bearingDeg,
    coveredKm: targetKm,
    remainingKm: Math.max(0, totalKm - targetKm),
    progress01,
    segmentIndex: lo,
  };
}

/**
 * Slices the progressive glowing trail from start up to the exact interpolated head at progress01.
 */
export function sliceTrailToProgress(
  timeline: AnimatedRouteTimeline,
  progress01: number,
): AnimatedRoutePoint[] {
  const sample = sampleRouteAtProgress(timeline, progress01);
  if (!sample) return [];
  if (timeline.points.length < 2) return [sample.position];
  if (sample.progress01 <= 0) return [timeline.points[0]];
  if (sample.progress01 >= 1) return timeline.points;

  const trail = timeline.points.slice(0, sample.segmentIndex + 1);
  trail.push(sample.position);
  return trail;
}

/**
 * Returns a clean emoji/glyph label for the moving vehicle marker on the map.
 */
export function getAnimatedModeVehicleGlyph(mode: TravelMode): string {
  switch (mode) {
    case 'FLIGHT':
      return '✈';
    case 'TRANSIT':
      return '🚆';
    case 'DRIVING':
      return '🚗';
    case 'BICYCLING':
      return '🚲';
    case 'HIKING':
      return '🥾';
    case 'WALKING':
    default:
      return '🚶';
  }
}
