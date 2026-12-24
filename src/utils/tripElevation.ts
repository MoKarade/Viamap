import type {Waypoint} from '../types/travel';
import {haversineKm} from './geo';
import {computeDayScheduleSummary} from './tripSchedule';

export interface ElevationCoordPoint {
  lat: number;
  lng: number;
}

export interface ElevationProfilePoint {
  km: number;
  elevationM: number;
  /** Running cumulative ascent (D+) from the start of the day up to this point, in meters */
  cumulativeGainM: number;
  /** Running cumulative descent (D-) from the start of the day up to this point, in meters */
  cumulativeLossM: number;
  /** Local slope percentage between previous point and this point (positive = climb, negative = descent) */
  gradePct: number;
  lat?: number;
  lng?: number;
  stopName?: string;
}

export interface DayGroupMetricsInput {
  dayNumber: number;
  dateLabel?: string | null;
  waypoints: Array<
    Pick<Waypoint, 'lat' | 'lng' | 'travelMode'> & {
      name?: string;
      category?: Waypoint['category'];
    }
  >;
}

export interface DayElevationSampleSpan {
  dayNumber: number;
  /** Slices into the flat sampled points array — one slice per non-flight leg */
  legRanges: Array<{start: number; count: number; fromName?: string; toName?: string}>;
  /** Fallback single-stop point index when the day has only 1 stop (for altitude display) */
  singlePointIndex?: number;
  singleStopName?: string;
}

export interface TripElevationBatch {
  points: ElevationCoordPoint[];
  spans: DayElevationSampleSpan[];
}

export interface DailyElevationDistanceMetric {
  dayNumber: number;
  dateLabel?: string | null;
  stopsCount: number;
  distanceKm: number;
  travelMin: number;
  elevationGainM: number;
  elevationLossM: number;
  minAltitudeM?: number;
  maxAltitudeM?: number;
  hasElevationData: boolean;
  /** True when the day includes at least one hiking stop or HIKING travel leg */
  isHikingDay: boolean;
  profile: ElevationProfilePoint[];
}

export interface TripDailyMetricsSummary {
  days: DailyElevationDistanceMetric[];
  totalDistanceKm: number;
  totalTravelMin: number;
  totalElevationGainM: number;
  totalElevationLossM: number;
  maxDayDistanceKm: number;
  maxDayGainM: number;
}

const ELEVATION_NOISE_THRESHOLD_M = 2;

/**
 * Returns true if a day's waypoints include a hiking activity (`category === 'hike'`)
 * or a hiking travel segment (`travelMode === 'HIKING'`).
 */
export function isHikingDayGroup(waypoints: DayGroupMetricsInput['waypoints']): boolean {
  return waypoints.some((wp) => wp.category === 'hike' || wp.travelMode === 'HIKING');
}

function isValidCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Samples interpolated lat/lng points across all trip days into a single compact batch
 * (capped at maxPoints) so a single API request fetches real terrain elevation for every day.
 * Flight legs are skipped from terrain elevation gain so air travel does not inflate D+.
 */
export function buildTripElevationBatch(
  dayGroups: DayGroupMetricsInput[],
  maxPoints = 96,
): TripElevationBatch {
  const totalNonFlightLegs = dayGroups.reduce((acc, group) => {
    let legs = 0;
    for (let i = 0; i < group.waypoints.length - 1; i++) {
      const a = group.waypoints[i];
      const b = group.waypoints[i + 1];
      if (!isValidCoord(a.lat, a.lng) || !isValidCoord(b.lat, b.lng)) continue;
      const mode = b.travelMode || a.travelMode || 'WALKING';
      if (mode !== 'FLIGHT') legs += 1;
    }
    return acc + legs;
  }, 0);

  // Dynamically choose intermediate segments per leg so total points stay compact yet smooth
  const segmentsPerLeg =
    totalNonFlightLegs === 0
      ? 1
      : Math.max(
          1,
          Math.min(8, Math.floor((maxPoints - dayGroups.length) / Math.max(1, totalNonFlightLegs)) - 1),
        );

  const points: ElevationCoordPoint[] = [];
  const spans: DayElevationSampleSpan[] = [];

  for (const group of dayGroups) {
    const legRanges: Array<{start: number; count: number; fromName?: string; toName?: string}> = [];
    let singlePointIndex: number | undefined;
    let singleStopName: string | undefined;

    if (group.waypoints.length === 1) {
      const only = group.waypoints[0];
      if (isValidCoord(only.lat, only.lng) && points.length < maxPoints) {
        singlePointIndex = points.length;
        singleStopName = only.name;
        points.push({lat: only.lat, lng: only.lng});
      }
      spans.push({dayNumber: group.dayNumber, legRanges, singlePointIndex, singleStopName});
      continue;
    }

    for (let i = 0; i < group.waypoints.length - 1; i++) {
      const a = group.waypoints[i];
      const b = group.waypoints[i + 1];
      if (!isValidCoord(a.lat, a.lng) || !isValidCoord(b.lat, b.lng)) continue;
      const mode = b.travelMode || a.travelMode || 'WALKING';
      if (mode === 'FLIGHT') continue;

      const needed = segmentsPerLeg + 1;
      if (points.length + 2 > maxPoints) break;
      const actualSegments = Math.max(1, Math.min(segmentsPerLeg, maxPoints - points.length - 1));
      const start = points.length;

      for (let s = 0; s <= actualSegments; s++) {
        const t = s / actualSegments;
        points.push({
          lat: Math.round((a.lat + (b.lat - a.lat) * t) * 1e5) / 1e5,
          lng: Math.round((a.lng + (b.lng - a.lng) * t) * 1e5) / 1e5,
        });
      }
      legRanges.push({
        start,
        count: points.length - start,
        ...(a.name ? {fromName: a.name} : {}),
        ...(b.name ? {toName: b.name} : {}),
      });
      if (needed <= 0) break;
    }

    spans.push({dayNumber: group.dayNumber, legRanges, singlePointIndex, singleStopName});
  }

  return {points, spans};
}

/**
 * Computes cumulative positive gain (D+), negative loss (D-), and min/max altitude
 * from an ordered elevation profile array (in meters).
 */
export function computeElevationDeltaFromProfile(elevationsM: number[]): {
  gainM: number;
  lossM: number;
  minM?: number;
  maxM?: number;
} {
  const valid = elevationsM.filter((e) => typeof e === 'number' && Number.isFinite(e));
  if (valid.length === 0) return {gainM: 0, lossM: 0};

  let minM = valid[0];
  let maxM = valid[0];
  let gain = 0;
  let loss = 0;

  for (let i = 0; i < valid.length; i++) {
    if (valid[i] < minM) minM = valid[i];
    if (valid[i] > maxM) maxM = valid[i];
    if (i > 0) {
      const diff = valid[i] - valid[i - 1];
      if (diff >= ELEVATION_NOISE_THRESHOLD_M) {
        gain += diff;
      } else if (diff <= -ELEVATION_NOISE_THRESHOLD_M) {
        loss += Math.abs(diff);
      }
    }
  }

  return {
    gainM: Math.round(gain),
    lossM: Math.round(loss),
    minM: Math.round(minM),
    maxM: Math.round(maxM),
  };
}

/**
 * Combines per-day distance/time calculations with sampled elevation results
 * into a complete trip-wide + per-day summary, including per-point cumulative ascent/descent.
 */
export function computeTripDailyMetricsSummary(
  dayGroups: DayGroupMetricsInput[],
  batch?: TripElevationBatch | null,
  elevationsByPointIndex?: Array<number | null | undefined>,
): TripDailyMetricsSummary {
  const spanByDay = new Map<number, DayElevationSampleSpan>();
  if (batch) {
    for (const span of batch.spans) {
      spanByDay.set(span.dayNumber, span);
    }
  }

  const days: DailyElevationDistanceMetric[] = dayGroups.map((group) => {
    const sched = computeDayScheduleSummary(group.waypoints);
    const span = spanByDay.get(group.dayNumber);
    const isHikingDay = isHikingDayGroup(group.waypoints);

    let runningGainRaw = 0;
    let runningLossRaw = 0;
    let minAlt: number | undefined;
    let maxAlt: number | undefined;
    let hasElevationData = false;
    const profile: ElevationProfilePoint[] = [];

    if (span && elevationsByPointIndex && elevationsByPointIndex.length > 0) {
      if (span.legRanges.length > 0) {
        let cumulativeKm = 0;
        let prevElev: number | null = null;
        let prevKm = 0;
        let lastCoord: ElevationCoordPoint | null = null;

        for (let rIdx = 0; rIdx < span.legRanges.length; rIdx++) {
          const range = span.legRanges[rIdx];
          const firstCoord = batch?.points[range.start];
          const isConnectedToPrevLeg =
            rIdx > 0 &&
            lastCoord !== null &&
            firstCoord !== undefined &&
            Math.abs(lastCoord.lat - firstCoord.lat) < 1e-4 &&
            Math.abs(lastCoord.lng - firstCoord.lng) < 1e-4;

          if (!isConnectedToPrevLeg && rIdx > 0) {
            // Disconnected non-flight leg (e.g. a flight segment was skipped between legs)
            prevElev = null;
          }

          for (let offset = 0; offset < range.count; offset++) {
            const ptIdx = range.start + offset;
            const coord = batch?.points[ptIdx];
            const prevLegCoord = offset > 0 ? batch?.points[ptIdx - 1] : undefined;
            if (offset > 0 && coord && prevLegCoord) {
              cumulativeKm += haversineKm(prevLegCoord, coord);
            }
            if (coord) lastCoord = coord;

            const elev = elevationsByPointIndex[ptIdx];
            if (typeof elev !== 'number' || !Number.isFinite(elev)) continue;

            // Skip duplicate junction point between consecutive connected legs
            if (isConnectedToPrevLeg && offset === 0) continue;

            hasElevationData = true;
            const roundedAlt = Math.round(elev);
            minAlt = minAlt === undefined ? roundedAlt : Math.min(minAlt, roundedAlt);
            maxAlt = maxAlt === undefined ? roundedAlt : Math.max(maxAlt, roundedAlt);

            let gradePct = 0;
            if (prevElev !== null) {
              const diff = elev - prevElev;
              if (diff >= ELEVATION_NOISE_THRESHOLD_M) {
                runningGainRaw += diff;
              } else if (diff <= -ELEVATION_NOISE_THRESHOLD_M) {
                runningLossRaw += Math.abs(diff);
              }
              const deltaKm = cumulativeKm - prevKm;
              if (deltaKm >= 0.02) {
                const rawGrade = (diff / (deltaKm * 1000)) * 100;
                const clamped = Math.max(-45, Math.min(45, rawGrade));
                gradePct = Math.round(clamped * 10) / 10;
              }
            }

            prevElev = elev;
            prevKm = cumulativeKm;

            const stopName =
              offset === 0
                ? range.fromName
                : offset === range.count - 1
                  ? range.toName
                  : undefined;

            profile.push({
              km: Math.round(cumulativeKm * 100) / 100,
              elevationM: roundedAlt,
              cumulativeGainM: Math.round(runningGainRaw),
              cumulativeLossM: Math.round(runningLossRaw),
              gradePct,
              ...(coord ? {lat: coord.lat, lng: coord.lng} : {}),
              ...(stopName ? {stopName} : {}),
            });
          }
        }
      } else if (typeof span.singlePointIndex === 'number') {
        const alt = elevationsByPointIndex[span.singlePointIndex];
        const coord = batch?.points[span.singlePointIndex];
        if (typeof alt === 'number' && Number.isFinite(alt)) {
          hasElevationData = true;
          minAlt = Math.round(alt);
          maxAlt = Math.round(alt);
          profile.push({
            km: 0,
            elevationM: Math.round(alt),
            cumulativeGainM: 0,
            cumulativeLossM: 0,
            gradePct: 0,
            ...(coord ? {lat: coord.lat, lng: coord.lng} : {}),
            ...(span.singleStopName ? {stopName: span.singleStopName} : {}),
          });
        }
      }
    }

    return {
      dayNumber: group.dayNumber,
      dateLabel: group.dateLabel,
      stopsCount: group.waypoints.length,
      distanceKm: sched.totalKm,
      travelMin: sched.totalTravelMin,
      elevationGainM: Math.round(runningGainRaw),
      elevationLossM: Math.round(runningLossRaw),
      ...(minAlt !== undefined ? {minAltitudeM: minAlt} : {}),
      ...(maxAlt !== undefined ? {maxAltitudeM: maxAlt} : {}),
      hasElevationData,
      isHikingDay,
      profile,
    };
  });

  const totalDistanceKm =
    Math.round(days.reduce((sum, d) => sum + d.distanceKm, 0) * 10) / 10;
  const totalTravelMin = days.reduce((sum, d) => sum + d.travelMin, 0);
  const totalElevationGainM = days.reduce((sum, d) => sum + d.elevationGainM, 0);
  const totalElevationLossM = days.reduce((sum, d) => sum + d.elevationLossM, 0);
  const maxDayDistanceKm = days.reduce((max, d) => Math.max(max, d.distanceKm), 0);
  const maxDayGainM = days.reduce((max, d) => Math.max(max, d.elevationGainM), 0);

  return {
    days,
    totalDistanceKm,
    totalTravelMin,
    totalElevationGainM,
    totalElevationLossM,
    maxDayDistanceKm,
    maxDayGainM,
  };
}

/**
 * Formats elevation in meters with clean French spacing (e.g. "+1 320 m", "-450 m", "0 m").
 */
export function formatElevationMeters(meters: number, sign?: '+' | '-'): string {
  const safe = Math.max(0, Math.round(Number(meters) || 0));
  const formatted = safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  if (safe === 0) return '0 m';
  return `${sign ?? ''}${formatted} m`;
}

/**
 * Stable cache signature for a trip's ordered daily waypoint coordinates so elevation
 * is re-fetched only when stops or travel modes actually change.
 */
export function buildTripElevationSignature(dayGroups: DayGroupMetricsInput[]): string {
  return dayGroups
    .map(
      (g) =>
        `d${g.dayNumber}:${g.waypoints
          .map((w) => `${w.lat.toFixed(4)},${w.lng.toFixed(4)},${w.travelMode}`)
          .join(';')}`,
    )
    .join('|');
}
