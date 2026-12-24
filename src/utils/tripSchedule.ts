import type {TravelMode, Trip, Waypoint, WaypointCategory} from '../types/travel';
import {computeLegDistanceKm} from './tripInsights';
import {addDaysToIso} from './tripPlanner';

/**
 * Normalizes a time string (e.g. "9:30", "09h30", "14:05") into strict "HH:MM" 24h format.
 */
export function normalizeTimeHHMM(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const m = /(\d{1,2})\s*[:hH]\s*(\d{2})/.exec(raw.trim());
  if (!m) return undefined;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return undefined;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function timeToMinutes(hhmm?: string): number | null {
  const norm = normalizeTimeHHMM(hhmm);
  if (!norm) return null;
  const [h, m] = norm.split(':').map(Number);
  return h * 60 + m;
}

export function formatDurationMin(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  if (safe < 60) return `${safe} min`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/**
 * Estimates realistic multimodal travel time in minutes for a leg distance.
 */
export function estimateLegTravelMinutes(distanceKm: number, mode: TravelMode): number {
  const km = Math.max(0, Number(distanceKm) || 0);
  if (km <= 0.05) return 2;

  switch (mode) {
    case 'WALKING':
      return Math.max(2, Math.round((km / 4.5) * 60));
    case 'HIKING':
      return Math.max(5, Math.round((km / 3.5) * 60));
    case 'BICYCLING':
      return Math.max(3, Math.round((km / 16) * 60));
    case 'TRANSIT':
      // City/regional rail average including boarding wait
      return Math.max(8, Math.round((km / 42) * 60 + 6));
    case 'DRIVING':
      return Math.max(4, Math.round((km / (km > 30 ? 75 : 42)) * 60));
    case 'FLIGHT':
      // Flight cruise speed + airport boarding/taxi buffer
      return Math.max(60, Math.round((km / 760) * 60 + 55));
    default:
      return Math.max(3, Math.round((km / 5) * 60));
  }
}

/**
 * Sorts waypoints chronologically by `startTime` ascending.
 * Stops without a `startTime` remain after timed stops in their original order.
 */
export function sortWaypointsChronologically<T extends Pick<Waypoint, 'startTime'>>(
  waypoints: T[],
): T[] {
  return waypoints
    .map((wp, idx) => ({
      wp,
      idx,
      mins: timeToMinutes(wp.startTime),
    }))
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
}

export function computeDayScheduleSummary(
  dayWaypoints: Array<Pick<Waypoint, 'lat' | 'lng' | 'travelMode'>>,
): {totalKm: number; totalTravelMin: number} {
  if (dayWaypoints.length < 2) return {totalKm: 0, totalTravelMin: 0};
  let totalKm = 0;
  let totalTravelMin = 0;
  for (let i = 0; i < dayWaypoints.length - 1; i++) {
    const a = dayWaypoints[i];
    const b = dayWaypoints[i + 1];
    const legKm = computeLegDistanceKm({lat: a.lat, lng: a.lng}, {lat: b.lat, lng: b.lng});
    totalKm += legKm;
    totalTravelMin += estimateLegTravelMinutes(legKm, b.travelMode || a.travelMode || 'WALKING');
  }
  return {
    totalKm: Math.round(totalKm * 10) / 10,
    totalTravelMin: Math.round(totalTravelMin),
  };
}

const CITY_TO_IATA_OR_HUB: Array<[RegExp, string]> = [
  [/\b(montr[ée]al|dorval|trudeau|laval|longueuil|sherbrooke|drummondville|trois[- ]rivi[èe]res|princeville|victoriaville)\b/i, 'YUL'],
  [/\b(qu[ée]bec\s*city|ville\s+de\s+qu[ée]bec|l[ée]vis|jean[- ]lesage)\b/i, 'YQB'],
  [/\b(toronto|pearson|mississauga)\b/i, 'YYZ'],
  [/\b(ottawa|gatineau)\b/i, 'YOW'],
  [/\b(vancouver)\b/i, 'YVR'],
  [/\b(calgary|banff|canmore)\b/i, 'YYC'],
  [/\b(halifax)\b/i, 'YHZ'],
  [/\b(lisbonne|lisboa|lisbon|humberto\s+delgado)\b/i, 'LIS'],
  [/\b(porto|francisco\s+s[áa]\s+carneiro)\b/i, 'OPO'],
  [/\b(paris|roissy|charles[- ]de[- ]gaulle|orly)\b/i, 'PAR'],
  [/\b(lyon)\b/i, 'LYS'],
  [/\b(nice|c[ôo]te\s+d['’]azur)\b/i, 'NCE'],
  [/\b(marseille)\b/i, 'MRS'],
  [/\b(bordeaux)\b/i, 'BOD'],
  [/\b(gen[èe]ve|geneva|chamonix)\b/i, 'GVA'],
  [/\b(zurich|z[üu]rich)\b/i, 'ZRH'],
  [/\b(londres|london|heathrow|gatwick)\b/i, 'LON'],
  [/\b(tokyo|narita|haneda)\b/i, 'TYO'],
  [/\b(kyoto|osaka|kansai)\b/i, 'KIX'],
  [/\b(new\s+york|manhattan|brooklyn)\b/i, 'NYC'],
  [/\b(miami)\b/i, 'MIA'],
  [/\b(los\s+angeles)\b/i, 'LAX'],
  [/\b(san\s+francisco)\b/i, 'SFO'],
  [/\b(barcelone|barcelona)\b/i, 'BCN'],
  [/\b(madrid)\b/i, 'MAD'],
  [/\b(rome|roma|fiumicino)\b/i, 'ROM'],
  [/\b(milan|milano)\b/i, 'MIL'],
  [/\b(venise|venice)\b/i, 'VCE'],
  [/\b(amsterdam|schiphol)\b/i, 'AMS'],
  [/\b(ath[èe]nes|athens)\b/i, 'ATH'],
  [/\b(reykjav[íi]k|keflav[íi]k|islande|iceland)\b/i, 'KEF'],
  [/\b(canc[úu]n)\b/i, 'CUN'],
  [/\b(dublin)\b/i, 'DUB'],
  [/\b(bruxelles|brussels)\b/i, 'BRU'],
];

/**
 * Extracts a clean airport IATA code or city name suitable for Google Flights `?q=` search
 * from arbitrary user labels, street addresses, or terminal descriptions.
 */
export function extractFlightPlaceQuery(rawLabel: string, fallback = 'YUL'): string {
  const raw = (rawLabel || '').trim();
  if (!raw) return fallback;

  // 1. Explicit 3-letter IATA code in parentheses e.g. "Montréal (YUL)" or "Lisbonne (LIS)"
  const parenIata = /\(([A-Z]{3})\)/.exec(raw);
  if (parenIata) return parenIata[1];

  // 2. Standalone 3-letter uppercase IATA code
  if (/^[A-Z]{3}$/.test(raw)) return raw;

  // 3. Known city / airport / regional hub match (handles street addresses in Québec, Lisbon T1, Chamonix->GVA, etc.)
  for (const [pattern, iata] of CITY_TO_IATA_OR_HUB) {
    if (pattern.test(raw)) return iata;
  }

  // 4. Clean street numbers, postal codes, terminal/business prefixes to keep a crisp city name
  const cleaned = raw
    .split(/[—–|]/)[0]
    .replace(/\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/gi, '') // Canadian postal codes
    .replace(/\b\d{4,5}-\d{3,4}\b/g, '') // PT/US zip+4
    .replace(/\b\d{5}\b/g, '') // 5-digit postal codes
    .replace(
      /\b(a[ée]roport\s+(international\s+)?(de|d['’])?|aeroporto\s+(de|da)?|airport|international|terminal\s*\w*|zona\s+no\s+schengen|vol\s+(aller|retour))\b/gi,
      '',
    )
    .trim();

  const segments = cleaned
    .split(',')
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 2 &&
        !/^\d+/.test(s) &&
        !/\b(rue|bd|boul|boulevard|ave|avenue|chemin|rang|street|road|suite|app|division|portfolio)\b/i.test(
          s,
        ),
    );

  const candidate = (segments[0] || cleaned.split(',')[0] || fallback)
    .replace(/\s+/g, ' ')
    .trim();
  return candidate || fallback;
}

/**
 * Builds an official, working Google Flights search URL in CAD for air legs.
 * Uses Google Flights' canonical natural-language query (`Flights to DEST from ORIGIN on YYYY-MM-DD...`)
 * with clean IATA/city names and `%20` encoding so Google Flights always opens with prefilled results.
 */
export function buildGoogleFlightsUrl(
  fromLabel: string,
  toLabel: string,
  departDate?: string,
  returnDate?: string,
): string {
  const origin = extractFlightPlaceQuery(fromLabel, 'YUL');
  const destination = extractFlightPlaceQuery(toLabel, 'PAR');

  const parts = [`Flights to ${destination} from ${origin}`];
  const hasDepart = Boolean(departDate && /^\d{4}-\d{2}-\d{2}$/.test(departDate));
  const hasReturn = Boolean(
    returnDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(returnDate) &&
      (!hasDepart || returnDate >= departDate!),
  );

  if (hasDepart) {
    parts.push(`on ${departDate}`);
    if (hasReturn) {
      parts.push(`through ${returnDate}`);
    } else {
      parts.push('one way');
    }
  }

  return `https://www.google.com/travel/flights?q=${encodeURIComponent(parts.join(' '))}&curr=CAD&hl=fr`;
}

function mapGroundModeToGoogleMaps(mode: TravelMode | undefined, distanceKm?: number): 'driving' | 'transit' | 'bicycling' | 'walking' {
  if (mode === 'DRIVING') return 'driving';
  if (mode === 'TRANSIT') return 'transit';
  if (mode === 'BICYCLING') return 'bicycling';
  // Guardrail: never open a 20km+ highway/intercity leg in walking mode!
  if (typeof distanceKm === 'number' && Number.isFinite(distanceKm) && distanceKm > 15) {
    return 'driving';
  }
  return 'walking';
}

/**
 * Builds an official Google Maps Directions multi-stop deep link for a day's waypoints,
 * accurately matching the dominant ground travel mode (or Google Flights if air-only).
 */
export function buildGoogleMapsDayUrl(
  dayWaypoints: Array<Pick<Waypoint, 'name' | 'lat' | 'lng' | 'travelMode'>>,
  options?: {departDate?: string},
): string | null {
  if (!dayWaypoints || dayWaypoints.length === 0) return null;

  const formatPoint = (wp: Pick<Waypoint, 'name' | 'lat' | 'lng'>): string => {
    if (
      typeof wp.lat === 'number' &&
      typeof wp.lng === 'number' &&
      Number.isFinite(wp.lat) &&
      Number.isFinite(wp.lng)
    ) {
      return `${wp.lat.toFixed(5)},${wp.lng.toFixed(5)}`;
    }
    return wp.name.trim();
  };

  if (dayWaypoints.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${dayWaypoints[0].name} ${formatPoint(dayWaypoints[0])}`,
    )}`;
  }

  // If the day has a mix of flights and ground stops, keep ground legs coherent for Google Maps Directions
  const nonFlightStops = dayWaypoints.filter((w) => w.travelMode !== 'FLIGHT');
  const activeStops = nonFlightStops.length >= 2 ? nonFlightStops : dayWaypoints;

  // Check if all consecutive legs are flights or transcontinental (>= 1500 km)
  let maxLegKm = 0;
  let allFlightOrFar = true;
  const modeWeights: Record<'driving' | 'transit' | 'bicycling' | 'walking', number> = {
    driving: 0,
    transit: 0,
    bicycling: 0,
    walking: 0,
  };

  for (let i = 0; i < activeStops.length - 1; i++) {
    const a = activeStops[i];
    const b = activeStops[i + 1];
    const legKm =
      typeof a.lat === 'number' &&
      typeof a.lng === 'number' &&
      typeof b.lat === 'number' &&
      typeof b.lng === 'number'
        ? computeLegDistanceKm({lat: a.lat, lng: a.lng}, {lat: b.lat, lng: b.lng})
        : 0;
    if (legKm > maxLegKm) maxLegKm = legKm;
    const rawMode = b.travelMode || a.travelMode || 'WALKING';
    const isFlightLeg = rawMode === 'FLIGHT' || legKm >= 1500;
    if (!isFlightLeg) {
      allFlightOrFar = false;
      const mapped = mapGroundModeToGoogleMaps(rawMode, legKm);
      modeWeights[mapped] += Math.max(0.5, legKm);
    }
  }

  if (allFlightOrFar || maxLegKm >= 1500) {
    return buildGoogleFlightsUrl(
      activeStops[0].name,
      activeStops[activeStops.length - 1].name,
      options?.departDate,
    );
  }

  const origin = formatPoint(activeStops[0]);
  const destination = formatPoint(activeStops[activeStops.length - 1]);
  const middle = activeStops.slice(1, -1).slice(0, 8).map(formatPoint);

  const gmapsMode = (Object.entries(modeWeights).sort((a, b) => b[1] - a[1])[0]?.[0] ||
    'walking') as 'driving' | 'transit' | 'bicycling' | 'walking';

  const params = new URLSearchParams({
    api: '1',
    origin,
    destination,
    travelmode: gmapsMode,
  });
  if (middle.length > 0) {
    params.set('waypoints', middle.join('|'));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/**
 * Builds an exact official Google Maps URL for a specific place/destination.
 */
export function buildGoogleMapsPlaceUrl(place: {
  name: string;
  lat?: number;
  lng?: number;
  placeId?: string;
}): string {
  const params = new URLSearchParams({api: '1'});
  const hasCoords =
    typeof place.lat === 'number' &&
    typeof place.lng === 'number' &&
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lng);
  const cleanName = place.name.trim();
  if (place.placeId?.trim()) {
    params.set('query', cleanName || (hasCoords ? `${place.lat!.toFixed(5)},${place.lng!.toFixed(5)}` : 'Destination'));
    params.set('query_place_id', place.placeId.trim());
  } else if (hasCoords) {
    params.set('query', cleanName ? `${cleanName} ${place.lat!.toFixed(5)},${place.lng!.toFixed(5)}` : `${place.lat!.toFixed(5)},${place.lng!.toFixed(5)}`);
  } else {
    params.set('query', cleanName || 'Destination');
  }
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

/**
 * Builds an exact official Google Maps Directions URL between two consecutive stops
 * (or Google Flights when the leg is a flight or >= 1500 km).
 */
export function buildGoogleMapsLegDirectionsUrl(
  from: {name: string; lat?: number; lng?: number; placeId?: string},
  to: {name: string; lat?: number; lng?: number; placeId?: string},
  mode: TravelMode = 'WALKING',
  options?: {departDate?: string; returnDate?: string},
): string {
  const hasBothCoords =
    typeof from.lat === 'number' &&
    typeof from.lng === 'number' &&
    Number.isFinite(from.lat) &&
    Number.isFinite(from.lng) &&
    typeof to.lat === 'number' &&
    typeof to.lng === 'number' &&
    Number.isFinite(to.lat) &&
    Number.isFinite(to.lng);

  const distKm = hasBothCoords
    ? computeLegDistanceKm({lat: from.lat!, lng: from.lng!}, {lat: to.lat!, lng: to.lng!})
    : undefined;

  if (mode === 'FLIGHT' || (typeof distKm === 'number' && distKm >= 1500)) {
    return buildGoogleFlightsUrl(from.name, to.name, options?.departDate, options?.returnDate);
  }

  const fmt = (pt: {name: string; lat?: number; lng?: number}) =>
    typeof pt.lat === 'number' &&
    typeof pt.lng === 'number' &&
    Number.isFinite(pt.lat) &&
    Number.isFinite(pt.lng)
      ? `${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}`
      : pt.name.trim();

  const gmapsMode = mapGroundModeToGoogleMaps(mode, distKm);

  const params = new URLSearchParams({
    api: '1',
    origin: fmt(from),
    destination: fmt(to),
    travelmode: gmapsMode,
  });
  if (from.placeId?.trim()) params.set('origin_place_id', from.placeId.trim());
  if (to.placeId?.trim()) params.set('destination_place_id', to.placeId.trim());
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/**
 * Builds a direct external hotel/stay price-check & booking link on Google Travel Hotels.
 */
export function buildHotelBookingUrl(
  placeName: string,
  destination?: string,
  startDate?: string,
  endDate?: string,
): string {
  const queryParts = [placeName.trim()];
  if (destination?.trim() && !placeName.toLowerCase().includes(destination.split(',')[0].trim().toLowerCase())) {
    queryParts.push(destination.split(',')[0].trim());
  }
  const q = queryParts.filter(Boolean).join(' ');
  const params = new URLSearchParams({q});
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    params.set('checkin', startDate);
  }
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    params.set('checkout', endDate);
  }
  return `https://www.google.com/travel/hotels?${params.toString()}`;
}

/**
 * Builds a guaranteed-valid Airbnb search URL using Airbnb's official geocoder query endpoint
 * (`/s/homes?query=...`) with CAD currency, dates, and optional max price.
 * Airbnb automatically redirects `/s/homes?query=<location>` to the exact resolved destination page
 * without failing on French accents, slashes, or neighborhood strings.
 */
export function buildAirbnbSearchUrl(
  destination: string,
  options?: {
    neighborhood?: string;
    checkIn?: string;
    checkOut?: string;
    maxPriceCad?: number;
  },
): string {
  const cleanSegment = (raw: string): string =>
    raw
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[\/|•·]/g, ' ')
      .replace(/[^\p{L}\p{N}\s,'-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const rawDest = cleanSegment(destination || 'Destination');
  const destParts = rawDest
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const cleanHood = options?.neighborhood ? cleanSegment(options.neighborhood) : '';
  const safeHood =
    cleanHood &&
    cleanHood.length <= 36 &&
    !rawDest.toLowerCase().includes(cleanHood.toLowerCase()) &&
    !/^(centre|downtown|ville|quartier)$/i.test(cleanHood)
      ? cleanHood
      : '';

  const locationQuery = (safeHood ? [safeHood, ...destParts] : destParts).join(', ') || 'Destination';

  const params = new URLSearchParams({
    query: locationQuery,
    currency: 'CAD',
  });
  if (options?.checkIn && /^\d{4}-\d{2}-\d{2}$/.test(options.checkIn)) {
    params.set('checkin', options.checkIn);
  }
  if (options?.checkOut && /^\d{4}-\d{2}-\d{2}$/.test(options.checkOut)) {
    params.set('checkout', options.checkOut);
  }
  if (typeof options?.maxPriceCad === 'number' && Number.isFinite(options.maxPriceCad) && options.maxPriceCad > 0) {
    params.set('price_max', String(Math.round(options.maxPriceCad)));
  }

  return `https://www.airbnb.ca/s/homes?${params.toString()}`;
}

const PLACEHOLDER_AIRBNB_IDS = new Set([
  '12345',
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '00000000',
  '99999999',
  '11111111',
]);

/**
 * Resolves the best real clickable URL for a lodging option:
 * - Preserves real direct Airbnb `/rooms/<id>` listings (blocking obvious placeholder IDs).
 * - Preserves valid direct hotel/platform URLs.
 * - Falls back to Airbnb's official `/s/homes?query=...` geocoder URL (guaranteed 200 OK).
 */
export function resolveRealLodgingUrl(
  item: {
    name?: string;
    platform?: string;
    url?: string;
    neighborhood?: string;
    pricePerNightCad?: number;
  },
  destination: string,
  checkIn?: string,
  checkOut?: string,
): {url: string; isDirectListing: boolean; platformLabel: string} {
  const rawUrl = item.url?.trim() || '';
  const validIn = checkIn && /^\d{4}-\d{2}-\d{2}$/.test(checkIn) ? checkIn : undefined;
  const validOut = checkOut && /^\d{4}-\d{2}-\d{2}$/.test(checkOut) ? checkOut : undefined;

  // 1. Direct real Airbnb room listing URL (e.g. https://www.airbnb.ca/rooms/53124901)
  const roomMatch = rawUrl.match(/^https?:\/\/(?:www\.)?airbnb\.[a-z.]+\/rooms\/(\d+)/i);
  if (roomMatch && roomMatch[1].length >= 6 && !PLACEHOLDER_AIRBNB_IDS.has(roomMatch[1])) {
    try {
      const parsed = new URL(rawUrl);
      if (!parsed.searchParams.has('currency')) parsed.searchParams.set('currency', 'CAD');
      if (validIn && !parsed.searchParams.has('check_in')) parsed.searchParams.set('check_in', validIn);
      if (validOut && !parsed.searchParams.has('check_out')) parsed.searchParams.set('check_out', validOut);
      return {
        url: parsed.toString(),
        isDirectListing: true,
        platformLabel: 'Annonce Airbnb',
      };
    } catch {
      return {url: rawUrl, isDirectListing: true, platformLabel: 'Annonce Airbnb'};
    }
  }

  // 2. Direct real Booking.com / Vrbo / Expedia / official hotel page (exclude any generic/broken Airbnb URL)
  const isAnyAirbnbUrl = /^https?:\/\/(?:www\.)?airbnb\.[a-z.]+/i.test(rawUrl);
  if (/^https?:\/\//i.test(rawUrl) && !isAnyAirbnbUrl) {
    const platLower = (item.platform || '').toLowerCase();
    const label = platLower.includes('booking')
      ? 'Booking.com'
      : platLower.includes('vrbo')
        ? 'Vrbo'
        : platLower.includes('expedia')
          ? 'Expedia'
          : platLower.includes('airbnb')
            ? 'Airbnb'
            : item.platform || 'Voir l’offre';
    return {
      url: rawUrl,
      isDirectListing: true,
      platformLabel: label,
    };
  }

  // 3. Fallback by platform
  const platLower = (item.platform || '').toLowerCase();
  if (platLower.includes('booking')) {
    const bookingParams = new URLSearchParams({
      ss: [item.name, destination.split(',')[0]].filter(Boolean).join(' ').trim() || destination,
      selected_currency: 'CAD',
    });
    if (validIn) bookingParams.set('checkin', validIn);
    if (validOut) bookingParams.set('checkout', validOut);
    return {
      url: `https://www.booking.com/searchresults.fr.html?${bookingParams.toString()}`,
      isDirectListing: false,
      platformLabel: 'Booking.com',
    };
  }

  if (platLower.includes('vrbo')) {
    const vrboParams = new URLSearchParams({
      destination: [item.neighborhood, destination].filter(Boolean).join(', '),
      currency: 'CAD',
    });
    if (validIn) vrboParams.set('startDate', validIn);
    if (validOut) vrboParams.set('endDate', validOut);
    return {
      url: `https://www.vrbo.com/fr-ca/search?${vrboParams.toString()}`,
      isDirectListing: false,
      platformLabel: 'Vrbo',
    };
  }

  if (platLower.includes('expedia')) {
    const expediaParams = new URLSearchParams({
      destination: [item.name, destination.split(',')[0]].filter(Boolean).join(' ').trim() || destination,
      currency: 'CAD',
    });
    if (validIn) expediaParams.set('startDate', validIn);
    if (validOut) expediaParams.set('endDate', validOut);
    return {
      url: `https://www.expedia.ca/Hotel-Search?${expediaParams.toString()}`,
      isDirectListing: false,
      platformLabel: 'Expedia',
    };
  }

  // Default / Airbnb clean location-based search URL
  return {
    url: buildAirbnbSearchUrl(destination, {
      neighborhood: item.neighborhood,
      checkIn: validIn,
      checkOut: validOut,
      maxPriceCad:
        typeof item.pricePerNightCad === 'number' && item.pricePerNightCad > 0
          ? Math.round(item.pricePerNightCad * 1.25)
          : undefined,
    }),
    isDirectListing: false,
    platformLabel: 'Airbnb',
  };
}

export interface LodgingPlatformLink {
  id: 'airbnb' | 'booking' | 'vrbo' | 'expedia' | 'google_hotels';
  label: string;
  url: string;
}

/**
 * Builds direct multi-platform availability search URLs (Airbnb, Booking.com, Vrbo, Expedia, Google Hotels)
 * with CAD currency and optional travel dates.
 */
export function buildLodgingPlatformUrls(
  destination: string,
  checkIn?: string,
  checkOut?: string,
  placeName?: string,
): LodgingPlatformLink[] {
  const cleanDest = destination.trim() || 'Destination';
  const query = placeName?.trim() ? `${placeName.trim()} ${cleanDest.split(',')[0].trim()}` : cleanDest;
  const validIn = checkIn && /^\d{4}-\d{2}-\d{2}$/.test(checkIn) ? checkIn : undefined;
  const validOut = checkOut && /^\d{4}-\d{2}-\d{2}$/.test(checkOut) ? checkOut : undefined;

  const bookingParams = new URLSearchParams({ss: query, selected_currency: 'CAD'});
  if (validIn) bookingParams.set('checkin', validIn);
  if (validOut) bookingParams.set('checkout', validOut);

  const vrboParams = new URLSearchParams({destination: cleanDest, currency: 'CAD'});
  if (validIn) vrboParams.set('startDate', validIn);
  if (validOut) vrboParams.set('endDate', validOut);

  const expediaParams = new URLSearchParams({destination: query, currency: 'CAD'});
  if (validIn) expediaParams.set('startDate', validIn);
  if (validOut) expediaParams.set('endDate', validOut);

  return [
    {
      id: 'airbnb',
      label: 'Airbnb',
      url: buildAirbnbSearchUrl(cleanDest, {checkIn: validIn, checkOut: validOut}),
    },
    {
      id: 'booking',
      label: 'Booking.com',
      url: `https://www.booking.com/searchresults.fr.html?${bookingParams.toString()}`,
    },
    {
      id: 'vrbo',
      label: 'Vrbo',
      url: `https://www.vrbo.com/fr-ca/search?${vrboParams.toString()}`,
    },
    {
      id: 'expedia',
      label: 'Expedia',
      url: `https://www.expedia.ca/Hotel-Search?${expediaParams.toString()}`,
    },
    {
      id: 'google_hotels',
      label: 'Google Hôtels',
      url: buildHotelBookingUrl(placeName?.trim() || cleanDest, placeName ? cleanDest : undefined, validIn, validOut),
    },
  ];
}

/**
 * Maps an extracted Gmail booking date onto the exact trip dayNumber (1..durationDays).
 */
export function computeBookingTripDay(
  bookingDate: string | undefined,
  tripStartDate: string | undefined,
  tripDurationDays: number,
): number {
  const maxDay = Math.max(1, Math.min(365, Math.round(tripDurationDays || 1)));
  if (!bookingDate || !tripStartDate) return 1;
  const mBook = /^(\d{4})-(\d{2})-(\d{2})/.exec(bookingDate.trim());
  const mStart = /^(\d{4})-(\d{2})-(\d{2})/.exec(tripStartDate.trim());
  if (!mBook || !mStart) return 1;

  const bookMs = Date.UTC(Number(mBook[1]), Number(mBook[2]) - 1, Number(mBook[3]));
  const startMs = Date.UTC(Number(mStart[1]), Number(mStart[2]) - 1, Number(mStart[3]));
  const diffDays = Math.round((bookMs - startMs) / 86400000) + 1;
  if (!Number.isFinite(diffDays) || diffDays < 1) return 1;
  return Math.min(maxDay, diffDays);
}

export function mapBookingCategoryToWaypoint(
  bookingCategory: 'flight' | 'lodging' | 'transport' | 'activity' | 'food' | 'other',
): {category: WaypointCategory; travelMode: TravelMode} {
  switch (bookingCategory) {
    case 'flight':
      return {category: 'flight', travelMode: 'FLIGHT'};
    case 'lodging':
      return {category: 'hotel', travelMode: 'WALKING'};
    case 'transport':
      return {category: 'transport', travelMode: 'TRANSIT'};
    case 'food':
      return {category: 'restaurant', travelMode: 'WALKING'};
    case 'activity':
      return {category: 'sight', travelMode: 'WALKING'};
    default:
      return {category: 'other', travelMode: 'WALKING'};
  }
}

export interface CalendarTimedEventInput {
  summary: string;
  description: string;
  location: string;
  dateIso: string;
  startTime?: string;
  durationMin: number;
}

export function buildCalendarTimedEventPayload(
  trip: Pick<Trip, 'title' | 'destination' | 'startDate'>,
  wp: Pick<Waypoint, 'name' | 'address' | 'dayNumber' | 'travelMode' | 'notes' | 'startTime' | 'durationMin'>,
): CalendarTimedEventInput {
  const dateIso = addDaysToIso(trip.startDate, Math.max(0, (wp.dayNumber || 1) - 1));
  const normTime = normalizeTimeHHMM(wp.startTime);
  const durationMin = Math.max(15, Math.min(720, Math.round(wp.durationMin || 90)));

  return {
    summary: `[${trip.title}] J${wp.dayNumber} · ${wp.name}`,
    description: [
      `Voyage Viamap : ${trip.title} (${trip.destination})`,
      `Mode : ${wp.travelMode}`,
      wp.notes ? `Notes : ${wp.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    location: wp.address || `${wp.name}, ${trip.destination}`,
    dateIso,
    ...(normTime ? {startTime: normTime} : {}),
    durationMin,
  };
}
