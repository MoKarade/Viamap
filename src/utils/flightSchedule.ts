import type {Expense, LatLngPoint, TravelMode, Trip, Waypoint} from '../types/travel';
import {
  formatDurationMin,
  normalizeTimeHHMM,
  sortWaypointsChronologically,
  timeToMinutes,
} from './tripSchedule';

export interface FlightTransportSearchOption {
  id: string;
  mode: 'FLIGHT' | 'TRANSIT' | 'DRIVING';
  carrier: string;
  serviceNumber: string;
  origin: string;
  destination: string;
  departDate: string;
  departTime: string;
  arriveTime: string;
  returnDate?: string;
  returnDepartTime?: string;
  returnArriveTime?: string;
  durationLabel: string;
  durationMin: number;
  stopsCount: number;
  stopsLabel: string;
  priceCad: number;
  checkInBufferMin: number;
  arrivalBufferMin: number;
  notes?: string;
  multimodalNote?: string;
  bookingUrl?: string;
  recommended?: boolean;
}

export interface AirportBufferPlan {
  checkInBufferMin: number;
  arrivalBufferMin: number;
  airportTransferMin: number;
  checkInTime?: string;
  readyAtDestinationTime?: string;
  summaryFr: string;
}

export function minutesToHHMM(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Computes realistic airport check-in, security, baggage/customs, and transfer buffers
 * based on travel mode and distance.
 */
export function computeAirportBuffers(params: {
  distanceKm: number;
  mode: TravelMode;
  departTime?: string;
  arriveTime?: string;
}): AirportBufferPlan {
  const {distanceKm, mode, departTime, arriveTime} = params;
  const isIntlFlight = mode === 'FLIGHT' && distanceKm >= 1200;

  let checkInBufferMin = 0;
  let arrivalBufferMin = 10;
  let airportTransferMin = 10;

  if (mode === 'FLIGHT') {
    checkInBufferMin = isIntlFlight ? 150 : 90;
    arrivalBufferMin = isIntlFlight ? 50 : 25;
    airportTransferMin = 35;
  } else if (mode === 'TRANSIT') {
    checkInBufferMin = distanceKm > 120 ? 30 : 12;
    arrivalBufferMin = 15;
    airportTransferMin = 15;
  } else if (mode === 'DRIVING') {
    checkInBufferMin = 10;
    arrivalBufferMin = 15; // parking / P+R
    airportTransferMin = 10;
  }

  const depMins = timeToMinutes(departTime);
  const arrMins = timeToMinutes(arriveTime);

  const checkInTime =
    depMins !== null && checkInBufferMin > 0
      ? minutesToHHMM(depMins - checkInBufferMin)
      : undefined;
  const readyAtDestinationTime =
    arrMins !== null
      ? minutesToHHMM(arrMins + arrivalBufferMin + airportTransferMin)
      : undefined;

  const parts: string[] = [];
  if (mode === 'FLIGHT') {
    parts.push(
      checkInTime
        ? `Enregistrement/sécurité à ${checkInTime} (-${formatDurationMin(checkInBufferMin)})`
        : `Prévoir -${formatDurationMin(checkInBufferMin)} avant le décollage`,
    );
    parts.push(
      readyAtDestinationTime
        ? `Douanes/bagages + transfert (~${arrivalBufferMin + airportTransferMin} min) · Libre dès ${readyAtDestinationTime}`
        : `Douanes/bagages + transfert (~${arrivalBufferMin + airportTransferMin} min)`,
    );
  } else if (mode === 'TRANSIT') {
    parts.push(
      checkInTime
        ? `Embarquement à ${checkInTime} (-${checkInBufferMin} min)`
        : `Arriver ${checkInBufferMin} min avant le départ`,
    );
    if (readyAtDestinationTime) {
      parts.push(`Sortie gare/transfert · Libre dès ${readyAtDestinationTime}`);
    }
  } else {
    parts.push(`Stationnement / P+R inclus (~${arrivalBufferMin} min)`);
  }

  return {
    checkInBufferMin,
    arrivalBufferMin,
    airportTransferMin,
    checkInTime,
    readyAtDestinationTime,
    summaryFr: parts.join(' · '),
  };
}

/**
 * Extracts a realistic check-in/buffer summary badge for any flight or long-haul transport waypoint.
 */
export function buildFlightStopBufferLabel(wp: Pick<Waypoint, 'category' | 'travelMode' | 'startTime' | 'notes'>): string | null {
  if (wp.category !== 'flight' && wp.travelMode !== 'FLIGHT') return null;
  if (wp.notes && /enregistrement|check-?in|sécurité|douanes/i.test(wp.notes)) {
    const match = wp.notes.match(/(Enregistrement[^·\n]*(?:·[^·\n]*)?)/i);
    if (match?.[1]) return match[1].trim();
  }
  const buffers = computeAirportBuffers({
    distanceKm: 2500,
    mode: 'FLIGHT',
    departTime: wp.startTime,
  });
  return buffers.checkInTime
    ? `Check-in ${buffers.checkInTime} (-2h30) · Douanes/transfert +1h25`
    : 'Prévoir -2h30 enregistrement · +1h25 bagages & transfert';
}

export interface ApplyFlightScheduleResult {
  startDate: string;
  endDate: string;
  waypoints: Waypoint[];
  expenses: Expense[];
  shiftedCount: number;
  summaryText: string;
}

/**
 * Applies a selected AI flight/transport option onto an existing trip:
 * - Adapts trip startDate / endDate when changed
 * - Updates or inserts the outbound & return flight/transport stops with check-in & arrival buffers
 * - Shifts Day 1 subsequent activities forward so nothing collides with landing + customs + transfer
 * - Updates the trip's transport budget line in $ CAD
 */
export function applySelectedFlightToSchedule(params: {
  trip: Trip;
  waypoints: Waypoint[];
  expenses: Expense[];
  option: FlightTransportSearchOption;
  legScope?: 'roundtrip' | 'outbound' | 'return';
  destinationCoords?: LatLngPoint | null;
  originCoords?: LatLngPoint | null;
}): ApplyFlightScheduleResult {
  const {
    trip,
    waypoints,
    expenses,
    option,
    legScope = 'roundtrip',
    destinationCoords,
    originCoords,
  } = params;

  const isIsoDate = (d?: string): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const nextStartDate =
    legScope !== 'return' && isIsoDate(option.departDate) ? option.departDate : trip.startDate;
  const nextEndDate =
    legScope !== 'outbound' && isIsoDate(option.returnDate) ? option.returnDate : trip.endDate;

  const depTime = normalizeTimeHHMM(option.departTime) || '09:00';
  const arrTime = normalizeTimeHHMM(option.arriveTime) || '15:30';
  const retDepTime = normalizeTimeHHMM(option.returnDepartTime) || '14:00';
  const retArrTime = normalizeTimeHHMM(option.returnArriveTime) || '19:30';

  const checkInMin = Math.max(0, Math.round(option.checkInBufferMin ?? (option.mode === 'FLIGHT' ? 150 : 30)));
  const arrBufMin = Math.max(0, Math.round(option.arrivalBufferMin ?? (option.mode === 'FLIGHT' ? 45 : 15)));
  const transferMin = option.mode === 'FLIGHT' ? 35 : 15;

  const depMins = timeToMinutes(depTime) ?? 540;
  const arrMins = timeToMinutes(arrTime) ?? 930;
  const checkInClock = checkInMin > 0 ? minutesToHHMM(depMins - checkInMin) : null;
  const readyMins = arrMins + arrBufMin + transferMin;
  const readyClock = minutesToHHMM(readyMins);

  const outboundNotes = [
    `${option.carrier} ${option.serviceNumber} (${option.stopsLabel})`,
    `Départ ${depTime} → Arrivée ${arrTime} (${option.durationLabel})`,
    checkInClock
      ? `Enregistrement à ${checkInClock} (-${formatDurationMin(checkInMin)}) · Bagages/douanes + transfert (+${arrBufMin + transferMin} min, libre dès ${readyClock})`
      : `Transfert arrivée (+${arrBufMin + transferMin} min, libre dès ${readyClock})`,
    `${Math.round(option.priceCad)} $ CAD`,
    option.multimodalNote ? `Accès centre : ${option.multimodalNote}` : '',
    option.notes || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const nextWaypoints = waypoints.map((w) => ({...w}));
  const fallbackCoords: LatLngPoint = destinationCoords ??
    (nextWaypoints[0] ? {lat: nextWaypoints[0].lat, lng: nextWaypoints[0].lng} : {lat: 45.5017, lng: -73.5673});

  const wpCategory = option.mode === 'FLIGHT' ? 'flight' : 'transport';
  const wpMode: TravelMode = option.mode;
  const shortDest = option.destination.split(',')[0].trim() || trip.destination.split(',')[0].trim();
  const shortOrig = option.origin.split(',')[0].trim() || 'Départ';

  let shiftedCount = 0;

  if (legScope === 'roundtrip' || legScope === 'outbound') {
    const existingIdx = nextWaypoints.findIndex(
      (w) =>
        w.dayNumber === 1 &&
        (w.category === 'flight' ||
          w.travelMode === 'FLIGHT' ||
          (w.category === 'transport' && /vol|avion|train|aller|aéroport|gare/i.test(w.name))),
    );

    const outboundTitle =
      option.mode === 'FLIGHT'
        ? `Vol aller ${option.carrier} ${option.serviceNumber} → ${shortDest}`
        : `Aller ${option.carrier} ${option.serviceNumber} → ${shortDest}`;

    if (existingIdx >= 0) {
      nextWaypoints[existingIdx] = {
        ...nextWaypoints[existingIdx],
        name: outboundTitle,
        category: wpCategory,
        travelMode: wpMode,
        startTime: depTime,
        durationMin: Math.max(30, option.durationMin + checkInMin + arrBufMin),
        notes: outboundNotes,
      };
    } else {
      nextWaypoints.unshift({
        id: `wp-flight-out-${Date.now().toString(36)}`,
        ownerId: trip.ownerId,
        tripId: trip.id,
        name: outboundTitle,
        address: option.destination,
        lat: fallbackCoords.lat,
        lng: fallbackCoords.lng,
        dayNumber: 1,
        category: wpCategory,
        travelMode: wpMode,
        startTime: depTime,
        durationMin: Math.max(30, option.durationMin + checkInMin + arrBufMin),
        notes: outboundNotes,
      });
    }

    // Shift subsequent Day 1 stops if they collide with landing + customs/baggage + transfer
    // Only apply same-day shift when arrival is on the same calendar day (arrMins >= depMins or early morning arrival)
    const day1Other = sortWaypointsChronologically(
      nextWaypoints.filter(
        (w) =>
          w.dayNumber === 1 &&
          w.category !== 'flight' &&
          !(w.category === 'transport' && w.name === outboundTitle),
      ),
    );

    // If overnight flight lands early morning (e.g. dep 21:00 -> arr 08:30), readyMins is 09:50!
    const effectiveReadyMins = arrMins < depMins ? arrMins + arrBufMin + transferMin : readyMins;
    let cursorMin = Math.min(21 * 60 + 30, effectiveReadyMins);

    for (const stop of day1Other) {
      const stMins = timeToMinutes(stop.startTime);
      if (stMins === null || stMins < cursorMin) {
        const clamped = Math.min(22 * 60 + 15, cursorMin);
        stop.startTime = minutesToHHMM(clamped);
        shiftedCount += 1;
        cursorMin = clamped + Math.min(150, Math.max(45, stop.durationMin || 75)) + 20;
      } else {
        cursorMin = stMins + Math.min(150, Math.max(45, stop.durationMin || 75)) + 20;
      }
    }
  }

  if ((legScope === 'roundtrip' || legScope === 'return') && (option.returnDepartTime || legScope === 'return')) {
    const maxDay = Math.max(
      1,
      nextWaypoints.reduce((m, w) => Math.max(m, w.dayNumber || 1), 1),
    );
    const retDepMins = timeToMinutes(retDepTime) ?? 840;
    const retCheckInClock = checkInMin > 0 ? minutesToHHMM(retDepMins - checkInMin) : null;
    const retNotes = [
      `${option.carrier} ${option.serviceNumber} (${option.stopsLabel})`,
      `Départ retour ${retDepTime} → Arrivée ${retArrTime} (${option.durationLabel})`,
      retCheckInClock
        ? `Enregistrement/aéroport dès ${retCheckInClock} (-${formatDurationMin(checkInMin)})`
        : `Prévoir -${formatDurationMin(checkInMin)} avant le départ`,
    ]
      .filter(Boolean)
      .join(' · ');

    const returnTitle =
      option.mode === 'FLIGHT'
        ? `Vol retour ${option.carrier} ${option.serviceNumber} → ${shortOrig}`
        : `Retour ${option.carrier} ${option.serviceNumber} → ${shortOrig}`;

    const existingRetIdx = nextWaypoints.findIndex(
      (w) =>
        w.dayNumber === maxDay &&
        (w.category === 'flight' ||
          w.travelMode === 'FLIGHT' ||
          /\b(retour|return)\b/i.test(w.name)),
    );

    const returnCoords = originCoords ?? fallbackCoords;
    if (existingRetIdx >= 0) {
      nextWaypoints[existingRetIdx] = {
        ...nextWaypoints[existingRetIdx],
        name: returnTitle,
        category: wpCategory,
        travelMode: wpMode,
        startTime: retDepTime,
        durationMin: Math.max(30, option.durationMin + checkInMin),
        notes: retNotes,
      };
    } else {
      nextWaypoints.push({
        id: `wp-flight-ret-${Date.now().toString(36)}`,
        ownerId: trip.ownerId,
        tripId: trip.id,
        name: returnTitle,
        address: option.origin,
        lat: returnCoords.lat,
        lng: returnCoords.lng,
        dayNumber: maxDay,
        category: wpCategory,
        travelMode: wpMode,
        startTime: retDepTime,
        durationMin: Math.max(30, option.durationMin + checkInMin),
        notes: retNotes,
      });
    }
  }

  // Sort cleanly by day and time
  const sortedFinal = [...nextWaypoints].sort((a, b) => {
    if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
    const ma = timeToMinutes(a.startTime) ?? 9999;
    const mb = timeToMinutes(b.startTime) ?? 9999;
    return ma - mb;
  });

  // Update or add transport expense in $ CAD
  const nextExpenses = expenses.map((e) => ({...e}));
  if (Number.isFinite(option.priceCad) && option.priceCad > 0) {
    const existingExpIdx = nextExpenses.findIndex(
      (e) =>
        e.category === 'transport' &&
        /vol|avion|train|billet|aller|retour|transport/i.test(e.title),
    );
    const expTitle = `${option.mode === 'FLIGHT' ? 'Vol' : 'Transport'} ${option.carrier} ${option.serviceNumber}`;
    if (existingExpIdx >= 0) {
      nextExpenses[existingExpIdx] = {
        ...nextExpenses[existingExpIdx],
        title: expTitle,
        amount: Math.round(option.priceCad),
        currency: 'CAD',
        date: nextStartDate,
      };
    } else {
      nextExpenses.push({
        id: `exp-flight-${Date.now().toString(36)}`,
        ownerId: trip.ownerId,
        tripId: trip.id,
        title: expTitle,
        category: 'transport',
        amount: Math.round(option.priceCad),
        currency: 'CAD',
        date: nextStartDate,
      });
    }
  }

  const summaryParts = [
    `${option.carrier} ${option.serviceNumber} appliqué (${Math.round(option.priceCad)} $ CAD)`,
    checkInClock ? `check-in ${checkInClock}` : '',
    shiftedCount > 0 ? `${shiftedCount} étape${shiftedCount > 1 ? 's' : ''} du Jour 1 décalée${shiftedCount > 1 ? 's' : ''}` : '',
  ].filter(Boolean);

  return {
    startDate: nextStartDate,
    endDate: nextEndDate,
    waypoints: sortedFinal,
    expenses: nextExpenses,
    shiftedCount,
    summaryText: summaryParts.join(' · '),
  };
}
