import type {Waypoint} from '../types/travel';
import {sortTripWaypointsByDayAndTime} from './routeSolver';

export interface SpreadWaypointMarker {
  waypoint: Waypoint;
  stepNumberInDay: number;
  globalStepNumber: number;
  glyphText: string;
  shortLabel: string;
  lat: number;
  lng: number;
  altitude: number;
  isLodging: boolean;
  isFlight: boolean;
  wasSpread: boolean;
}

/**
 * Prepares EVERY trip waypoint as a distinct, non-overlapping map marker:
 * - Orders stops chronologically by day and time.
 * - Numbers every step clearly (1, 2, 3... per day, or H for lodging, ✈ for flight)
 *   so stops on the same day never all show the identical "1" badge.
 * - Detects colocated / clustered stops (< ~45m apart) and spreads them in a tiny
 *   deterministic spiral (~22m radius) with staggered 3D altitudes so markers never stack.
 */
export function buildSpreadWaypointMarkers(waypoints: Waypoint[]): SpreadWaypointMarker[] {
  const ordered = sortTripWaypointsByDayAndTime(waypoints).filter(
    (w) =>
      w &&
      typeof w.lat === 'number' &&
      typeof w.lng === 'number' &&
      Number.isFinite(w.lat) &&
      Number.isFinite(w.lng),
  );

  const dayCounters = new Map<number, number>();
  // Track placed points to detect close collisions (~0.00045 deg ≈ 45m)
  const placed: Array<{lat: number; lng: number}> = [];

  return ordered.map((wp, globalIdx) => {
    const dayNum = Number.isFinite(wp.dayNumber) && wp.dayNumber >= 1 ? wp.dayNumber : 1;
    const stepInDay = (dayCounters.get(dayNum) ?? 0) + 1;
    dayCounters.set(dayNum, stepInDay);

    const isLodging = wp.category === 'hotel';
    const isFlight = wp.category === 'flight' || wp.travelMode === 'FLIGHT';

    let lat = wp.lat;
    let lng = wp.lng;
    let clusterRank = 0;

    for (const prev of placed) {
      const dLat = Math.abs(prev.lat - wp.lat);
      const dLng = Math.abs(prev.lng - wp.lng);
      if (dLat < 0.00045 && dLng < 0.00055) {
        clusterRank++;
      }
    }

    let wasSpread = false;
    if (clusterRank > 0) {
      wasSpread = true;
      // Deterministic golden-angle spiral offset (~24m * sqrt(rank)) so nearby pins fan out cleanly
      const angle = clusterRank * 2.39996;
      const radiusDeg = 0.00024 * Math.sqrt(clusterRank);
      const cosLat = Math.max(0.25, Math.cos((wp.lat * Math.PI) / 180));
      lat = wp.lat + Math.sin(angle) * radiusDeg;
      lng = wp.lng + (Math.cos(angle) * radiusDeg) / cosLat;
    }

    placed.push({lat, lng});

    const cleanName = wp.name.split('—')[0].trim();
    const compactName = cleanName.length > 22 ? `${cleanName.slice(0, 21)}…` : cleanName;
    const glyphText = isLodging
      ? 'H'
      : isFlight
        ? '✈'
        : `${stepInDay}`;
    const shortLabel = isLodging
      ? `🏨 ${compactName}`
      : isFlight
        ? `✈ ${compactName}`
        : `J${dayNum}.${stepInDay} · ${compactName}`;

    // Stagger 3D marker pole altitudes so adjacent markers remain individually clickable
    const baseAltitude = isLodging ? 58 : isFlight ? 66 : 38;
    const altitude = baseAltitude + (clusterRank % 4) * 16 + (stepInDay % 2) * 8;

    return {
      waypoint: wp,
      stepNumberInDay: stepInDay,
      globalStepNumber: globalIdx + 1,
      glyphText,
      shortLabel,
      lat,
      lng,
      altitude,
      isLodging,
      isFlight,
      wasSpread,
    };
  });
}
