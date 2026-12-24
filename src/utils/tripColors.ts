import type {LatLngPoint, Trip, Waypoint} from '../types/travel';

export interface TripColorTheme {
  id: string;
  labelFr: string;
  /** Primary color for dark theme / 3D Earth map */
  primaryDark: string;
  /** Primary color for light theme / 2D light map */
  primaryLight: string;
  /** Soft translucent surface tint */
  softBg: string;
  /** High-contrast distinct day colors for dark / 3D Earth map */
  dayColorsDark: string[];
  /** High-contrast distinct day colors for light theme */
  dayColorsLight: string[];
}

export const TRIP_COLOR_PALETTE: TripColorTheme[] = [
  {
    id: 'ocean',
    labelFr: 'Bleu océan',
    primaryDark: '#60A5FA',
    primaryLight: '#1D4ED8',
    softBg: 'rgba(96, 165, 250, 0.14)',
    dayColorsDark: ['#60A5FA', '#34D399', '#C084FC', '#FBBF24', '#FB7185', '#22D3EE'],
    dayColorsLight: ['#1D4ED8', '#047857', '#7E22CE', '#B45309', '#BE123C', '#0E7490'],
  },
  {
    id: 'emerald',
    labelFr: 'Émeraude',
    primaryDark: '#34D399',
    primaryLight: '#047857',
    softBg: 'rgba(52, 211, 153, 0.14)',
    dayColorsDark: ['#34D399', '#FBBF24', '#38BDF8', '#F472B6', '#A3E635', '#A78BFA'],
    dayColorsLight: ['#047857', '#B45309', '#0369A1', '#BE185D', '#4D7C0F', '#6D28D9'],
  },
  {
    id: 'amethyst',
    labelFr: 'Améthyste',
    primaryDark: '#C084FC',
    primaryLight: '#7E22CE',
    softBg: 'rgba(192, 132, 252, 0.14)',
    dayColorsDark: ['#C084FC', '#FB923C', '#2DD4BF', '#60A5FA', '#FB7185', '#FDE047'],
    dayColorsLight: ['#7E22CE', '#C2410C', '#0F766E', '#1D4ED8', '#BE123C', '#A16207'],
  },
  {
    id: 'amber',
    labelFr: 'Ambre doré',
    primaryDark: '#FBBF24',
    primaryLight: '#B45309',
    softBg: 'rgba(251, 191, 36, 0.14)',
    dayColorsDark: ['#FBBF24', '#38BDF8', '#FB7185', '#34D399', '#A78BFA', '#FB923C'],
    dayColorsLight: ['#B45309', '#0369A1', '#BE123C', '#047857', '#6D28D9', '#C2410C'],
  },
  {
    id: 'coral',
    labelFr: 'Corail',
    primaryDark: '#FB7185',
    primaryLight: '#BE123C',
    softBg: 'rgba(251, 113, 133, 0.14)',
    dayColorsDark: ['#FB7185', '#22D3EE', '#FBBF24', '#818CF8', '#4ADE80', '#E879F9'],
    dayColorsLight: ['#BE123C', '#0E7490', '#B45309', '#4338CA', '#15803D', '#A21CAF'],
  },
  {
    id: 'cyan',
    labelFr: 'Turquoise',
    primaryDark: '#22D3EE',
    primaryLight: '#0E7490',
    softBg: 'rgba(34, 211, 238, 0.14)',
    dayColorsDark: ['#22D3EE', '#A78BFA', '#4ADE80', '#FB923C', '#F472B6', '#60A5FA'],
    dayColorsLight: ['#0E7490', '#6D28D9', '#15803D', '#C2410C', '#BE185D', '#1D4ED8'],
  },
  {
    id: 'tangerine',
    labelFr: 'Tangerine',
    primaryDark: '#FB923C',
    primaryLight: '#C2410C',
    softBg: 'rgba(251, 146, 60, 0.14)',
    dayColorsDark: ['#FB923C', '#60A5FA', '#E879F9', '#2DD4BF', '#FDE047', '#F87171'],
    dayColorsLight: ['#C2410C', '#1D4ED8', '#A21CAF', '#0F766E', '#A16207', '#B91C1C'],
  },
  {
    id: 'indigo',
    labelFr: 'Indigo',
    primaryDark: '#818CF8',
    primaryLight: '#4338CA',
    softBg: 'rgba(129, 140, 248, 0.14)',
    dayColorsDark: ['#818CF8', '#4ADE80', '#FB7185', '#22D3EE', '#FBBF24', '#C084FC'],
    dayColorsLight: ['#4338CA', '#15803D', '#BE123C', '#0E7490', '#B45309', '#7E22CE'],
  },
];

function hashStringToIndex(value: string, modulo: number): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % modulo;
}

/**
 * Resolves a deterministic, collision-minimized color theme for a trip.
 * Uses the trip's position in the user's trip list so consecutive trips always get distinct colors.
 */
export function getTripColorTheme(
  tripId: string | null | undefined,
  allTrips: Array<{id: string}> = [],
): TripColorTheme {
  if (!tripId) return TRIP_COLOR_PALETTE[0];
  const idx = allTrips.findIndex((t) => t.id === tripId);
  if (idx >= 0) {
    return TRIP_COLOR_PALETTE[idx % TRIP_COLOR_PALETTE.length];
  }
  return TRIP_COLOR_PALETTE[hashStringToIndex(tripId, TRIP_COLOR_PALETTE.length)];
}

export function getTripPrimaryColor(
  tripId: string | null | undefined,
  allTrips: Array<{id: string}> = [],
  theme: 'dark' | 'light' = 'dark',
): string {
  const palette = getTripColorTheme(tripId, allTrips);
  return theme === 'light' ? palette.primaryLight : palette.primaryDark;
}

export function getTripDayColor(
  tripId: string | null | undefined,
  allTrips: Array<{id: string}> = [],
  dayNumber: number,
  theme: 'dark' | 'light' = 'dark',
): string {
  const palette = getTripColorTheme(tripId, allTrips);
  const safeDayIdx = Math.max(0, Math.floor(dayNumber) - 1);
  const list = theme === 'light' ? palette.dayColorsLight : palette.dayColorsDark;
  return list[safeDayIdx % list.length];
}

export interface TripMapPinItem {
  trip: Trip;
  position: LatLngPoint;
  color: string;
  isActive: boolean;
  stopCount: number;
}

/**
 * Computes a clean centroid / anchor point for a trip from its waypoints or cached coordinates.
 */
export function computeTripAnchorPoint(
  waypoints: Waypoint[] | undefined,
  fallback?: LatLngPoint | null,
): LatLngPoint | null {
  const valid = (waypoints ?? []).filter(
    (w) =>
      w &&
      typeof w.lat === 'number' &&
      typeof w.lng === 'number' &&
      Number.isFinite(w.lat) &&
      Number.isFinite(w.lng),
  );
  if (valid.length > 0) {
    // Prefer hotel or first destination stop if trip spans huge distances, otherwise centroid of core stops
    const hotel = valid.find((w) => w.category === 'hotel');
    if (hotel) {
      return {lat: hotel.lat, lng: hotel.lng};
    }
    const lat = valid.reduce((sum, w) => sum + w.lat, 0) / valid.length;
    const lng = valid.reduce((sum, w) => sum + w.lng, 0) / valid.length;
    return {lat, lng};
  }
  if (
    fallback &&
    typeof fallback.lat === 'number' &&
    typeof fallback.lng === 'number' &&
    Number.isFinite(fallback.lat) &&
    Number.isFinite(fallback.lng)
  ) {
    return fallback;
  }
  return null;
}
