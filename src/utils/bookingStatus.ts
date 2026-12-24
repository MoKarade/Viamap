import type {TripDocumentItem, AutoBookingLike} from './tripDocuments';

export type BookingMatchStatus = 'booked' | 'not_found';

export interface ItemBookingMatch {
  status: BookingMatchStatus;
  label: string;
  sourceLabel: string;
  confirmationCode?: string;
}

const BOOKING_STORAGE_PREFIX = 'viamap_booked_items_v1_';

function normalizeTokenText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSignificantWords(raw: string): string[] {
  const stop = new Set([
    'hotel',
    'airbnb',
    'vol',
    'flight',
    'train',
    'bus',
    'pour',
    'avec',
    'chez',
    'vers',
    'aller',
    'retour',
    'jour',
    'nuit',
    'centre',
    'ville',
    'the',
    'and',
    'les',
    'des',
    'une',
  ]);
  return normalizeTokenText(raw)
    .split(' ')
    .filter((w) => w.length >= 4 && !stop.has(w));
}

function hasTextMatch(itemName: string, candidateText: string, categoryMatched = false): boolean {
  const normItem = normalizeTokenText(itemName);
  const normCand = normalizeTokenText(candidateText);
  if (!normItem || !normCand) return false;
  if (normCand.includes(normItem) || normItem.includes(normCand)) return true;
  const words = extractSignificantWords(itemName);
  if (words.length === 0) return false;
  const matched = words.filter((w) => normCand.includes(w));
  if (matched.length >= Math.min(2, words.length)) return true;
  if (categoryMatched && matched.some((w) => w.length >= 5)) return true;
  return false;
}

/**
 * Checks whether a trip item (hotel, Airbnb, flight, transport, event) has a confirmed
 * reservation from Gmail auto-detected emails, DriveAI / Documents vault, or manual confirmation.
 */
export function resolveItemBookingStatus(input: {
  itemId?: string;
  name: string;
  category: 'hotel' | 'flight' | 'transport' | 'event' | 'sight' | 'restaurant' | 'other';
  notes?: string;
  autoDetectedBookings?: AutoBookingLike[];
  tripDocuments?: TripDocumentItem[];
  manualBookedIds?: Record<string, boolean>;
}): ItemBookingMatch {
  const {
    itemId,
    name,
    category,
    notes,
    autoDetectedBookings = [],
    tripDocuments = [],
    manualBookedIds = {},
  } = input;

  // 1. Explicit manual override
  if (itemId && manualBookedIds[itemId]) {
    return {
      status: 'booked',
      label: 'Réservé',
      sourceLabel: 'Confirmé',
    };
  }

  // 2. Inline confirmation reference already imported into notes (e.g. "Réf ABC123")
  if (notes && /\b(réf|ref|confirmation|pnr|réservé|reserve|booked)\b/i.test(notes)) {
    const refMatch = /\b(?:réf|ref|pnr|code)\s*[:#]?\s*([A-Z0-9-]{4,12})\b/i.exec(notes);
    return {
      status: 'booked',
      label: 'Réservé',
      sourceLabel: 'Mail',
      ...(refMatch ? {confirmationCode: refMatch[1].toUpperCase()} : {}),
    };
  }

  // 3. Match against auto-detected Gmail bookings (future DriveAI mail sync)
  for (const bk of autoDetectedBookings) {
    const hay = `${bk.title || ''} ${bk.location || ''}`;
    const catCompatible =
      (category === 'hotel' && bk.category === 'lodging') ||
      (category === 'flight' && bk.category === 'flight') ||
      (category === 'transport' && bk.category === 'transport') ||
      (category === 'event' && bk.category === 'activity') ||
      category === 'other';

    if (
      hasTextMatch(name, hay, catCompatible) ||
      (catCompatible && category === 'flight' && bk.category === 'flight')
    ) {
      return {
        status: 'booked',
        label: 'Réservé',
        sourceLabel: 'Mail',
        ...(bk.confirmationCode ? {confirmationCode: bk.confirmationCode} : {}),
      };
    }
  }

  // 4. Match against ready documents in the trip Documents Vault (DriveAI)
  for (const doc of tripDocuments) {
    if (doc.status !== 'ready') continue;
    const hay = `${doc.title || ''} ${doc.referenceCode || ''} ${doc.notes || ''}`;
    const docMatchesCategory =
      (category === 'hotel' && doc.category === 'lodging') ||
      (category === 'flight' && doc.category === 'tickets') ||
      (category === 'transport' && doc.category === 'tickets');

    if (hasTextMatch(name, hay, docMatchesCategory) || (docMatchesCategory && doc.source === 'gmail')) {
      return {
        status: 'booked',
        label: 'Réservé',
        sourceLabel: doc.source === 'gmail' ? 'Mail' : 'DriveAI',
        ...(doc.referenceCode ? {confirmationCode: doc.referenceCode} : {}),
      };
    }
  }

  return {
    status: 'not_found',
    label: 'Non trouvé',
    sourceLabel: 'Mail · DriveAI',
  };
}

export function loadManualBookedIds(tripKey: string): Record<string, boolean> {
  if (typeof window === 'undefined' || !tripKey) return {};
  try {
    const raw = window.localStorage.getItem(`${BOOKING_STORAGE_PREFIX}${tripKey}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, boolean>;
      }
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function saveManualBookedIds(tripKey: string, map: Record<string, boolean>): void {
  if (typeof window === 'undefined' || !tripKey) return;
  try {
    window.localStorage.setItem(`${BOOKING_STORAGE_PREFIX}${tripKey}`, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}
