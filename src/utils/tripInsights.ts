import type {LatLngPoint, TravelMode, WaypointCategory} from '../types/travel';

export interface TripChecklistItem {
  id: string;
  label: string;
  group: 'booking' | 'packing';
  done: boolean;
}

export interface TripCountdownResult {
  label: string;
  tone: 'blue' | 'green' | 'amber' | 'neutral';
}

export interface TripReadinessCheck {
  key: 'stops' | 'budget' | 'checklist' | 'offline';
  label: string;
  done: boolean;
}

export interface TripReadinessResult {
  percent: number;
  completedChecks: number;
  totalChecks: number;
  checks: TripReadinessCheck[];
  nextHint: string;
}

export interface DailyBudgetStats {
  perDaySpent: number;
  perDayRemaining: number | null;
  remaining: number;
  percentUsed: number;
  overBudget: boolean;
}

const TRAVEL_MODE_CYCLE: TravelMode[] = [
  'WALKING',
  'HIKING',
  'TRANSIT',
  'DRIVING',
  'BICYCLING',
  'FLIGHT',
];

export function nextTravelMode(current: TravelMode): TravelMode {
  const idx = TRAVEL_MODE_CYCLE.indexOf(current);
  if (idx === -1) return 'WALKING';
  return TRAVEL_MODE_CYCLE[(idx + 1) % TRAVEL_MODE_CYCLE.length];
}

export function getWaypointCategoryLabelFr(category: WaypointCategory): string {
  switch (category) {
    case 'hike':
      return 'Rando';
    case 'sight':
      return 'Lieu';
    case 'hotel':
      return 'Hôtel';
    case 'restaurant':
      return 'Resto';
    case 'transport':
      return 'Transport';
    case 'flight':
      return 'Vol';
    default:
      return 'Étape';
  }
}

export function defaultModeForCategory(category: WaypointCategory): TravelMode {
  switch (category) {
    case 'hike':
      return 'HIKING';
    case 'flight':
      return 'FLIGHT';
    case 'transport':
      return 'TRANSIT';
    case 'hotel':
    case 'restaurant':
    case 'sight':
    default:
      return 'WALKING';
  }
}

function parseIsoDayUtc(iso: string): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return Date.UTC(y, m - 1, d);
}

export function computeTripCountdown(
  startDate: string,
  endDate: string,
  nowIso: string = new Date().toISOString().slice(0, 10),
): TripCountdownResult {
  const startMs = parseIsoDayUtc(startDate);
  const endMs = parseIsoDayUtc(endDate) ?? startMs;
  const nowMs = parseIsoDayUtc(nowIso);

  if (startMs === null || nowMs === null) {
    return {label: 'Dates libres', tone: 'neutral'};
  }

  const diffStartDays = Math.round((startMs - nowMs) / 86400000);
  const diffEndDays = endMs !== null ? Math.round((endMs - nowMs) / 86400000) : diffStartDays;

  if (diffStartDays > 1) {
    return {label: `J-${diffStartDays}`, tone: 'blue'};
  }
  if (diffStartDays === 1) {
    return {label: 'Demain', tone: 'amber'};
  }
  if (diffStartDays === 0) {
    return {label: "Départ aujourd'hui", tone: 'green'};
  }
  if (diffEndDays >= 0) {
    const dayIndex = Math.abs(diffStartDays) + 1;
    return {label: `En cours · J${dayIndex}`, tone: 'green'};
  }
  return {label: 'Passé', tone: 'neutral'};
}

export function computeTripReadiness(params: {
  waypointsCount: number;
  coveredDays: number;
  totalDays: number;
  expensesCount: number;
  checklistDone: number;
  checklistTotal: number;
  isCached: boolean;
}): TripReadinessResult {
  const hasStops = params.waypointsCount >= Math.max(2, Math.min(3, params.totalDays));
  const hasBudget = params.expensesCount > 0;
  const hasChecklist =
    params.checklistTotal > 0 && params.checklistDone >= Math.ceil(params.checklistTotal * 0.5);
  const hasOffline = params.isCached;

  const checks: TripReadinessCheck[] = [
    {key: 'stops', label: 'Itinéraire', done: hasStops},
    {key: 'budget', label: 'Budget', done: hasBudget},
    {key: 'checklist', label: 'Prépa', done: hasChecklist},
    {key: 'offline', label: 'Hors-ligne', done: hasOffline},
  ];

  const completedChecks = checks.filter((c) => c.done).length;
  const percent = Math.round((completedChecks / checks.length) * 100);

  let nextHint = 'Voyage prêt pour le départ.';
  if (!hasStops) {
    nextHint = 'Ajoutez vos étapes ou lancez le Programme IA.';
  } else if (!hasBudget) {
    nextHint = 'Estimez vos coûts vols, hôtels & repas.';
  } else if (!hasChecklist) {
    nextHint = 'Validez vos réservations clés dans Prépa.';
  } else if (!hasOffline) {
    nextHint = 'Sauvegardez le pack hors-ligne avant départ.';
  }

  return {
    percent,
    completedChecks,
    totalChecks: checks.length,
    checks,
    nextHint,
  };
}

export function computeLegDistanceKm(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistanceShort(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return '0 m';
  if (km < 1) {
    return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  }
  if (km < 20) {
    return `${km.toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(km)} km`;
}

export function computeDayTotalDistanceKm(points: LatLngPoint[]): number {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += computeLegDistanceKm(points[i], points[i + 1]);
  }
  return Math.round(total * 10) / 10;
}

export function computePointsCentroid(
  points: LatLngPoint[],
): {center: LatLngPoint; zoom: number} | null {
  const valid = points.filter(
    (p) =>
      typeof p?.lat === 'number' &&
      typeof p?.lng === 'number' &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng),
  );
  if (valid.length === 0) return null;
  if (valid.length === 1) {
    return {center: {lat: valid[0].lat, lng: valid[0].lng}, zoom: 13};
  }
  let minLat = valid[0].lat;
  let maxLat = valid[0].lat;
  let minLng = valid[0].lng;
  let maxLng = valid[0].lng;
  for (const p of valid) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const span = Math.max(maxLat - minLat, maxLng - minLng);
  let zoom = 13;
  if (span > 15) zoom = 5;
  else if (span > 5) zoom = 7;
  else if (span > 1.5) zoom = 9;
  else if (span > 0.35) zoom = 10;
  else if (span > 0.12) zoom = 11;
  else if (span > 0.04) zoom = 12;

  return {
    center: {
      lat: (minLat + maxLat) / 2,
      lng: (minLng + maxLng) / 2,
    },
    zoom,
  };
}

export function computeDailyBudgetStats(
  totalSpent: number,
  target: number,
  durationDays: number,
): DailyBudgetStats {
  const safeDays = Math.max(1, Math.round(durationDays || 1));
  const safeSpent = Math.max(0, Number(totalSpent) || 0);
  const safeTarget = Math.max(0, Number(target) || 0);
  const remaining = safeTarget - safeSpent;
  const perDaySpent = safeSpent / safeDays;
  const perDayRemaining = safeTarget > 0 ? remaining / safeDays : null;
  const percentUsed = safeTarget > 0 ? Math.min(100, Math.round((safeSpent / safeTarget) * 100)) : 0;

  return {
    perDaySpent,
    perDayRemaining,
    remaining,
    percentUsed,
    overBudget: safeTarget > 0 && safeSpent > safeTarget,
  };
}

export function buildDefaultTripChecklist(destination: string): TripChecklistItem[] {
  const destShort = destination.split(',')[0]?.trim() || 'la destination';
  return [
    {
      id: 'chk_transport',
      label: `Réserver vol / train vers ${destShort}`,
      group: 'booking',
      done: false,
    },
    {
      id: 'chk_lodging',
      label: 'Confirmer hébergement & heure de check-in',
      group: 'booking',
      done: false,
    },
    {
      id: 'chk_local_pass',
      label: 'Vérifier pass transports locaux & billets clés',
      group: 'booking',
      done: false,
    },
    {
      id: 'chk_docs',
      label: 'Pièce d’identité, cartes bancaires & assurance',
      group: 'packing',
      done: false,
    },
    {
      id: 'chk_power',
      label: 'Batterie externe, chargeurs & adaptateur',
      group: 'packing',
      done: false,
    },
    {
      id: 'chk_weather',
      label: 'Tenue adaptée météo & chaussures confortables',
      group: 'packing',
      done: false,
    },
  ];
}
