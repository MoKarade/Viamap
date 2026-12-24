export type TripDocumentCategory =
  | 'identity'
  | 'tickets'
  | 'lodging'
  | 'insurance'
  | 'activities'
  | 'other';

export type TripDocumentStatus = 'missing' | 'ready' | 'verified';

export interface TripDocumentItem {
  id: string;
  title: string;
  category: TripDocumentCategory;
  status: TripDocumentStatus;
  referenceCode?: string;
  provider?: string;
  dateOrExpiry?: string;
  url?: string;
  fileName?: string;
  fileSizeLabel?: string;
  notes?: string;
  source?: 'default' | 'manual' | 'gmail';
  createdAt: string;
}

export interface TripDocumentCategoryMeta {
  id: TripDocumentCategory;
  labelFr: string;
  shortFr: string;
}

export const TRIP_DOCUMENT_CATEGORIES: TripDocumentCategoryMeta[] = [
  {id: 'identity', labelFr: 'Identité & passeport', shortFr: 'Identité'},
  {id: 'tickets', labelFr: 'Billets & transports', shortFr: 'Billets'},
  {id: 'lodging', labelFr: 'Hébergements', shortFr: 'Logements'},
  {id: 'insurance', labelFr: 'Assurance & santé', shortFr: 'Assurance'},
  {id: 'activities', labelFr: 'Concerts & activités', shortFr: 'Activités'},
  {id: 'other', labelFr: 'Autres documents', shortFr: 'Autres'},
];

export function getTripDocumentCategoryLabel(category: TripDocumentCategory): string {
  return TRIP_DOCUMENT_CATEGORIES.find((c) => c.id === category)?.labelFr ?? 'Autres documents';
}

export function getNextDocumentStatus(status: TripDocumentStatus): TripDocumentStatus {
  if (status === 'missing') return 'ready';
  if (status === 'ready') return 'verified';
  return 'missing';
}

export function getDocumentStatusLabelFr(status: TripDocumentStatus): string {
  if (status === 'verified') return 'Vérifié';
  if (status === 'ready') return 'Prêt';
  return 'Manquant';
}

export function buildDefaultTripDocuments(destination: string): TripDocumentItem[] {
  const cleanDest = destination?.trim() ? destination.split(',')[0].trim() : 'ce voyage';
  const now = new Date().toISOString();
  return [
    {
      id: 'doc_passport',
      title: 'Passeport / pièce d’identité',
      category: 'identity',
      status: 'missing',
      notes: 'Vérifier la validité (6 mois après le retour si vol international).',
      source: 'default',
      createdAt: now,
    },
    {
      id: 'doc_outbound_return',
      title: `Billets aller-retour · ${cleanDest}`,
      category: 'tickets',
      status: 'missing',
      notes: 'Cartes d’embarquement, billets de train/bus ou location de voiture (aller & retour).',
      source: 'default',
      createdAt: now,
    },
    {
      id: 'doc_lodging',
      title: `Confirmation hébergement · ${cleanDest}`,
      category: 'lodging',
      status: 'missing',
      notes: 'Reçu Airbnb, Booking.com, Vrbo ou hôtel avec adresse et code d’accès.',
      source: 'default',
      createdAt: now,
    },
    {
      id: 'doc_insurance',
      title: 'Assurance voyage & carte santé',
      category: 'insurance',
      status: 'missing',
      notes: 'Numéro de police, téléphone d’urgence 24/7 et assurance carte de crédit.',
      source: 'default',
      createdAt: now,
    },
    {
      id: 'doc_activities',
      title: 'Billets concerts, musées & activités',
      category: 'activities',
      status: 'missing',
      notes: 'QR codes et confirmations de billets réservés.',
      source: 'default',
      createdAt: now,
    },
  ];
}

export function computeDocumentsReadiness(docs: TripDocumentItem[]): {
  ready: number;
  verified: number;
  total: number;
  percent: number;
} {
  const total = docs.length;
  if (total === 0) return {ready: 0, verified: 0, total: 0, percent: 0};
  const verified = docs.filter((d) => d.status === 'verified').length;
  const ready = docs.filter((d) => d.status === 'ready' || d.status === 'verified').length;
  return {
    ready,
    verified,
    total,
    percent: Math.round((ready / total) * 100),
  };
}

export interface AutoBookingLike {
  title: string;
  category?: string;
  date?: string;
  confirmationCode?: string;
  location?: string;
  amount?: number;
  currency?: string;
}

export function convertAutoBookingToDocument(booking: AutoBookingLike): TripDocumentItem {
  const rawCat = String(booking.category || '').toLowerCase();
  let category: TripDocumentCategory = 'other';
  if (/hotel|lodg|airbnb|héberg|heberg/.test(rawCat)) category = 'lodging';
  else if (/flight|vol|train|transport|car|bus/.test(rawCat)) category = 'tickets';
  else if (/activit|concert|ticket|mus|event/.test(rawCat)) category = 'activities';

  return {
    id: `doc_gmail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: booking.title.trim() || 'Réservation détectée',
    category,
    status: 'ready',
    referenceCode: booking.confirmationCode?.trim() || undefined,
    dateOrExpiry: booking.date?.trim() || undefined,
    notes: [
      booking.location ? `Lieu : ${booking.location}` : '',
      typeof booking.amount === 'number' && booking.amount > 0
        ? `Montant : ${booking.amount} ${booking.currency || 'CAD'}`
        : '',
    ]
      .filter(Boolean)
      .join(' · ') || undefined,
    source: 'gmail',
    createdAt: new Date().toISOString(),
  };
}

export function formatFileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

const DOCS_STORAGE_PREFIX = 'viamap_trip_docs_v1_';

export function loadTripDocuments(tripId: string, destination: string): TripDocumentItem[] {
  try {
    const raw = window.localStorage.getItem(`${DOCS_STORAGE_PREFIX}${tripId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as TripDocumentItem[];
      }
    }
  } catch {
    // fallback to defaults
  }
  return buildDefaultTripDocuments(destination);
}

export function saveTripDocuments(tripId: string, docs: TripDocumentItem[]): void {
  try {
    window.localStorage.setItem(`${DOCS_STORAGE_PREFIX}${tripId}`, JSON.stringify(docs));
  } catch {
    // ignore storage quota errors
  }
}
