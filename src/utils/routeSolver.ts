import type {LatLngPoint, TravelMode, Waypoint} from '../types/travel';
import {haversineKm} from './geo';
import type {DepartureOrigin} from './travelAgents';
import {sortWaypointsChronologically} from './tripSchedule';

/**
 * Only automatically switch a ground trip to a flight arc above 1 500 km (or if explicitly FLIGHT).
 * This ensures regional road trips (e.g. Québec ↔ Toronto ~650 km) ALWAYS follow real highways
 * via Google Routes API instead of drawing a straight yellow/purple chord!
 */
export const AUTO_FLIGHT_DISTANCE_KM = 1500;

export function shouldUseFlightArc(mode: TravelMode | undefined, distanceKm: number): boolean {
  if (mode === 'FLIGHT') return true;
  return distanceKm >= AUTO_FLIGHT_DISTANCE_KM;
}

export function sortTripWaypointsByDayAndTime(waypoints: Waypoint[]): Waypoint[] {
  if (!Array.isArray(waypoints)) return [];
  return [...waypoints].sort((a, b) => {
    const dayDiff = (a?.dayNumber ?? 1) - (b?.dayNumber ?? 1);
    if (dayDiff !== 0) return dayDiff;
    const ta = typeof a?.startTime === 'string' ? a.startTime : '99:99';
    const tb = typeof b?.startTime === 'string' ? b.startTime : '99:99';
    return ta.localeCompare(tb);
  });
}

export interface TerminalRouteLeg {
  id: 'outbound' | 'return';
  label: string;
  from: LatLngPoint;
  to: LatLngPoint;
  fromLabel: string;
  toLabel: string;
  distanceKm: number;
  isLongFlight: boolean;
  travelMode: TravelMode;
  cacheKey: string;
}

export interface MultimodalTransferMeta {
  primaryMode: TravelMode;
  finalMode: 'WALKING' | 'TRANSIT';
  /** Approximate fraction along the leg where car stops at parking/P+R and switches to walking/transit */
  splitRatio: number;
  label: string;
}

export interface DayRouteLegSpec {
  key: string;
  dayNumber: number;
  from: Waypoint;
  to: Waypoint;
  mode: TravelMode;
  distanceKm: number;
  isLongFlight: boolean;
  isLodgingReturn?: boolean;
  isInterDayTransition?: boolean;
  multimodalTransfer?: MultimodalTransferMeta;
}

export interface DayRouteSpec {
  dayNum: number;
  stops: Waypoint[];
  lodgingEnd: Waypoint | null;
  legs: DayRouteLegSpec[];
}

/**
 * Detects when a driving leg transitions into a pedestrian/congested urban core or park-and-ride
 * (e.g. car to P+R/parking then walking or transit into Old Québec / Alfama / city center).
 */
export function detectMultimodalCarTransfer(
  from: Pick<Waypoint, 'name' | 'travelMode' | 'notes'>,
  to: Pick<Waypoint, 'name' | 'category' | 'travelMode' | 'notes'>,
  resolvedMode: TravelMode,
  distanceKm: number,
): MultimodalTransferMeta | undefined {
  if (distanceKm < 1.2 || distanceKm >= AUTO_FLIGHT_DISTANCE_KM) return undefined;
  const fromIsCar = from.travelMode === 'DRIVING';
  const toText = `${to.name || ''} ${to.notes || ''}`;
  const mentionsParkingOrTransit =
    /\b(p\+r|stationnement|parking|parc[- ]o[- ]bus|zone piéton|piéton|bouchon|sans voiture|tram|métro|metro|navette|funiculaire|vieux[- ]québec|old town|alfama|baixa|distillery|centre historique)\b/i.test(
      toText,
    );

  // Case 1: Explicitly driving into a stop marked WALKING or TRANSIT over > 2.5 km
  if (fromIsCar && (to.travelMode === 'WALKING' || to.travelMode === 'TRANSIT') && distanceKm > 2.5) {
    const finalMode = to.travelMode === 'TRANSIT' || distanceKm > 15 ? 'TRANSIT' : 'WALKING';
    return {
      primaryMode: 'DRIVING',
      finalMode,
      splitRatio: finalMode === 'TRANSIT' ? 0.78 : 0.86,
      label:
        finalMode === 'TRANSIT'
          ? 'Voiture → P+R → Transport en commun'
          : 'Voiture → Stationnement → À pied',
    };
  }

  // Case 2: Driving into a known pedestrian/congested landmark or explicit parking/P+R note
  if (resolvedMode === 'DRIVING' && mentionsParkingOrTransit && to.category !== 'hotel') {
    const useTransit = /\b(p\+r|métro|metro|tram|navette|bouchon|sans voiture|parc[- ]o[- ]bus)\b/i.test(toText);
    return {
      primaryMode: 'DRIVING',
      finalMode: useTransit ? 'TRANSIT' : 'WALKING',
      splitRatio: useTransit ? 0.8 : 0.88,
      label: useTransit
        ? 'Voiture → P+R (évite bouchons) → Transport'
        : 'Voiture → Stationnement → Fin à pied',
    };
  }

  return undefined;
}

export function isValidPoint(pt: {lat?: number; lng?: number} | null | undefined): pt is LatLngPoint {
  return Boolean(
    pt &&
      typeof pt.lat === 'number' &&
      typeof pt.lng === 'number' &&
      Number.isFinite(pt.lat) &&
      Number.isFinite(pt.lng),
  );
}

/**
 * Returns an ordered fallback chain of Google Routes API travel modes for a ground leg.
 *
 * Key anti-building-clipping strategy for 3D Photorealistic Tiles:
 * - Google's `WALKING` router frequently cuts through indoor university campuses, skybridges,
 *   and shopping malls, which drape awkwardly across 3D building roofs.
 * - For urban `WALKING` legs >= 0.12 km, we prefer `BICYCLING` (outdoor streets & paved paths,
 *   no indoor building passages) -> `DRIVING` (strictly public paved roads) -> `WALKING` fallback.
 * - For `HIKING` (mountain/park trails), `WALKING` stays primary so real trails are used.
 * - For long inter-city legs (> 120 km), `DRIVING` stays primary so highways are followed cleanly.
 */
export function getRouteFallbackModes(
  requestedMode: TravelMode,
  distanceKm: number,
): Array<'DRIVE' | 'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT'> {
  if (requestedMode === 'HIKING') {
    return distanceKm > 45 ? ['DRIVING', 'WALKING'] : ['WALKING', 'BICYCLING', 'DRIVING'];
  }
  if (requestedMode === 'WALKING') {
    if (distanceKm > 35) return ['DRIVING', 'TRANSIT', 'WALKING'];
    if (distanceKm >= 0.12) return ['BICYCLING', 'DRIVING', 'WALKING'];
    return ['WALKING', 'BICYCLING', 'DRIVING'];
  }
  if (requestedMode === 'BICYCLING') {
    return distanceKm > 450 ? ['DRIVING', 'BICYCLING', 'WALKING'] : ['BICYCLING', 'DRIVING', 'WALKING'];
  }
  if (requestedMode === 'TRANSIT') {
    return ['TRANSIT', 'DRIVING', 'BICYCLING', 'WALKING'];
  }
  // DRIVING (default)
  return ['DRIVING', 'BICYCLING', 'WALKING'];
}

/**
 * Validates that a candidate road/street route isn't an absurd one-way detour
 * compared to direct haversine distance (used when checking street-snapped alternatives for walks).
 */
export function isReasonableStreetDetour(
  routeDistanceMeters: number | undefined,
  directDistanceKm: number,
): boolean {
  if (typeof routeDistanceMeters !== 'number' || !Number.isFinite(routeDistanceMeters) || routeDistanceMeters <= 0) {
    return true;
  }
  if (directDistanceKm < 0.05) return true;
  const maxAllowedMeters = Math.max(directDistanceKm * 1000 * 2.6, 850);
  return routeDistanceMeters <= maxAllowedMeters;
}

/**
 * Finds the active lodging (`category === 'hotel'`) for a given trip day.
 * Priority: hotel scheduled on `dayNum` -> most recent hotel on an earlier day -> first hotel in the trip.
 */
export function findLodgingForDay(waypoints: Waypoint[], dayNum: number): Waypoint | null {
  const validHotels = (waypoints ?? []).filter(
    (w) => w && w.category === 'hotel' && isValidPoint(w),
  );
  if (validHotels.length === 0) return null;

  const sameDay = validHotels.filter((h) => h.dayNumber === dayNum);
  if (sameDay.length > 0) {
    return sortWaypointsChronologically(sameDay)[sameDay.length - 1];
  }

  const earlier = validHotels
    .filter((h) => h.dayNumber < dayNum)
    .sort((a, b) => b.dayNumber - a.dayNumber);
  if (earlier.length > 0) {
    return earlier[0];
  }

  return validHotels[0];
}

function makeLegKey(from: LatLngPoint, to: LatLngPoint, mode: TravelMode): string {
  return `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}:${mode}`;
}

/**
 * Builds day-by-day route legs for the entire trip with two critical guarantees:
 * 1. Every overnight day's route ends cleanly at that day's lodging (`category === 'hotel'`),
 *    automatically appending a return-to-lodging leg when the last activity isn't already the hotel.
 * 2. Inter-day road transitions (e.g., final day containing only a "Retour" stop back home) are
 *    connected to the previous day's last stop so no return leg is ever orphaned or skipped.
 */
export function buildTripDayRouteSpecs(
  waypoints: Waypoint[],
  options?: {departureOrigin?: DepartureOrigin | null},
): DayRouteSpec[] {
  const validWaypoints = (waypoints ?? []).filter((w) => w && isValidPoint(w));
  if (validWaypoints.length === 0) return [];

  const byDay = new Map<number, Waypoint[]>();
  for (const wp of validWaypoints) {
    const day = Number.isFinite(wp.dayNumber) && wp.dayNumber >= 1 ? wp.dayNumber : 1;
    const list = byDay.get(day) ?? [];
    list.push(wp);
    byDay.set(day, list);
  }

  const sortedDays = Array.from(byDay.entries()).sort((a, b) => a[0] - b[0]);
  const maxDayNum = sortedDays[sortedDays.length - 1][0];
  const origin = options?.departureOrigin;
  const originPt: LatLngPoint | null =
    origin && isValidPoint(origin) ? {lat: origin.lat, lng: origin.lng} : null;

  const specs: DayRouteSpec[] = [];
  let prevDayLastStop: Waypoint | null = null;

  for (const [dayNum, dayStops] of sortedDays) {
    const ordered = sortWaypointsChronologically(dayStops);
    const legs: DayRouteLegSpec[] = [];

    // If this day starts with a return/transfer leg (e.g. a 1-stop final day back to departureOrigin),
    // bridge it cleanly from the previous day's ending stop so the return road is drawn!
    if (prevDayLastStop && ordered.length > 0) {
      const firstOfDay = ordered[0];
      const bridgeDist = haversineKm(prevDayLastStop, firstOfDay);
      const isFinalReturnStop =
        dayNum === maxDayNum &&
        ((originPt !== null && haversineKm(firstOfDay, originPt) <= 25) ||
          /\b(retour|return|départ maison|back home)\b/i.test(firstOfDay.name));
      if (bridgeDist >= 0.15 && (ordered.length === 1 || isFinalReturnStop)) {
        const mode: TravelMode =
          firstOfDay.travelMode === 'FLIGHT'
            ? 'FLIGHT'
            : bridgeDist >= AUTO_FLIGHT_DISTANCE_KM
              ? 'FLIGHT'
              : firstOfDay.travelMode && firstOfDay.travelMode !== 'WALKING'
                ? firstOfDay.travelMode
                : bridgeDist > 15
                  ? 'DRIVING'
                  : firstOfDay.travelMode || 'DRIVING';
        legs.push({
          key: makeLegKey(prevDayLastStop, firstOfDay, mode),
          dayNumber: dayNum,
          from: prevDayLastStop,
          to: firstOfDay,
          mode,
          distanceKm: bridgeDist,
          isLongFlight: shouldUseFlightArc(mode, bridgeDist),
          isInterDayTransition: true,
        });
      }
    }

    for (let i = 0; i < ordered.length - 1; i++) {
      const from = ordered[i];
      const to = ordered[i + 1];
      const distKm = haversineKm(from, to);
      const rawMode = to.travelMode || from.travelMode || 'DRIVING';
      const mode: TravelMode =
        rawMode === 'FLIGHT'
          ? 'FLIGHT'
          : distKm >= AUTO_FLIGHT_DISTANCE_KM
            ? 'FLIGHT'
            : rawMode === 'WALKING' && distKm > 20
              ? 'DRIVING'
              : rawMode;
      const multimodalTransfer = detectMultimodalCarTransfer(from, to, mode, distKm);
      const effectiveMode: TravelMode = multimodalTransfer ? 'DRIVING' : mode;
      legs.push({
        key: makeLegKey(from, to, effectiveMode),
        dayNumber: dayNum,
        from,
        to,
        mode: effectiveMode,
        distanceKm: distKm,
        isLongFlight: shouldUseFlightArc(effectiveMode, distKm),
        ...(multimodalTransfer ? {multimodalTransfer} : {}),
      });
    }

    // Guarantee every overnight day ends at the lodging (hébergement)
    const lastStop = ordered[ordered.length - 1] ?? null;
    const lodging = findLodgingForDay(validWaypoints, dayNum);
    const isFinalReturnHomeDay =
      dayNum === maxDayNum &&
      Boolean(
        lastStop &&
          ((originPt !== null && haversineKm(lastStop, originPt) <= 25) ||
            /\b(retour|return|départ maison|back home)\b/i.test(lastStop.name) ||
            (originPt !== null && haversineKm(lastStop, originPt) >= 25)),
      );

    let effectiveEndStop: Waypoint | null = lastStop;
    let lodgingEnd: Waypoint | null = null;

    if (lodging && lastStop && !isFinalReturnHomeDay) {
      const distToLodging = haversineKm(lastStop, lodging);
      if (lastStop.id === lodging.id || distToLodging < 0.12) {
        lodgingEnd = lodging;
      } else {
        const returnMode: TravelMode =
          distToLodging >= AUTO_FLIGHT_DISTANCE_KM
            ? 'FLIGHT'
            : distToLodging > 2.2
              ? 'DRIVING'
              : 'WALKING';
        legs.push({
          key: makeLegKey(lastStop, lodging, returnMode),
          dayNumber: dayNum,
          from: lastStop,
          to: lodging,
          mode: returnMode,
          distanceKm: distToLodging,
          isLongFlight: shouldUseFlightArc(returnMode, distToLodging),
          isLodgingReturn: true,
        });
        lodgingEnd = lodging;
        effectiveEndStop = lodging;
      }
    }

    specs.push({
      dayNum,
      stops: ordered,
      lodgingEnd,
      legs,
    });
    prevDayLastStop = effectiveEndStop;
  }

  return specs;
}

/**
 * Computes BOTH the Outbound leg (Départ -> 1re étape) AND the Return leg (Dernière étape -> Départ)
 * so every trip with a departure origin gets a full road-following Aller & Retour (not just outbound!).
 * Uses AUTO_FLIGHT_DISTANCE_KM (1500 km) so regional road trips (e.g. Toronto ↔ Princeville ~650 km)
 * always route cleanly along real highways!
 */
export function buildOutboundAndReturnLegs(
  waypoints: Waypoint[],
  departureOrigin: DepartureOrigin | null | undefined,
): {outbound: TerminalRouteLeg | null; returnLeg: TerminalRouteLeg | null} {
  if (!departureOrigin || !isValidPoint(departureOrigin) || !Array.isArray(waypoints) || waypoints.length === 0) {
    return {outbound: null, returnLeg: null};
  }

  const validWaypoints = waypoints.filter((w) => w && isValidPoint(w));
  if (validWaypoints.length === 0) {
    return {outbound: null, returnLeg: null};
  }

  const ordered = sortTripWaypointsByDayAndTime(validWaypoints);
  const firstStop = ordered[0];
  const lastStop = ordered[ordered.length - 1];
  const originPt: LatLngPoint = {lat: departureOrigin.lat!, lng: departureOrigin.lng!};
  const originShort = departureOrigin.label.split(',')[0].trim() || 'Départ';

  let outbound: TerminalRouteLeg | null = null;
  const outDist = haversineKm(originPt, {lat: firstStop.lat, lng: firstStop.lng});
  if (outDist >= 1.5) {
    const isLongFlight = shouldUseFlightArc(firstStop.travelMode, outDist);
    const mode: TravelMode = isLongFlight
      ? 'FLIGHT'
      : firstStop.travelMode === 'TRANSIT'
        ? 'TRANSIT'
        : 'DRIVING';
    outbound = {
      id: 'outbound',
      label: `Aller · ${originShort} → ${firstStop.name}`,
      from: originPt,
      to: {lat: firstStop.lat, lng: firstStop.lng},
      fromLabel: departureOrigin.label,
      toLabel: firstStop.name,
      distanceKm: outDist,
      isLongFlight,
      travelMode: mode,
      cacheKey: `term-out:${originPt.lat.toFixed(4)},${originPt.lng.toFixed(4)}->${firstStop.lat.toFixed(4)},${firstStop.lng.toFixed(4)}:${mode}`,
    };
  }

  let returnLeg: TerminalRouteLeg | null = null;
  const retDist = haversineKm({lat: lastStop.lat, lng: lastStop.lng}, originPt);
  // Only add a separate terminal returnLeg if the last stop isn't already back home (< 12 km from origin)
  if (retDist >= 12) {
    const isLongFlight = shouldUseFlightArc(lastStop.travelMode, retDist);
    const mode: TravelMode = isLongFlight
      ? 'FLIGHT'
      : lastStop.travelMode === 'TRANSIT'
        ? 'TRANSIT'
        : 'DRIVING';
    returnLeg = {
      id: 'return',
      label: `Retour · ${lastStop.name} → ${originShort}`,
      from: {lat: lastStop.lat, lng: lastStop.lng},
      to: originPt,
      fromLabel: lastStop.name,
      toLabel: departureOrigin.label,
      distanceKm: retDist,
      isLongFlight,
      travelMode: mode,
      cacheKey: `term-ret:${lastStop.lat.toFixed(4)},${lastStop.lng.toFixed(4)}->${originPt.lat.toFixed(4)},${originPt.lng.toFixed(4)}:${mode}`,
    };
  }

  return {outbound, returnLeg};
}
