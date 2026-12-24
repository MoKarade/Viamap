import type {LatLngPoint, TravelMode, Waypoint} from '../types/travel';

export const TRAVEL_MODE_FR: Record<TravelMode, string> = {
  HIKING: 'Rando',
  WALKING: 'À pied',
  BICYCLING: 'Vélo',
  DRIVING: 'Voiture',
  TRANSIT: 'Transports',
  FLIGHT: 'Vol',
};

export interface TripPreset {
  id: string;
  label: string;
  title: string;
  destination: string;
  days: number;
  budgetTarget: number;
  currency: string;
  center: LatLngPoint;
}

export const TRIP_PRESETS: TripPreset[] = [
  {
    id: 'chamonix',
    label: 'Chamonix',
    title: 'Escapade à Chamonix',
    destination: 'Chamonix-Mont-Blanc, France',
    days: 3,
    budgetTarget: 1350,
    currency: 'CAD',
    center: {lat: 45.9237, lng: 6.8694},
  },
  {
    id: 'lisbon',
    label: 'Lisbonne',
    title: 'Séjour à Lisbonne',
    destination: 'Lisbonne, Portugal',
    days: 7,
    budgetTarget: 1800,
    currency: 'CAD',
    center: {lat: 38.7223, lng: -9.1393},
  },
  {
    id: 'kyoto',
    label: 'Kyoto',
    title: 'Découverte de Kyoto',
    destination: 'Kyoto, Japon',
    days: 14,
    budgetTarget: 3900,
    currency: 'CAD',
    center: {lat: 35.0116, lng: 135.7681},
  },
];

export const DURATION_OPTIONS = [
  {days: 3, label: '3 jours'},
  {days: 7, label: '7 jours'},
  {days: 14, label: '14 jours'},
] as const;

const MONTHS_SHORT_FR = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

const WEEKDAYS_SHORT_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

function parseIsoDateUtc(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month, day));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function addDaysToIso(startIso: string, offsetDays: number): string {
  const base = parseIsoDateUtc(startIso) ?? new Date();
  const next = new Date(base.getTime() + Math.round(offsetDays) * 86400000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTripDurationDays(startDate: string, endDate: string): number {
  const s = parseIsoDateUtc(startDate);
  const e = parseIsoDateUtc(endDate);
  if (!s || !e) return 1;
  const diff = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
  return Math.max(1, Math.min(365, diff));
}

export function formatTripDateRangeFr(startDate: string, endDate: string): string {
  const s = parseIsoDateUtc(startDate);
  const e = parseIsoDateUtc(endDate);
  if (!s) return startDate;
  if (!e || s.getTime() >= e.getTime()) {
    return `${s.getUTCDate()} ${MONTHS_SHORT_FR[s.getUTCMonth()]}`;
  }
  const sameMonth =
    s.getUTCFullYear() === e.getUTCFullYear() && s.getUTCMonth() === e.getUTCMonth();
  if (sameMonth) {
    return `${s.getUTCDate()}–${e.getUTCDate()} ${MONTHS_SHORT_FR[s.getUTCMonth()]}`;
  }
  return `${s.getUTCDate()} ${MONTHS_SHORT_FR[s.getUTCMonth()]} – ${e.getUTCDate()} ${MONTHS_SHORT_FR[e.getUTCMonth()]}`;
}

export function formatDayDateFr(startDate: string, dayNumber: number): string | null {
  const s = parseIsoDateUtc(startDate);
  if (!s) return null;
  const offset = Math.max(0, Math.round(dayNumber) - 1);
  const d = new Date(s.getTime() + offset * 86400000);
  return `${WEEKDAYS_SHORT_FR[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS_SHORT_FR[d.getUTCMonth()]}`;
}

export interface DayGroup {
  dayNumber: number;
  dateLabel: string | null;
  waypoints: Waypoint[];
}

export function groupWaypointsByDay(waypoints: Waypoint[], startDate: string): DayGroup[] {
  const map = new Map<number, Waypoint[]>();
  for (const wp of waypoints) {
    const day = Math.max(1, Math.min(365, Math.round(wp.dayNumber || 1)));
    const list = map.get(day);
    if (list) {
      list.push(wp);
    } else {
      map.set(day, [wp]);
    }
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([dayNumber, items]) => {
      const sorted = items
        .map((wp, idx) => {
          const m = wp.startTime ? /^(\d{1,2})[:hH](\d{2})/.exec(wp.startTime.trim()) : null;
          const mins = m ? Number(m[1]) * 60 + Number(m[2]) : null;
          return {wp, idx, mins};
        })
        .sort((a, b) => {
          if (a.mins !== null && b.mins !== null) {
            if (a.mins !== b.mins) return a.mins - b.mins;
            return a.idx - b.idx;
          }
          if (a.mins !== null) return -1;
          if (b.mins !== null) return 1;
          return a.idx - b.idx;
        })
        .map((item) => item.wp);
      return {
        dayNumber,
        dateLabel: formatDayDateFr(startDate, dayNumber),
        waypoints: sorted,
      };
    });
}

export function getTravelModeLabelFr(mode: TravelMode): string {
  return TRAVEL_MODE_FR[mode] ?? mode;
}

const COUNTRY_NAME_FR_MAP: Record<string, string> = {
  usa: 'États-Unis',
  'u.s.a.': 'États-Unis',
  'united states': 'États-Unis',
  'united states of america': 'États-Unis',
  'etats-unis': 'États-Unis',
  'états-unis': 'États-Unis',
  canada: 'Canada',
  quebec: 'Canada',
  québec: 'Canada',
  ontario: 'Canada',
  qc: 'Canada',
  on: 'Canada',
  bc: 'Canada',
  ab: 'Canada',
  france: 'France',
  portugal: 'Portugal',
  spain: 'Espagne',
  espagne: 'Espagne',
  italy: 'Italie',
  italie: 'Italie',
  japan: 'Japon',
  japon: 'Japon',
  uk: 'Royaume-Uni',
  'united kingdom': 'Royaume-Uni',
  'royaume-uni': 'Royaume-Uni',
  england: 'Royaume-Uni',
  germany: 'Allemagne',
  allemagne: 'Allemagne',
  switzerland: 'Suisse',
  suisse: 'Suisse',
  greece: 'Grèce',
  grèce: 'Grèce',
  mexico: 'Mexique',
  mexique: 'Mexique',
  morocco: 'Maroc',
  maroc: 'Maroc',
  iceland: 'Islande',
  islande: 'Islande',
  norway: 'Norvège',
  norvège: 'Norvège',
  thailand: 'Thaïlande',
  thaïlande: 'Thaïlande',
  peru: 'Pérou',
  pérou: 'Pérou',
  brazil: 'Brésil',
  brésil: 'Brésil',
  australia: 'Australie',
  australie: 'Australie',
  'south korea': 'Corée du Sud',
  'corée du sud': 'Corée du Sud',
  netherlands: 'Pays-Bas',
  'pays-bas': 'Pays-Bas',
  belgium: 'Belgique',
  belgique: 'Belgique',
  ireland: 'Irlande',
  irlande: 'Irlande',
  croatia: 'Croatie',
  croatie: 'Croatie',
  austria: 'Autriche',
  autriche: 'Autriche',
  'costa rica': 'Costa Rica',
  colombia: 'Colombie',
  colombie: 'Colombie',
  argentina: 'Argentine',
  argentine: 'Argentine',
  vietnam: 'Vietnam',
  indonesia: 'Indonésie',
  indonésie: 'Indonésie',
  turkey: 'Turquie',
  turquie: 'Turquie',
  egypt: 'Égypte',
  égypte: 'Égypte',
};

const CITY_TO_COUNTRY_FR: Record<string, string> = {
  toronto: 'Canada',
  montreal: 'Canada',
  montréal: 'Canada',
  quebec: 'Canada',
  québec: 'Canada',
  vancouver: 'Canada',
  ottawa: 'Canada',
  calgary: 'Canada',
  banff: 'Canada',
  princeville: 'Canada',
  lisbonne: 'Portugal',
  lisbon: 'Portugal',
  porto: 'Portugal',
  faro: 'Portugal',
  paris: 'France',
  chamonix: 'France',
  'chamonix-mont-blanc': 'France',
  lyon: 'France',
  nice: 'France',
  marseille: 'France',
  bordeaux: 'France',
  tokyo: 'Japon',
  kyoto: 'Japon',
  osaka: 'Japon',
  rome: 'Italie',
  roma: 'Italie',
  florence: 'Italie',
  venise: 'Italie',
  milan: 'Italie',
  barcelone: 'Espagne',
  barcelona: 'Espagne',
  madrid: 'Espagne',
  seville: 'Espagne',
  séville: 'Espagne',
  londres: 'Royaume-Uni',
  london: 'Royaume-Uni',
  'new york': 'États-Unis',
  nyc: 'États-Unis',
  miami: 'États-Unis',
  boston: 'États-Unis',
  chicago: 'États-Unis',
  'los angeles': 'États-Unis',
  'san francisco': 'États-Unis',
  amsterdam: 'Pays-Bas',
  berlin: 'Allemagne',
  munich: 'Allemagne',
  zurich: 'Suisse',
  genève: 'Suisse',
  geneva: 'Suisse',
  athènes: 'Grèce',
  athens: 'Grèce',
  santorin: 'Grèce',
  reykjavik: 'Islande',
  marrakech: 'Maroc',
  cancun: 'Mexique',
  cancún: 'Mexique',
  bali: 'Indonésie',
  seoul: 'Corée du Sud',
  séoul: 'Corée du Sud',
  bangkok: 'Thaïlande',
};

const US_STATE_CODES = new Set([
  'ny', 'ca', 'fl', 'tx', 'ma', 'il', 'wa', 'co', 'nv', 'az', 'ut', 'or', 'pa', 'ga', 'nc', 'tn', 'la', 'hi', 'ak', 'vt', 'me', 'nh',
]);

/**
 * Extracts a clean French destination country name from a place string
 * (e.g. "Lisbonne, Portugal" -> "Portugal", "Toronto, ON, Canada" -> "Canada", "Kyoto" -> "Japon").
 */
export function extractCountryFromDestination(destination: string): string {
  const clean = destination.trim();
  if (!clean) return 'Voyage';

  const parts = clean
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  // Check from rightmost segment to leftmost for a recognized country or state/province
  for (let i = parts.length - 1; i >= 0; i--) {
    const seg = parts[i];
    const lower = seg.toLowerCase();
    if (COUNTRY_NAME_FR_MAP[lower]) return COUNTRY_NAME_FR_MAP[lower];
    if (US_STATE_CODES.has(lower)) return 'États-Unis';
    // Strip postal code tokens if present (e.g. "ON M5V 2T6")
    const firstWord = lower.split(/\s+/)[0];
    if (COUNTRY_NAME_FR_MAP[firstWord]) return COUNTRY_NAME_FR_MAP[firstWord];
    if (US_STATE_CODES.has(firstWord)) return 'États-Unis';
  }

  // Check known cities on the first segment
  const firstLower = (parts[0] || clean).toLowerCase();
  if (CITY_TO_COUNTRY_FR[firstLower]) return CITY_TO_COUNTRY_FR[firstLower];
  for (const [city, country] of Object.entries(CITY_TO_COUNTRY_FR)) {
    if (firstLower.includes(city)) return country;
  }

  // Fallback to rightmost comma-separated segment (typically the country)
  return parts[parts.length - 1] || clean;
}

/**
 * Returns the meteorological season label in French for an ISO date (YYYY-MM-DD).
 */
export function getSeasonLabelFr(startDate?: string): string {
  if (!startDate) return '';
  const d = parseIsoDateUtc(startDate);
  if (!d) return '';
  const month = d.getUTCMonth() + 1;
  if (month >= 3 && month <= 5) return 'Printemps';
  if (month >= 6 && month <= 8) return 'Été';
  if (month >= 9 && month <= 11) return 'Automne';
  return 'Hiver';
}

/**
 * Formats a standardized trip display title as "<Pays> · <Dates>"
 * (e.g. "Portugal · 12–18 juil. 2026" or "Canada · 15–17 juil. 2026").
 */
export function formatTripDisplayTitle(
  destination: string,
  startDate?: string,
  endDate?: string,
): string {
  const country = extractCountryFromDestination(destination);
  const s = startDate ? parseIsoDateUtc(startDate) : null;
  if (!s) return country;
  const e = endDate ? parseIsoDateUtc(endDate) : null;
  const year = s.getUTCFullYear();
  const range = formatTripDateRangeFr(startDate!, endDate && e ? endDate : startDate!);
  return `${country} · ${range} ${year}`;
}

export function buildQuickTripPayload(input: {
  destination: string;
  title?: string;
  startDate: string;
  durationDays: number;
  endDateOverride?: string;
  budgetTarget?: number;
  budgetCurrency?: string;
}): {
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  budgetCurrency: string;
  budgetTarget: number;
} | null {
  const cleanDest = input.destination.trim();
  if (!cleanDest) return null;
  const days = Math.max(1, Math.min(365, Math.round(input.durationDays || 3)));
  const startDate = input.startDate || new Date().toISOString().slice(0, 10);
  const endDate =
    input.endDateOverride && input.endDateOverride >= startDate
      ? input.endDateOverride
      : addDaysToIso(startDate, days - 1);
  const cleanTitle = input.title?.trim() || formatTripDisplayTitle(cleanDest, startDate, endDate);
  const budgetTarget = Math.max(0, Math.round(Number(input.budgetTarget) || 0));
  const budgetCurrency = (input.budgetCurrency || 'CAD').trim() || 'CAD';

  return {
    title: cleanTitle,
    destination: cleanDest,
    startDate,
    endDate,
    budgetCurrency,
    budgetTarget,
  };
}
