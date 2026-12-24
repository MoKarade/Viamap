import type {
  ExpenseCategory,
  LatLngPoint,
  NoteCategory,
  TravelMode,
  WaypointCategory,
} from '../types/travel';
import {buildGoogleFlightsUrl} from './tripSchedule';

export type SpecialistAgentId =
  | 'planner'
  | 'lodging'
  | 'flights'
  | 'transit'
  | 'sights'
  | 'avoid'
  | 'food'
  | 'budget'
  | 'practical';

export type AgentRoleId =
  | 'team'
  | 'scout'
  | 'transport'
  | 'budget'
  | 'architect'
  | SpecialistAgentId;

export interface AgentRoleMeta {
  id: AgentRoleId;
  label: string;
  shortLabel: string;
  role: string;
  accentVar: string;
  bgVar: string;
}

export interface SpecialistAgentMeta {
  id: SpecialistAgentId;
  label: string;
  shortLabel: string;
  tagline: string;
  placeholder: string;
  groundingPreference: 'maps' | 'search' | 'auto';
  deepByDefault?: boolean;
  systemFocus: string;
}

export const SPECIALIST_AGENTS: SpecialistAgentMeta[] = [
  {
    id: 'planner',
    label: 'Planificateur 3 Options',
    shortLabel: '3 Options',
    tagline: 'Interview guidée (avec option passer) puis 3 brouillons en $ CAD',
    placeholder: 'Ex : Voyage au Japon, roadtrip Gaspésie, escapade Lisbonne...',
    groundingPreference: 'auto',
    systemFocus:
      'Conçois des itinéraires complets : pose TOUJOURS 6 à 7 questions précises en Phase 1 (sauf si le voyageur a cliqué Passer), puis réfléchis en profondeur pour proposer 3 brouillons contrastés et chiffrés en $ CAD avec routes réelles et détails complets sur tout concert/événement.',
  },
  {
    id: 'lodging',
    label: 'Logements & Quartiers',
    shortLabel: 'Logements',
    tagline: 'Compare Airbnb, Booking, Vrbo, Expedia & Hôtels en $ CAD/nuit',
    placeholder: 'Ex : Airbnb calme proche métro ou hôtel ~180 $ CAD/nuit...',
    groundingPreference: 'search',
    deepByDefault: true,
    systemFocus:
      'Tu es l’Agent Spécialiste Logements Multi-Plateformes. Vérifie Airbnb, Booking.com, Vrbo, Expedia et Google Hôtels pour la destination : compare les meilleurs quartiers où dormir, sélectionne 3 coups de cœur mis en avant ET fournis un inventaire complet de 6 à 9 logements réels (Airbnb, appartement, boutique-hôtel, chalet, option budget) avec prix en $ CAD/nuit, politique d’annulation, quartier et plateforme.',
  },
  {
    id: 'flights',
    label: 'Vols & Aéroports',
    shortLabel: 'Vols',
    tagline: 'Compagnies, escales, fenêtres de prix $ CAD & transferts',
    placeholder: 'Ex : Vol direct ou 1 escale, bagages inclus, dates flexibles...',
    groundingPreference: 'search',
    systemFocus:
      'Tu es l’Agent Spécialiste Vols & Aéroports. Analyse les liaisons aériennes depuis le point de départ vers la destination : meilleurs aéroports d’arrivée, compagnies fiables, durées réelles, fourchettes de prix A/R en $ CAD selon la saison, meilleur moment pour réserver, frais bagages cachés et transfert aéroport → centre-ville.',
  },
  {
    id: 'transit',
    label: 'Trajets sur place',
    shortLabel: 'Trajets',
    tagline: 'Routes exactes, trains, métro, voiture, pass & temps réels',
    placeholder: 'Ex : Vaut-il mieux louer une voiture ou prendre le train ?',
    groundingPreference: 'search',
    systemFocus:
      'Tu es l’Agent Spécialiste Mobilité & Trajets sur place. Donne des trajets exacts (numéros de routes, lignes de train/métro, arrêts précis), compare train, métro, bus, location de voiture et transferts avec temps réels, pass transport rentables (en $ CAD), pièges de stationnement/péages et applications locales indispensables.',
  },
  {
    id: 'sights',
    label: 'Choses à voir & Sorties',
    shortLabel: 'À voir',
    tagline: 'Incontournables, concerts/événements (qui, quand, billets) & pépites',
    placeholder: 'Ex : Incontournables, concerts/spectacles sur place, nature...',
    groundingPreference: 'search',
    systemFocus:
      'Tu es l’Agent Spécialiste Découvertes, Concerts & Événements. Sélectionne un mix d’incontournables, de pépites locales et d’événements/concerts/spectacles sur place. Dès que tu cites un concert, spectacle, festival ou match, renseigne OBLIGATOIREMENT l’artefact `events` avec : QUI (artiste/affiche), QUAND (date et heure exactes), OÙ (salle et adresse), PRIX exact en $ CAD et OÙ ACHETER les billets (billetterie officielle + lien).',
  },
  {
    id: 'avoid',
    label: 'Choses à éviter',
    shortLabel: 'À éviter',
    tagline: 'Pièges à touristes, arnaques, erreurs & vraies alternatives',
    placeholder: 'Ex : Quels restos ou quartiers surfaits éviter absolument ?',
    groundingPreference: 'search',
    deepByDefault: true,
    systemFocus:
      'Tu es l’Agent Spécialiste Choses à éviter & Anti-Pièges. Sois direct, honnête et très concret : liste les pièges à touristes surfaits, arnaques courantes (taxis, billets, change), erreurs d’horaires/saisons, quartiers bruyants ou peu recommandés le soir, et propose systématiquement une meilleure alternative locale avec prix en $ CAD.',
  },
  {
    id: 'food',
    label: 'Restos & Cafés',
    shortLabel: 'Restos',
    tagline: 'Tables locales authentiques, spécialités & marchés',
    placeholder: 'Ex : Meilleur resto local le soir ~45 $ CAD, bons cafés...',
    groundingPreference: 'maps',
    systemFocus:
      'Tu es l’Agent Spécialiste Gastronomie & Cafés locaux. Recommande de vraies adresses appréciées des locaux (petit-déjeuner, street food/marché, table authentique du soir), les spécialités régionales à ne pas manquer, les budgets moyens par repas en $ CAD, et s’il faut réserver à l’avance.',
  },
  {
    id: 'budget',
    label: 'Budget & Économies',
    shortLabel: 'Budget',
    tagline: 'Coût par jour en $ CAD, frais cachés & astuces -25 %',
    placeholder: 'Ex : Combien prévoir pour 7 jours en couple en $ CAD ?',
    groundingPreference: 'search',
    deepByDefault: true,
    systemFocus:
      'Tu es l’Agent Spécialiste Budget & Économies. Chiffre précisément 3 niveaux de budget quotidien en $ CAD (Économe / Confort / Plaisir), signale les frais cachés (taxes de séjour, pourboires, change, bagages), et donne 5 leviers concrets pour économiser 20 à 30 % sans perdre en qualité.',
  },
  {
    id: 'practical',
    label: 'Logistique & Santé',
    shortLabel: 'Logistique',
    tagline: 'Visa, eSIM, prises, sécurité, météo & checklist valise',
    placeholder: 'Ex : Visa, carte eSIM, adaptateur, sécurité et valise...',
    groundingPreference: 'search',
    systemFocus:
      'Tu es l’Agent Spécialiste Logistique, Formalités & Santé. Couvre de façon concise et actionnable : passeport/visa/AVE pour un voyageur partant du Canada, eSIM & données mobiles (prix en $ CAD), paiements/cartes sans frais & pourboires, prises électriques, sécurité locale, santé/assurance et checklist valise adaptée à la saison.',
  },
];

export function getSpecialistAgentMeta(id?: string): SpecialistAgentMeta {
  return (
    SPECIALIST_AGENTS.find((a) => a.id === id) ?? SPECIALIST_AGENTS[0]
  );
}

export function buildSpecialistMissions(
  agentId: SpecialistAgentId,
  destinationLabel: string,
  originLabel?: string,
): Array<{label: string; prompt: string}> {
  const dest = destinationLabel.split(',')[0].trim() || destinationLabel;
  const fromPart = originLabel ? ` depuis ${originLabel.split(',')[0].trim()}` : '';

  switch (agentId) {
    case 'planner':
      return [
        {
          label: `Planifier ${dest} (questions → 3 brouillons)`,
          prompt: `Aide-moi à planifier un voyage sur-mesure à ${destinationLabel}${fromPart} : pose-moi d’abord tes questions détaillées (avec option de passer) puis prépare 3 brouillons contrastés en $ CAD.`,
        },
        {
          label: `Idéal 5 jours à ${dest} en $ CAD`,
          prompt: `Aide-moi à préparer 5 jours à ${destinationLabel}${fromPart} : pose-moi tes questions clés puis compare 3 brouillons en $ CAD.`,
        },
      ];
    case 'lodging':
      return [
        {
          label: `Comparer Airbnb, Booking & Hôtels à ${dest}`,
          prompt: `Cherche et compare les meilleurs logements à ${destinationLabel} sur Airbnb, Booking.com, Vrbo, Expedia et Google Hôtels (prix par nuit en $ CAD, quartiers, annulation) : montre-moi tes 3 coups de cœur et garde toutes les autres disponibilités consultables au clic.`,
        },
        {
          label: `Logements qualité/prix < 200 $ CAD/nuit`,
          prompt: `Compare Airbnb, hôtels boutique et appartements à ${destinationLabel} autour de 120 à 200 $ CAD par nuit près des transports, avec toutes les options comparées par plateforme.`,
        },
        {
          label: `Quartiers à éviter pour dormir`,
          prompt: `Quels quartiers éviter pour se loger à ${destinationLabel} (bruit, éloignement, pièges) et quels logements choisir à la place sur Airbnb ou Booking ?`,
        },
      ];
    case 'flights':
      return [
        {
          label: `Meilleurs vols${fromPart} → ${dest}`,
          prompt: `Analyse les meilleures options de vol${fromPart} vers ${destinationLabel} : compagnies, escales, durée, prix A/R en $ CAD et meilleur moment pour acheter.`,
        },
        {
          label: `Aéroports & transferts centre-ville`,
          prompt: `Quel aéroport choisir pour ${destinationLabel} et comment rejoindre le centre-ville au meilleur rapport temps/prix en $ CAD ?`,
        },
        {
          label: `Astuces pour payer son vol moins cher`,
          prompt: `Quelles sont les périodes les moins chères en $ CAD et les frais cachés à surveiller pour voler${fromPart} vers ${destinationLabel} ?`,
        },
      ];
    case 'transit':
      return [
        {
          label: `Se déplacer à ${dest} (pass & tarifs)`,
          prompt: `Comment se déplacer facilement à ${destinationLabel} (métro, train, bus, pass transport et prix en $ CAD) ?`,
        },
        {
          label: `Train vs voiture autour de ${dest}`,
          prompt: `Pour explorer ${destinationLabel} et ses environs, vaut-il mieux le train/transports en commun ou louer une voiture (coûts en $ CAD, stationnement, temps) ?`,
        },
        {
          label: `Excursions d’une journée sans voiture`,
          prompt: `Quelles sont les 3 meilleures excursions d’une journée faciles en train ou bus depuis ${destinationLabel} (durée et coût A/R en $ CAD) ?`,
        },
      ];
    case 'sights':
      return [
        {
          label: `Incontournables + créneaux anti-foule`,
          prompt: `Quelles sont les meilleures choses à voir à ${destinationLabel} avec les horaires exacts pour éviter la foule et les tarifs d’entrée en $ CAD ?`,
        },
        {
          label: `Concerts, spectacles & événements (billets)`,
          prompt: `Quels concerts, spectacles, festivals ou événements culturels/sportifs valent le détour à ${destinationLabel} ? Pour chacun précise QUI (artiste/affiche), QUAND (date et heure), OÙ (salle), PRIX en $ CAD et OÙ ACHETER les billets.`,
        },
        {
          label: `Pépites cachées hors sentiers battus`,
          prompt: `Donne-moi 5 lieux mémorables et méconnus à ${destinationLabel} que la plupart des touristes ratent.`,
        },
      ];
    case 'avoid':
      return [
        {
          label: `Pièges à touristes à éviter à ${dest}`,
          prompt: `Quels sont les pires pièges à touristes, lieux surfaits et erreurs classiques à éviter à ${destinationLabel}, avec de meilleures alternatives locales ?`,
        },
        {
          label: `Arnaques courantes & sécurité`,
          prompt: `Quelles arnaques (taxis, restos, billets, change) et zones peu recommandables faut-il éviter à ${destinationLabel} ?`,
        },
        {
          label: `Erreurs de saison & d’horaires`,
          prompt: `Quelles erreurs de période, de jours de fermeture ou de timing gâchent souvent un voyage à ${destinationLabel} ?`,
        },
      ];
    case 'food':
      return [
        {
          label: `Vrais restos locaux à ${dest}`,
          prompt: `Recommande 5 vraies adresses locales (petit-déj, midi, soir) à ${destinationLabel} hors zones attrape-touristes, avec budgets en $ CAD.`,
        },
        {
          label: `Spécialités & marchés incontournables`,
          prompt: `Quelles spécialités culinaires et quels marchés authentiques goûter absolument à ${destinationLabel} (prix en $ CAD) ?`,
        },
        {
          label: `Cafés & spots pour une pause`,
          prompt: `Trouve 4 cafés de spécialité ou terrasses agréables avec vue/ambiance locale à ${destinationLabel}.`,
        },
      ];
    case 'budget':
      return [
        {
          label: `Budget par jour à ${dest} en $ CAD`,
          prompt: `Estime un budget quotidien réaliste à ${destinationLabel} en $ CAD (Économe, Confort, Plaisir) avec répartition logement, repas, transports et visites.`,
        },
        {
          label: `Frais cachés & pourboires`,
          prompt: `Quels sont les frais cachés (taxes de séjour, pourboires, paiements par carte, bagages) à prévoir à ${destinationLabel} ?`,
        },
        {
          label: `Économiser 25 % sans se priver`,
          prompt: `Donne-moi 5 astuces concrètes et locales pour réduire de 20 à 30 % le coût total en $ CAD d’un voyage à ${destinationLabel}.`,
        },
      ];
    case 'practical':
      return [
        {
          label: `Visa, eSIM, prises & paiements`,
          prompt: `Fais-moi la fiche pratique complète pour ${destinationLabel} : formalités/visa, meilleure eSIM (prix $ CAD), cartes bancaires/cash, prises électriques et pourboires.`,
        },
        {
          label: `Checklist valise & météo`,
          prompt: `Prépare une checklist valise et logistique précise adaptée au climat et au terrain de ${destinationLabel}.`,
        },
        {
          label: `Santé, assurance & numéros utiles`,
          prompt: `Quels points santé, eau potable, assurances et règles locales connaître avant de partir à ${destinationLabel} ?`,
        },
      ];
  }
}

export const AGENT_ROLES: AgentRoleMeta[] = [
  {
    id: 'team',
    label: 'Équipe IA',
    shortLabel: 'Équipe',
    role: 'Lieux, transports, budget & programme',
    accentVar: 'var(--purple)',
    bgVar: 'var(--purple-bg)',
  },
  {
    id: 'scout',
    label: 'Éclaireur Lieux',
    shortLabel: 'Lieux',
    role: 'Spots locaux, restos & points de vue',
    accentVar: 'var(--green)',
    bgVar: 'var(--green-bg)',
  },
  {
    id: 'transport',
    label: 'Vols & Transports',
    shortLabel: 'Transports',
    role: 'Prix vols, trains, bus & transferts',
    accentVar: 'var(--blue)',
    bgVar: 'var(--blue-bg)',
  },
  {
    id: 'budget',
    label: 'Hôtels & Budget',
    shortLabel: 'Budget',
    role: 'Hébergements, coûts & économies',
    accentVar: 'var(--amber)',
    bgVar: 'var(--amber-bg)',
  },
  {
    id: 'architect',
    label: 'Chef de Programme',
    shortLabel: 'Plan',
    role: 'Itinéraire jour par jour & logistique',
    accentVar: 'var(--blue)',
    bgVar: 'var(--blue-bg)',
  },
];

export interface AgentReportBadge {
  agentId: Exclude<AgentRoleId, 'team'>;
  label: string;
  highlight: string;
}

export interface DayPlanStopItem {
  name: string;
  category: WaypointCategory;
  travelMode: TravelMode;
  tip: string;
  startTime?: string;
  durationMin?: number;
  estimatedCost?: number;
  lat?: number;
  lng?: number;
}

export interface DayPlanArtifact {
  type: 'day_plan';
  title: string;
  days: Array<{
    dayNumber: number;
    theme: string;
    stops: DayPlanStopItem[];
  }>;
}

export interface PlaceSuggestionItem {
  name: string;
  kind: string;
  category: WaypointCategory;
  tip: string;
  priceHint?: string;
  rating?: string;
  dayNumber?: number;
  lat?: number;
  lng?: number;
  url?: string;
}

export interface PlacesArtifact {
  type: 'places';
  title: string;
  items: PlaceSuggestionItem[];
}

export interface TransportOptionItem {
  mode: TravelMode;
  label: string;
  provider?: string;
  duration: string;
  priceEstimate: number;
  priceLabel: string;
  currency: string;
  tip?: string;
  originLabel?: string;
  destinationLabel?: string;
}

export interface TransportArtifact {
  type: 'transport';
  title: string;
  options: TransportOptionItem[];
}

export interface BudgetEstimateArtifact {
  type: 'budget_estimate';
  title: string;
  currency: string;
  items: Array<{
    label: string;
    category: ExpenseCategory;
    amount: number;
    note?: string;
  }>;
}

export interface ChecklistArtifact {
  type: 'checklist';
  title: string;
  items: string[];
  group?: 'booking' | 'packing';
}

export interface TripOptionBudgetBreakdown {
  transport: number;
  lodging: number;
  food: number;
  activities: number;
}

export interface TripOptionProposal {
  id: string;
  title: string;
  angle: string;
  whyItFits: string;
  destination: string;
  durationDays: number;
  totalBudgetCad: number;
  budgetCurrency: string;
  budgetBreakdown: TripOptionBudgetBreakdown;
  transportSummary: string;
  highlights: string[];
  tradeOff: string;
  center?: LatLngPoint;
  days: Array<{
    dayNumber: number;
    theme: string;
    stops: DayPlanStopItem[];
  }>;
  checklist: string[];
}

export interface TripOptionsArtifact {
  type: 'trip_options';
  title: string;
  options: TripOptionProposal[];
}

export type LodgingPlatformName =
  | 'Airbnb'
  | 'Booking'
  | 'Vrbo'
  | 'Expedia'
  | 'Google Hôtels'
  | 'Direct';

export interface LodgingListingItem {
  name: string;
  neighborhood?: string;
  platform: LodgingPlatformName;
  lodgingType: string;
  pricePerNightCad: number;
  priceLabel: string;
  rating?: string;
  highlight: string;
  cancellation?: string;
  url?: string;
  lat?: number;
  lng?: number;
  featured?: boolean;
}

export interface LodgingCompareArtifact {
  type: 'lodging_compare';
  title: string;
  destination: string;
  checkIn?: string;
  checkOut?: string;
  listings: LodgingListingItem[];
}

export type EventCategoryKind =
  | 'concert'
  | 'festival'
  | 'show'
  | 'sport'
  | 'exhibition'
  | 'other';

export interface EventDetailItem {
  title: string;
  category: EventCategoryKind;
  who: string;
  when: string;
  venue: string;
  address?: string;
  priceCad: string;
  ticketSeller: string;
  ticketUrl?: string;
  bookingTip?: string;
  lat?: number;
  lng?: number;
}

export interface EventsArtifact {
  type: 'events';
  title: string;
  items: EventDetailItem[];
}

export type TravelArtifact =
  | DayPlanArtifact
  | PlacesArtifact
  | TransportArtifact
  | BudgetEstimateArtifact
  | ChecklistArtifact
  | TripOptionsArtifact
  | LodgingCompareArtifact
  | EventsArtifact;

export type ConversationStage = 'discover' | 'options' | 'refine' | 'ready';

export interface AgentQuickQuestion {
  id: string;
  question: string;
  options: string[];
  multiSelect?: boolean;
}

export interface AgentFinalBrief {
  headline: string;
  highlights: string[];
  nextTip?: string;
  readyToApply: boolean;
}

export interface AgentFollowUpChip {
  label: string;
  prompt: string;
  agent?: AgentRoleId;
}

export type AgentAppAction =
  | {
      id: string;
      type: 'create_trip';
      label: string;
      payload: {
        title: string;
        destination: string;
        startDate: string;
        endDate: string;
        budgetTarget: number;
        budgetCurrency: string;
        center?: LatLngPoint;
      };
    }
  | {
      id: string;
      type: 'update_trip';
      label: string;
      payload: {
        title?: string;
        destination?: string;
        startDate?: string;
        endDate?: string;
        budgetTarget?: number;
        budgetCurrency?: string;
      };
    }
  | {
      id: string;
      type: 'add_stops';
      label: string;
      payload: {
        stops: Array<{
          name: string;
          dayNumber: number;
          travelMode: TravelMode;
          category: WaypointCategory;
          lat?: number;
          lng?: number;
          notes?: string;
          startTime?: string;
          durationMin?: number;
        }>;
      };
    }
  | {
      id: string;
      type: 'replace_day_stops';
      label: string;
      payload: {
        dayNumber: number;
        stops: Array<{
          name: string;
          dayNumber: number;
          travelMode: TravelMode;
          category: WaypointCategory;
          lat?: number;
          lng?: number;
          notes?: string;
          startTime?: string;
          durationMin?: number;
        }>;
      };
    }
  | {
      id: string;
      type: 'remove_stop';
      label: string;
      payload: {
        stopName: string;
      };
    }
  | {
      id: string;
      type: 'optimize_itinerary';
      label: string;
      payload: {
        dayNumber?: number;
      };
    }
  | {
      id: string;
      type: 'add_expenses';
      label: string;
      payload: {
        expenses: Array<{
          title: string;
          category: ExpenseCategory;
          amount: number;
          currency: string;
        }>;
      };
    }
  | {
      id: string;
      type: 'add_checklist_items';
      label: string;
      payload: {
        items: Array<{
          label: string;
          group: 'booking' | 'packing';
        }>;
      };
    }
  | {
      id: string;
      type: 'trace_route';
      label: string;
      payload: {
        originLabel: string;
        destinationLabel: string;
        travelMode: TravelMode;
        originLat?: number;
        originLng?: number;
        destinationLat?: number;
        destinationLng?: number;
      };
    }
  | {
      id: string;
      type: 'focus_map';
      label: string;
      payload: {
        label: string;
        lat: number;
        lng: number;
        zoom?: number;
      };
    }
  | {
      id: string;
      type: 'save_note';
      label: string;
      payload: {
        title: string;
        content: string;
        category: NoteCategory;
        tags: string[];
      };
    }
  | {
      id: string;
      type: 'cache_offline';
      label: string;
    };

export interface StructuredAgentResponse {
  summary: string;
  agent: AgentRoleId;
  stage: ConversationStage;
  agentReports: AgentReportBadge[];
  quickQuestions: AgentQuickQuestion[];
  finalBrief?: AgentFinalBrief;
  artifacts: TravelArtifact[];
  actions: AgentAppAction[];
  followUps: AgentFollowUpChip[];
}

const VALID_TRAVEL_MODES = new Set<TravelMode>([
  'HIKING',
  'WALKING',
  'BICYCLING',
  'DRIVING',
  'TRANSIT',
  'FLIGHT',
]);

const VALID_WP_CATEGORIES = new Set<WaypointCategory>([
  'hike',
  'sight',
  'hotel',
  'restaurant',
  'transport',
  'flight',
  'other',
]);

const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>([
  'flight',
  'lodging',
  'food',
  'transport',
  'activity',
  'gear',
  'other',
]);

const VALID_NOTE_CATEGORIES = new Set<NoteCategory>([
  'note',
  'research',
  'booking',
  'checklist',
]);

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function validLat(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90 ? v : undefined;
}

function validLng(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180 ? v : undefined;
}

function coerceTravelMode(v: unknown): TravelMode {
  const up = typeof v === 'string' ? v.toUpperCase() : '';
  return VALID_TRAVEL_MODES.has(up as TravelMode) ? (up as TravelMode) : 'WALKING';
}

function coerceWpCategory(v: unknown): WaypointCategory {
  const low = typeof v === 'string' ? v.toLowerCase() : '';
  return VALID_WP_CATEGORIES.has(low as WaypointCategory) ? (low as WaypointCategory) : 'sight';
}

function coerceExpenseCategory(v: unknown): ExpenseCategory {
  const low = typeof v === 'string' ? v.toLowerCase() : '';
  return VALID_EXPENSE_CATEGORIES.has(low as ExpenseCategory)
    ? (low as ExpenseCategory)
    : 'other';
}

function coerceNoteCategory(v: unknown): NoteCategory {
  const low = typeof v === 'string' ? v.toLowerCase() : '';
  return VALID_NOTE_CATEGORIES.has(low as NoteCategory) ? (low as NoteCategory) : 'research';
}

export function getAgentRoleMeta(id: AgentRoleId): AgentRoleMeta {
  return AGENT_ROLES.find((a) => a.id === id) ?? AGENT_ROLES[0];
}

export function clampSummaryText(raw: string, maxChars = 240): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Plan prêt ci-dessous.';
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastSentence = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('?'));
  if (lastSentence >= 60) return cut.slice(0, lastSentence + 1);
  return `${cut.trimEnd()}…`;
}

function haversineKm(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Nearest-neighbor geographic stop optimizer preserving the starting point.
 * Returns reordered stops plus distance before/after in km.
 */
export function optimizeStopsOrder<T extends LatLngPoint>(stops: T[]): {
  ordered: T[];
  beforeKm: number;
  afterKm: number;
  savedKm: number;
} {
  const calcPathKm = (pts: LatLngPoint[]): number => {
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += haversineKm(pts[i - 1], pts[i]);
    }
    return Math.round(total * 10) / 10;
  };

  if (stops.length <= 2) {
    const km = calcPathKm(stops);
    return {ordered: [...stops], beforeKm: km, afterKm: km, savedKm: 0};
  }

  const beforeKm = calcPathKm(stops);
  const remaining = stops.slice(1);
  const ordered: T[] = [stops[0]];

  while (remaining.length > 0) {
    const current = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineKm(current, remaining[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }

  const afterKm = calcPathKm(ordered);
  if (afterKm >= beforeKm) {
    return {ordered: [...stops], beforeKm, afterKm: beforeKm, savedKm: 0};
  }
  return {
    ordered,
    beforeKm,
    afterKm,
    savedKm: Math.round((beforeKm - afterKm) * 10) / 10,
  };
}

/**
 * Builds a deterministic, safe external booking/price-check URL for a transport option.
 */
export function buildTransportBookingUrl(
  opt: Pick<TransportOptionItem, 'mode' | 'originLabel' | 'destinationLabel' | 'label'>,
): string {
  const routeQuery = [opt.originLabel, opt.destinationLabel].filter(Boolean).join(' vers ');
  const q = routeQuery || opt.label;
  if (opt.mode === 'FLIGHT') {
    return buildGoogleFlightsUrl(
      opt.originLabel || 'Montréal',
      opt.destinationLabel || opt.label || 'Destination',
    );
  }
  if (opt.mode === 'TRANSIT') {
    return `https://www.google.com/search?q=${encodeURIComponent(`billets train bus ${q}`)}`;
  }
  if (opt.originLabel && opt.destinationLabel) {
    const dirMode =
      opt.mode === 'DRIVING'
        ? 'driving'
        : opt.mode === 'BICYCLING'
          ? 'bicycling'
          : 'walking';
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(opt.originLabel)}&destination=${encodeURIComponent(opt.destinationLabel)}&travelmode=${dirMode}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export interface NeededCapabilities {
  runScout: boolean;
  runTransport: boolean;
  runBudget: boolean;
  likelyNeedsDiscovery: boolean;
  shouldProposeThreeOptions: boolean;
}

/**
 * Automatically routes a natural-language user message to the right background
 * grounding specialists without forcing the user to select categories manually.
 */
export function detectNeededCapabilities(
  latestPrompt: string,
  userTurnCount: number,
  options?: {specialist?: SpecialistAgentId; skipDiscovery?: boolean},
): NeededCapabilities {
  const lower = latestPrompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const specialist = options?.specialist ?? 'planner';
  const skipDiscovery = Boolean(options?.skipDiscovery);

  const asksPlaces =
    /(lieu|spot|resto|restaurant|cafe|musee|rando|balade|visite|quartier|hotel|hebergement|airbnb|pluie|meteo|voir|manger|sortir|bar|plage|montagne|nature|activite|programme|itineraire|jour|etape|voyage|sejour|vacances|week-end|weekend|plan|concert|spectacle|festival)/.test(
      lower,
    );
  const asksTransport =
    /(vol|avion|train|tgv|bus|navette|transfert|voiture|billet|trajet|transport|aller|venir|compagnie|sncf|aeroport|gare)/.test(
      lower,
    );
  const asksBudget =
    /(budget|prix|cout|tarif|cher|econom|euro|eur|cad|usd|chf|depense|hotel|hebergement|airbnb|nuit|estime|combien)/.test(
      lower,
    );
  const asksFullPlan =
    /(complet|pret a partir|1 clic|finalis|resume|recap|tout prepar|organise|construis|planifi|cree|propose un voyage|mon sejour|3 options|3 brouillons|propositions)/.test(
      lower,
    );
  const looksLikeInterviewAnswers =
    /(budget|duree|combien de jours|rythme|voyageurs|hebergement|periode|envies|transport)/.test(lower) &&
    (lower.includes(':') || lower.includes('·')) &&
    lower.split(/[:·]/).length >= 3;
  const asksSkipDirectly =
    skipDiscovery ||
    /(passer les questions|skip|genere directement sans questions|sans poser de questions)/.test(lower);

  if (asksSkipDirectly && specialist === 'planner') {
    return {
      runScout: true,
      runTransport: true,
      runBudget: true,
      likelyNeedsDiscovery: false,
      shouldProposeThreeOptions: true,
    };
  }

  // Turn 1 of the planner specialist ALWAYS runs a thorough multi-question interview first
  // (budget CAD, duration/season, companions, pace, lodging style, transport, priorities)
  // unless the traveler explicitly clicked Skip or already pasted full structured interview answers.
  const isPureQuickEdit =
    /(pluie|meteo|optimis|retire|supprime|ajoute un resto|checklist|prepa)/.test(lower) &&
    !asksFullPlan;
  const likelyNeedsDiscovery =
    specialist === 'planner' &&
    userTurnCount <= 1 &&
    !looksLikeInterviewAnswers &&
    !isPureQuickEdit;

  if (likelyNeedsDiscovery) {
    return {
      runScout: false,
      runTransport: false,
      runBudget: false,
      likelyNeedsDiscovery: true,
      shouldProposeThreeOptions: false,
    };
  }

  const asksThreeOptionsExplicitly =
    /(3 options|trois options|3 brouillons|propose.*options|planification guidee|planifier un voyage)/.test(
      lower,
    );
  const shouldProposeThreeOptions =
    specialist === 'planner' &&
    (looksLikeInterviewAnswers ||
      asksThreeOptionsExplicitly ||
      (userTurnCount === 2 && asksFullPlan));

  if (asksFullPlan || shouldProposeThreeOptions) {
    return {
      runScout: true,
      runTransport: true,
      runBudget: true,
      likelyNeedsDiscovery: false,
      shouldProposeThreeOptions,
    };
  }

  const runScout = asksPlaces || (!asksTransport && !asksBudget);
  const runTransport = asksTransport;
  const runBudget = asksBudget;

  return {
    runScout,
    runTransport,
    runBudget,
    likelyNeedsDiscovery: false,
    shouldProposeThreeOptions: false,
  };
}

/**
 * Formats user selections from interactive chat questions into a crisp natural French reply.
 */
export function formatQuestionAnswersMessage(
  questions: AgentQuickQuestion[],
  selections: Record<string, string[]>,
  extraNote?: string,
): string {
  const parts: string[] = [];
  for (const q of questions) {
    const picked = (selections[q.id] ?? []).map((s) => s.trim()).filter(Boolean);
    if (picked.length === 0) continue;
    const shortTopic = q.question.replace(/[?:]+$/, '').trim();
    parts.push(`${shortTopic} : ${picked.join(', ')}`);
  }
  const cleanExtra = (extraNote || '').trim();
  if (cleanExtra) {
    parts.push(cleanExtra);
  }
  return parts.join(' · ');
}

export interface ArtifactBriefStats {
  stopsCount: number;
  daysCount: number;
  placesCount: number;
  transportCount: number;
  budgetTotal: number;
  budgetCurrency: string;
  checklistCount: number;
  moduleCount: number;
}

export function computeArtifactBriefStats(
  artifacts: TravelArtifact[],
  fallbackCurrency = 'CAD',
): ArtifactBriefStats {
  let stopsCount = 0;
  let daysCount = 0;
  let placesCount = 0;
  let transportCount = 0;
  let budgetTotal = 0;
  let budgetCurrency = fallbackCurrency;
  let checklistCount = 0;

  for (const art of artifacts) {
    if (art.type === 'day_plan') {
      daysCount = Math.max(daysCount, art.days.length);
      stopsCount += art.days.reduce((sum, d) => sum + d.stops.length, 0);
    } else if (art.type === 'places') {
      placesCount += art.items.length;
    } else if (art.type === 'lodging_compare') {
      placesCount += art.listings.length;
    } else if (art.type === 'events') {
      placesCount += art.items.length;
    } else if (art.type === 'transport') {
      transportCount += art.options.length;
    } else if (art.type === 'budget_estimate') {
      budgetCurrency = art.currency || fallbackCurrency;
      budgetTotal += art.items.reduce((sum, item) => sum + item.amount, 0);
    } else if (art.type === 'checklist') {
      checklistCount += art.items.length;
    }
  }

  return {
    stopsCount,
    daysCount,
    placesCount,
    transportCount,
    budgetTotal: Math.round(budgetTotal),
    budgetCurrency,
    checklistCount,
    moduleCount: artifacts.length,
  };
}

/**
 * Generates contextual 1-tap follow-up chips when the model omits them.
 */
export function buildFallbackFollowUps(
  stage: ConversationStage,
  artifacts: TravelArtifact[],
): AgentFollowUpChip[] {
  const types = new Set(artifacts.map((a) => a.type));
  const chips: AgentFollowUpChip[] = [];

  if (stage === 'discover') {
    chips.push({
      label: 'Propose directement un plan',
      prompt: 'Propose-moi directement une première version complète avec lieux, horaires, transports et budget.',
    });
    return chips;
  }

  if (types.has('day_plan')) {
    chips.push({
      label: 'Adapter si pluie',
      prompt: 'Adapte ce programme avec des alternatives abritées en cas de pluie.',
    });
    chips.push({
      label: 'Optimiser les trajets',
      prompt: 'Optimise l’ordre des étapes pour réduire les temps de déplacement.',
    });
  }
  if (types.has('places') && !types.has('day_plan')) {
    chips.push({
      label: 'Organiser jour par jour',
      prompt: 'Organise ces lieux en programme chronologique jour par jour avec horaires précis.',
    });
  }
  if (!types.has('transport')) {
    chips.push({
      label: 'Comparer vols & trains',
      prompt: 'Ajoute les meilleures options et prix réalistes d’avion, train et transferts.',
    });
  }
  if (types.has('budget_estimate')) {
    chips.push({
      label: 'Version plus économique',
      prompt: 'Ajuste le plan pour réduire le budget d’environ 25% sans perdre l’essentiel.',
    });
  } else {
    chips.push({
      label: 'Chiffrer le budget',
      prompt: 'Estime le budget complet (hébergement, repas, transports, activités) pour ce plan.',
    });
  }
  if (stage !== 'ready') {
    chips.push({
      label: 'Finaliser le dossier',
      prompt: 'Finalise le voyage prêt à partir avec le récapitulatif complet, le budget et la checklist Prépa.',
    });
  }
  return chips.slice(0, 3);
}

export function normalizeStructuredAgentResponse(
  raw: unknown,
  agent: AgentRoleId,
  fallbackCurrency = 'CAD',
): StructuredAgentResponse {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const summary = clampSummaryText(
    cleanStr(obj.summary, 420) || 'Voici la suite pour votre voyage.',
    280,
  );

  const rawStage = cleanStr(obj.stage, 20);
  const inferredStage: ConversationStage =
    rawStage === 'discover' ||
    rawStage === 'options' ||
    rawStage === 'refine' ||
    rawStage === 'ready'
      ? rawStage
      : 'refine';

  const quickQuestions: AgentQuickQuestion[] = [];
  if (Array.isArray(obj.quickQuestions)) {
    for (let i = 0; i < Math.min(8, obj.quickQuestions.length); i++) {
      const rq = obj.quickQuestions[i];
      if (!rq || typeof rq !== 'object') continue;
      const qObj = rq as Record<string, unknown>;
      const question = cleanStr(qObj.question, 120);
      const options = Array.isArray(qObj.options)
        ? qObj.options
            .slice(0, 6)
            .map((o) => cleanStr(o, 76))
            .filter(Boolean)
        : [];
      if (!question || options.length < 2) continue;
      quickQuestions.push({
        id: cleanStr(qObj.id, 30) || `q_${i + 1}`,
        question,
        options,
        ...(qObj.multiSelect === true ? {multiSelect: true} : {}),
      });
    }
  }

  let finalBrief: AgentFinalBrief | undefined;
  if (obj.finalBrief && typeof obj.finalBrief === 'object') {
    const fb = obj.finalBrief as Record<string, unknown>;
    const headline = cleanStr(fb.headline, 110);
    const highlights = Array.isArray(fb.highlights)
      ? fb.highlights
          .slice(0, 5)
          .map((h) => cleanStr(h, 110))
          .filter(Boolean)
      : [];
    const nextTip = cleanStr(fb.nextTip, 130) || undefined;
    if (headline && highlights.length > 0) {
      finalBrief = {
        headline,
        highlights,
        ...(nextTip ? {nextTip} : {}),
        readyToApply: fb.readyToApply !== false,
      };
    }
  }

  const agentReports: AgentReportBadge[] = [];
  if (Array.isArray(obj.agentReports)) {
    for (const r of obj.agentReports.slice(0, 4)) {
      if (!r || typeof r !== 'object') continue;
      const item = r as Record<string, unknown>;
      const idRaw = cleanStr(item.agentId, 20);
      const agentId: Exclude<AgentRoleId, 'team'> =
        idRaw === 'scout' || idRaw === 'transport' || idRaw === 'budget' || idRaw === 'architect'
          ? idRaw
          : 'architect';
      const highlight = cleanStr(item.highlight, 120);
      if (!highlight) continue;
      agentReports.push({
        agentId,
        label: cleanStr(item.label, 40) || getAgentRoleMeta(agentId).label,
        highlight,
      });
    }
  }

  const artifacts: TravelArtifact[] = [];
  if (Array.isArray(obj.artifacts)) {
    for (const rawArt of obj.artifacts.slice(0, 8)) {
      if (!rawArt || typeof rawArt !== 'object') continue;
      const a = rawArt as Record<string, unknown>;
      const type = cleanStr(a.type, 30);

      if (type === 'day_plan' && Array.isArray(a.days)) {
        const days = a.days
          .slice(0, 14)
          .map((d, idx) => {
            const dObj = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
            const stops = Array.isArray(dObj.stops)
              ? dObj.stops
                  .slice(0, 8)
                  .map((s) => {
                    const sObj = s && typeof s === 'object' ? (s as Record<string, unknown>) : {};
                    const name = cleanStr(sObj.name, 120);
                    if (!name) return null;
                    const lat = validLat(sObj.lat);
                    const lng = validLng(sObj.lng);
                    const cost =
                      typeof sObj.estimatedCost === 'number' && sObj.estimatedCost >= 0
                        ? Math.round(sObj.estimatedCost)
                        : undefined;
                    const rawTime = cleanStr(sObj.startTime, 12);
                    const timeMatch = /(\d{1,2})\s*[:hH]\s*(\d{2})/.exec(rawTime);
                    const startTime =
                      timeMatch && Number(timeMatch[1]) <= 23 && Number(timeMatch[2]) <= 59
                        ? `${String(Number(timeMatch[1])).padStart(2, '0')}:${timeMatch[2]}`
                        : undefined;
                    const durationMin =
                      typeof sObj.durationMin === 'number' &&
                      sObj.durationMin >= 15 &&
                      sObj.durationMin <= 720
                        ? Math.round(sObj.durationMin)
                        : undefined;
                    return {
                      name,
                      category: coerceWpCategory(sObj.category),
                      travelMode: coerceTravelMode(sObj.travelMode),
                      tip: cleanStr(sObj.tip, 140),
                      ...(startTime ? {startTime} : {}),
                      ...(durationMin !== undefined ? {durationMin} : {}),
                      ...(cost !== undefined ? {estimatedCost: cost} : {}),
                      ...(lat !== undefined && lng !== undefined ? {lat, lng} : {}),
                    } as DayPlanStopItem;
                  })
                  .filter((x): x is DayPlanStopItem => x !== null)
              : [];
            return {
              dayNumber: Math.max(1, Math.min(30, Math.round(Number(dObj.dayNumber) || idx + 1))),
              theme: cleanStr(dObj.theme, 80) || `Journée ${idx + 1}`,
              stops,
            };
          })
          .filter((d) => d.stops.length > 0);
        if (days.length > 0) {
          artifacts.push({
            type: 'day_plan',
            title: cleanStr(a.title, 80) || 'Programme proposé',
            days,
          });
        }
      } else if (type === 'places' && Array.isArray(a.items)) {
        const items = a.items
          .slice(0, 8)
          .map((p) => {
            const pObj = p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
            const name = cleanStr(pObj.name, 120);
            if (!name) return null;
            const lat = validLat(pObj.lat);
            const lng = validLng(pObj.lng);
            const url = cleanStr(pObj.url, 300);
            return {
              name,
              kind: cleanStr(pObj.kind, 40) || 'Lieu local',
              category: coerceWpCategory(pObj.category),
              tip: cleanStr(pObj.tip, 140),
              ...(cleanStr(pObj.priceHint, 24) ? {priceHint: cleanStr(pObj.priceHint, 24)} : {}),
              ...(cleanStr(pObj.rating, 16) ? {rating: cleanStr(pObj.rating, 16)} : {}),
              ...(typeof pObj.dayNumber === 'number' && pObj.dayNumber >= 1
                ? {dayNumber: Math.min(30, Math.round(pObj.dayNumber))}
                : {}),
              ...(lat !== undefined && lng !== undefined ? {lat, lng} : {}),
              ...(url && /^https?:\/\//i.test(url) ? {url} : {}),
            } as PlaceSuggestionItem;
          })
          .filter((x): x is PlaceSuggestionItem => x !== null);
        if (items.length > 0) {
          artifacts.push({
            type: 'places',
            title: cleanStr(a.title, 80) || 'Lieux recommandés',
            items,
          });
        }
      } else if (type === 'transport' && Array.isArray(a.options)) {
        const options = a.options
          .slice(0, 6)
          .map((o) => {
            const oObj = o && typeof o === 'object' ? (o as Record<string, unknown>) : {};
            const label = cleanStr(oObj.label, 100);
            if (!label) return null;
            const priceEstimate = Math.max(0, Math.round(Number(oObj.priceEstimate) || 0));
            const currency = cleanStr(oObj.currency, 8) || fallbackCurrency;
            const priceLabel =
              cleanStr(oObj.priceLabel, 32) ||
              (priceEstimate > 0 ? `~${priceEstimate} ${currency}` : 'À vérifier');
            return {
              mode: coerceTravelMode(oObj.mode),
              label,
              ...(cleanStr(oObj.provider, 60) ? {provider: cleanStr(oObj.provider, 60)} : {}),
              duration: cleanStr(oObj.duration, 32) || '—',
              priceEstimate,
              priceLabel,
              currency,
              ...(cleanStr(oObj.tip, 130) ? {tip: cleanStr(oObj.tip, 130)} : {}),
              ...(cleanStr(oObj.originLabel, 80)
                ? {originLabel: cleanStr(oObj.originLabel, 80)}
                : {}),
              ...(cleanStr(oObj.destinationLabel, 80)
                ? {destinationLabel: cleanStr(oObj.destinationLabel, 80)}
                : {}),
            } as TransportOptionItem;
          })
          .filter((x): x is TransportOptionItem => x !== null);
        if (options.length > 0) {
          artifacts.push({
            type: 'transport',
            title: cleanStr(a.title, 80) || 'Vols & transports',
            options,
          });
        }
      } else if (type === 'budget_estimate' && Array.isArray(a.items)) {
        const currency = cleanStr(a.currency, 8) || fallbackCurrency;
        const items = a.items
          .slice(0, 8)
          .map((b) => {
            const bObj = b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
            const label = cleanStr(bObj.label, 90);
            const amount = Math.max(0, Math.round(Number(bObj.amount) || 0));
            if (!label || amount <= 0) return null;
            return {
              label,
              category: coerceExpenseCategory(bObj.category),
              amount,
              ...(cleanStr(bObj.note, 90) ? {note: cleanStr(bObj.note, 90)} : {}),
            };
          })
          .filter((x): x is BudgetEstimateArtifact['items'][number] => x !== null);
        if (items.length > 0) {
          artifacts.push({
            type: 'budget_estimate',
            title: cleanStr(a.title, 80) || 'Estimation budget',
            currency,
            items,
          });
        }
      } else if (type === 'checklist' && Array.isArray(a.items)) {
        const items = a.items
          .slice(0, 10)
          .map((i) => cleanStr(i, 120))
          .filter(Boolean);
        const group = a.group === 'packing' ? 'packing' : a.group === 'booking' ? 'booking' : undefined;
        if (items.length > 0) {
          artifacts.push({
            type: 'checklist',
            title: cleanStr(a.title, 80) || 'Check-list pratique',
            items,
            ...(group ? {group} : {}),
          });
        }
      } else if (type === 'lodging_compare' && Array.isArray(a.listings)) {
        const coercePlatform = (rawP: unknown): LodgingPlatformName => {
          const s = cleanStr(rawP, 30).toLowerCase();
          if (s.includes('airbnb')) return 'Airbnb';
          if (s.includes('booking')) return 'Booking';
          if (s.includes('vrbo') || s.includes('abritel')) return 'Vrbo';
          if (s.includes('expedia')) return 'Expedia';
          if (s.includes('google')) return 'Google Hôtels';
          return 'Direct';
        };
        const listings = a.listings
          .slice(0, 12)
          .map((item, idx) => {
            const it = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
            const name = cleanStr(it.name, 120);
            if (!name) return null;
            const pricePerNightCad = Math.max(0, Math.round(Number(it.pricePerNightCad) || 0));
            const priceLabel =
              cleanStr(it.priceLabel, 36) ||
              (pricePerNightCad > 0 ? `${pricePerNightCad} $ CAD / nuit` : 'Prix à vérifier');
            const lat = validLat(it.lat);
            const lng = validLng(it.lng);
            const url = cleanStr(it.url, 360);
            return {
              name,
              ...(cleanStr(it.neighborhood, 60) ? {neighborhood: cleanStr(it.neighborhood, 60)} : {}),
              platform: coercePlatform(it.platform),
              lodgingType: cleanStr(it.lodgingType, 40) || 'Hébergement',
              pricePerNightCad,
              priceLabel,
              ...(cleanStr(it.rating, 16) ? {rating: cleanStr(it.rating, 16)} : {}),
              highlight: cleanStr(it.highlight, 150) || 'Bien situé',
              ...(cleanStr(it.cancellation, 100) ? {cancellation: cleanStr(it.cancellation, 100)} : {}),
              ...(url && /^https?:\/\//i.test(url) ? {url} : {}),
              ...(lat !== undefined && lng !== undefined ? {lat, lng} : {}),
              featured: typeof it.featured === 'boolean' ? it.featured : idx < 3,
            } as LodgingListingItem;
          })
          .filter((x): x is LodgingListingItem => x !== null);
        if (listings.length > 0) {
          artifacts.push({
            type: 'lodging_compare',
            title: cleanStr(a.title, 90) || 'Logements comparés (Airbnb, Booking, Hôtels)',
            destination: cleanStr(a.destination, 90) || '',
            ...(cleanStr(a.checkIn, 16) ? {checkIn: cleanStr(a.checkIn, 16)} : {}),
            ...(cleanStr(a.checkOut, 16) ? {checkOut: cleanStr(a.checkOut, 16)} : {}),
            listings,
          });
        }
      } else if (type === 'events' && Array.isArray(a.items)) {
        const coerceEventCat = (rawC: unknown): EventCategoryKind => {
          const s = cleanStr(rawC, 24).toLowerCase();
          if (s === 'concert' || s === 'festival' || s === 'show' || s === 'sport' || s === 'exhibition') {
            return s;
          }
          return 'other';
        };
        const items = a.items
          .slice(0, 8)
          .map((ev) => {
            const eObj = ev && typeof ev === 'object' ? (ev as Record<string, unknown>) : {};
            const title = cleanStr(eObj.title, 120);
            if (!title) return null;
            const lat = validLat(eObj.lat);
            const lng = validLng(eObj.lng);
            const ticketUrl = cleanStr(eObj.ticketUrl, 360);
            return {
              title,
              category: coerceEventCat(eObj.category),
              who: cleanStr(eObj.who, 120) || 'Programmation locale',
              when: cleanStr(eObj.when, 100) || 'Horaires à confirmer',
              venue: cleanStr(eObj.venue, 110) || 'Lieu à confirmer',
              ...(cleanStr(eObj.address, 140) ? {address: cleanStr(eObj.address, 140)} : {}),
              priceCad: cleanStr(eObj.priceCad, 50) || 'Voir billetterie ($ CAD)',
              ticketSeller: cleanStr(eObj.ticketSeller, 80) || 'Billetterie officielle',
              ...(ticketUrl && /^https?:\/\//i.test(ticketUrl) ? {ticketUrl} : {}),
              ...(cleanStr(eObj.bookingTip, 150) ? {bookingTip: cleanStr(eObj.bookingTip, 150)} : {}),
              ...(lat !== undefined && lng !== undefined ? {lat, lng} : {}),
            } as EventDetailItem;
          })
          .filter((x): x is EventDetailItem => x !== null);
        if (items.length > 0) {
          artifacts.push({
            type: 'events',
            title: cleanStr(a.title, 90) || 'Concerts, spectacles & événements',
            items,
          });
        }
      } else if (type === 'trip_options' && Array.isArray(a.options)) {
        const parsedOptions: TripOptionProposal[] = [];
        for (let oi = 0; oi < Math.min(3, a.options.length); oi++) {
          const ro = a.options[oi];
          if (!ro || typeof ro !== 'object') continue;
          const o = ro as Record<string, unknown>;
          const title = cleanStr(o.title, 90);
          if (!title) continue;
          const bObj =
            o.budgetBreakdown && typeof o.budgetBreakdown === 'object'
              ? (o.budgetBreakdown as Record<string, unknown>)
              : {};
          const transport = Math.max(0, Math.round(Number(bObj.transport) || 0));
          const lodging = Math.max(0, Math.round(Number(bObj.lodging) || 0));
          const food = Math.max(0, Math.round(Number(bObj.food) || 0));
          const activities = Math.max(0, Math.round(Number(bObj.activities) || 0));
          const sumBreakdown = transport + lodging + food + activities;
          const totalBudgetCad = Math.max(
            sumBreakdown,
            Math.round(Number(o.totalBudgetCad) || sumBreakdown || 1200),
          );
          const lat = validLat(o.centerLat);
          const lng = validLng(o.centerLng);
          const days = Array.isArray(o.days)
            ? o.days
                .slice(0, 14)
                .map((d, dIdx) => {
                  const dObj = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
                  const stops = Array.isArray(dObj.stops)
                    ? dObj.stops
                        .slice(0, 8)
                        .map((s) => {
                          const sObj =
                            s && typeof s === 'object' ? (s as Record<string, unknown>) : {};
                          const sName = cleanStr(sObj.name, 120);
                          if (!sName) return null;
                          const sLat = validLat(sObj.lat);
                          const sLng = validLng(sObj.lng);
                          const cost =
                            typeof sObj.estimatedCost === 'number' && sObj.estimatedCost >= 0
                              ? Math.round(sObj.estimatedCost)
                              : undefined;
                          const rawTime = cleanStr(sObj.startTime, 12);
                          const timeMatch = /(\d{1,2})\s*[:hH]\s*(\d{2})/.exec(rawTime);
                          const startTime =
                            timeMatch && Number(timeMatch[1]) <= 23 && Number(timeMatch[2]) <= 59
                              ? `${String(Number(timeMatch[1])).padStart(2, '0')}:${timeMatch[2]}`
                              : undefined;
                          const durationMin =
                            typeof sObj.durationMin === 'number' &&
                            sObj.durationMin >= 15 &&
                            sObj.durationMin <= 720
                              ? Math.round(sObj.durationMin)
                              : undefined;
                          return {
                            name: sName,
                            category: coerceWpCategory(sObj.category),
                            travelMode: coerceTravelMode(sObj.travelMode),
                            tip: cleanStr(sObj.tip, 140),
                            ...(startTime ? {startTime} : {}),
                            ...(durationMin !== undefined ? {durationMin} : {}),
                            ...(cost !== undefined ? {estimatedCost: cost} : {}),
                            ...(sLat !== undefined && sLng !== undefined ? {lat: sLat, lng: sLng} : {}),
                          } as DayPlanStopItem;
                        })
                        .filter((x): x is DayPlanStopItem => x !== null)
                    : [];
                  return {
                    dayNumber: Math.max(1, Math.min(30, Math.round(Number(dObj.dayNumber) || dIdx + 1))),
                    theme: cleanStr(dObj.theme, 80) || `Jour ${dIdx + 1}`,
                    stops,
                  };
                })
                .filter((d) => d.stops.length > 0)
            : [];

          parsedOptions.push({
            id: cleanStr(o.id, 30) || `opt_${oi + 1}`,
            title,
            angle: cleanStr(o.angle, 60) || `Option ${oi + 1}`,
            whyItFits: cleanStr(o.whyItFits, 220),
            destination: cleanStr(o.destination, 100) || title,
            durationDays: Math.max(1, Math.min(30, Math.round(Number(o.durationDays) || days.length || 4))),
            totalBudgetCad,
            budgetCurrency: 'CAD',
            budgetBreakdown: {transport, lodging, food, activities},
            transportSummary: cleanStr(o.transportSummary, 160),
            highlights: Array.isArray(o.highlights)
              ? o.highlights
                  .slice(0, 4)
                  .map((h) => cleanStr(h, 110))
                  .filter(Boolean)
              : [],
            tradeOff: cleanStr(o.tradeOff, 180),
            ...(lat !== undefined && lng !== undefined ? {center: {lat, lng}} : {}),
            days,
            checklist: Array.isArray(o.checklist)
              ? o.checklist
                  .slice(0, 8)
                  .map((c) => cleanStr(c, 110))
                  .filter(Boolean)
              : [],
          });
        }
        if (parsedOptions.length > 0) {
          artifacts.push({
            type: 'trip_options',
            title: cleanStr(a.title, 80) || '3 propositions réfléchies',
            options: parsedOptions,
          });
        }
      }
    }
  }

  const actions: AgentAppAction[] = [];
  if (Array.isArray(obj.actions)) {
    for (let i = 0; i < Math.min(6, obj.actions.length); i++) {
      const rawAct = obj.actions[i];
      if (!rawAct || typeof rawAct !== 'object') continue;
      const act = rawAct as Record<string, unknown>;
      const type = cleanStr(act.type, 30);
      const label = cleanStr(act.label, 52);
      const payload =
        act.payload && typeof act.payload === 'object'
          ? (act.payload as Record<string, unknown>)
          : {};
      const id = `act_${i}_${type}`;

      if (type === 'create_trip') {
        const dest = cleanStr(payload.destination, 120);
        if (!dest) continue;
        const today = new Date().toISOString().slice(0, 10);
        const lat = validLat(payload.centerLat);
        const lng = validLng(payload.centerLng);
        actions.push({
          id,
          type: 'create_trip',
          label: label || `Créer « ${dest} »`,
          payload: {
            title: cleanStr(payload.title, 100) || dest,
            destination: dest,
            startDate: cleanStr(payload.startDate, 20) || today,
            endDate: cleanStr(payload.endDate, 20) || today,
            budgetTarget: Math.max(0, Math.round(Number(payload.budgetTarget) || 1200)),
            budgetCurrency: cleanStr(payload.budgetCurrency, 8) || fallbackCurrency,
            ...(lat !== undefined && lng !== undefined ? {center: {lat, lng}} : {}),
          },
        });
      } else if (type === 'update_trip') {
        const title = cleanStr(payload.title, 100) || undefined;
        const destination = cleanStr(payload.destination, 120) || undefined;
        const startDate = cleanStr(payload.startDate, 20) || undefined;
        const endDate = cleanStr(payload.endDate, 20) || undefined;
        const budgetTarget =
          typeof payload.budgetTarget === 'number' && payload.budgetTarget > 0
            ? Math.round(payload.budgetTarget)
            : undefined;
        const budgetCurrency = cleanStr(payload.budgetCurrency, 8) || undefined;
        if (!title && !destination && !startDate && !endDate && !budgetTarget && !budgetCurrency) {
          continue;
        }
        actions.push({
          id,
          type: 'update_trip',
          label:
            label ||
            (budgetTarget
              ? `Budget cible ${budgetTarget} ${budgetCurrency || fallbackCurrency}`
              : 'Mettre à jour le voyage'),
          payload: {
            ...(title ? {title} : {}),
            ...(destination ? {destination} : {}),
            ...(startDate ? {startDate} : {}),
            ...(endDate ? {endDate} : {}),
            ...(budgetTarget !== undefined ? {budgetTarget} : {}),
            ...(budgetCurrency ? {budgetCurrency} : {}),
          },
        });
      } else if (type === 'remove_stop') {
        const stopName = cleanStr(payload.stopName, 120);
        if (!stopName) continue;
        actions.push({
          id,
          type: 'remove_stop',
          label: label || `Retirer ${stopName}`,
          payload: {stopName},
        });
      } else if (type === 'optimize_itinerary') {
        const dayNumber =
          typeof payload.dayNumber === 'number' && payload.dayNumber >= 1
            ? Math.min(30, Math.round(payload.dayNumber))
            : undefined;
        actions.push({
          id,
          type: 'optimize_itinerary',
          label: label || (dayNumber ? `Optimiser Jour ${dayNumber}` : 'Optimiser l’ordre'),
          payload: dayNumber ? {dayNumber} : {},
        });
      } else if (type === 'add_checklist_items') {
        const rawItems = Array.isArray(payload.items)
          ? payload.items
          : Array.isArray(payload.checklistItems)
            ? payload.checklistItems
            : [];
        const defaultGroup = payload.checklistGroup === 'packing' ? 'packing' : 'booking';
        const items = rawItems
          .slice(0, 10)
          .map((item) => {
            if (typeof item === 'string') {
              const lbl = cleanStr(item, 140);
              return lbl ? {label: lbl, group: defaultGroup as 'booking' | 'packing'} : null;
            }
            if (item && typeof item === 'object') {
              const itObj = item as Record<string, unknown>;
              const lbl = cleanStr(itObj.label, 140);
              if (!lbl) return null;
              return {
                label: lbl,
                group: (itObj.group === 'packing' ? 'packing' : defaultGroup) as
                  | 'booking'
                  | 'packing',
              };
            }
            return null;
          })
          .filter((x): x is {label: string; group: 'booking' | 'packing'} => x !== null);
        if (items.length === 0) continue;
        actions.push({
          id,
          type: 'add_checklist_items',
          label: label || `+ ${items.length} tâches dans Prépa`,
          payload: {items},
        });
      } else if (type === 'trace_route') {
        const originLabel = cleanStr(payload.originLabel, 90);
        const destinationLabel = cleanStr(payload.destinationLabel, 90);
        if (!originLabel || !destinationLabel) continue;
        actions.push({
          id,
          type: 'trace_route',
          label: label || `Tracer ${originLabel} → ${destinationLabel}`,
          payload: {
            originLabel,
            destinationLabel,
            travelMode: coerceTravelMode(payload.travelMode),
            originLat: validLat(payload.originLat),
            originLng: validLng(payload.originLng),
            destinationLat: validLat(payload.destinationLat),
            destinationLng: validLng(payload.destinationLng),
          },
        });
      } else if (type === 'focus_map') {
        const lat = validLat(payload.lat);
        const lng = validLng(payload.lng);
        if (lat === undefined || lng === undefined) continue;
        actions.push({
          id,
          type: 'focus_map',
          label: label || 'Voir sur la carte',
          payload: {
            label: cleanStr(payload.label, 80) || label || 'Lieu',
            lat,
            lng,
            zoom: typeof payload.zoom === 'number' ? Math.max(5, Math.min(17, payload.zoom)) : 13,
          },
        });
      } else if (type === 'save_note') {
        const title = cleanStr(payload.title, 100);
        const content = cleanStr(payload.content, 4000);
        if (!title || !content) continue;
        actions.push({
          id,
          type: 'save_note',
          label: label || 'Sauver en note',
          payload: {
            title,
            content,
            category: coerceNoteCategory(payload.category),
            tags: Array.isArray(payload.tags)
              ? payload.tags.slice(0, 6).map((t) => cleanStr(t, 30)).filter(Boolean)
              : ['ia'],
          },
        });
      } else if (type === 'cache_offline') {
        actions.push({
          id,
          type: 'cache_offline',
          label: label || 'Sauver hors-ligne',
        });
      }
    }
  }

  const followUps: AgentFollowUpChip[] = [];
  if (Array.isArray(obj.followUps)) {
    for (const rawChip of obj.followUps.slice(0, 3)) {
      if (!rawChip || typeof rawChip !== 'object') continue;
      const c = rawChip as Record<string, unknown>;
      const label = cleanStr(c.label, 38);
      const prompt = cleanStr(c.prompt, 240);
      if (!label || !prompt) continue;
      followUps.push({label, prompt, agent: 'team'});
    }
  }

  const hasTripOptions = artifacts.some((a) => a.type === 'trip_options');

  const finalStage: ConversationStage = hasTripOptions
    ? 'options'
    : finalBrief && artifacts.length > 0
      ? 'ready'
      : quickQuestions.length > 0 && artifacts.length === 0
        ? 'discover'
        : inferredStage;

  // Synthesize a clean finalBrief automatically when ready with >= 2 artifacts (but NOT when comparing 3 options)
  let resolvedBrief = hasTripOptions ? undefined : finalBrief;
  if (!hasTripOptions && !resolvedBrief && (finalStage === 'ready' || artifacts.length >= 2)) {
    const stats = computeArtifactBriefStats(artifacts, fallbackCurrency);
    const autoHighlights: string[] = [];
    if (stats.stopsCount > 0) {
      autoHighlights.push(
        `${stats.stopsCount} étapes horodatées sur ${Math.max(1, stats.daysCount)} jour${stats.daysCount > 1 ? 's' : ''}`,
      );
    } else if (stats.placesCount > 0) {
      autoHighlights.push(`${stats.placesCount} adresses sélectionnées`);
    }
    if (stats.transportCount > 0) {
      autoHighlights.push(`${stats.transportCount} options de transport comparées`);
    }
    if (stats.budgetTotal > 0) {
      autoHighlights.push(`Budget estimé : ~${stats.budgetTotal} ${stats.budgetCurrency}`);
    }
    if (stats.checklistCount > 0) {
      autoHighlights.push(`${stats.checklistCount} tâches de préparation prêtes`);
    }
    if (autoHighlights.length >= 2) {
      resolvedBrief = {
        headline: 'Dossier voyage prêt à appliquer',
        highlights: autoHighlights,
        readyToApply: true,
      };
    }
  }

  return {
    summary,
    agent: 'team',
    stage: hasTripOptions ? 'options' : resolvedBrief ? 'ready' : finalStage,
    agentReports,
    quickQuestions,
    ...(resolvedBrief ? {finalBrief: resolvedBrief} : {}),
    artifacts,
    actions,
    followUps:
      followUps.length > 0 ? followUps : buildFallbackFollowUps(finalStage, artifacts),
  };
}

export interface ArtifactTabSummary {
  index: number;
  type: TravelArtifact['type'];
  label: string;
  badge: string;
  tone: 'blue' | 'green' | 'amber' | 'purple';
}

export function summarizeArtifactTab(art: TravelArtifact, index: number): ArtifactTabSummary {
  if (art.type === 'day_plan') {
    const stops = art.days.reduce((sum, d) => sum + d.stops.length, 0);
    return {
      index,
      type: art.type,
      label: 'Programme',
      badge: `${art.days.length}j · ${stops}`,
      tone: 'blue',
    };
  }
  if (art.type === 'places') {
    return {
      index,
      type: art.type,
      label: 'Lieux',
      badge: `${art.items.length}`,
      tone: 'green',
    };
  }
  if (art.type === 'transport') {
    return {
      index,
      type: art.type,
      label: 'Transports',
      badge: `${art.options.length}`,
      tone: 'blue',
    };
  }
  if (art.type === 'budget_estimate') {
    const total = Math.round(art.items.reduce((sum, item) => sum + item.amount, 0));
    return {
      index,
      type: art.type,
      label: 'Budget',
      badge: total > 0 ? `${total} ${art.currency}` : `${art.items.length}`,
      tone: 'amber',
    };
  }
  if (art.type === 'lodging_compare') {
    return {
      index,
      type: art.type,
      label: 'Logements',
      badge: `${art.listings.length} dispos`,
      tone: 'purple',
    };
  }
  if (art.type === 'events') {
    return {
      index,
      type: art.type,
      label: 'Événements',
      badge: `${art.items.length}`,
      tone: 'amber',
    };
  }
  if (art.type === 'trip_options') {
    return {
      index,
      type: art.type,
      label: '3 options',
      badge: `${art.options.length}`,
      tone: 'purple',
    };
  }
  return {
    index,
    type: art.type,
    label: 'Prépa',
    badge: `${art.items.length}`,
    tone: 'purple',
  };
}

export interface DepartureOrigin {
  label: string;
  lat?: number;
  lng?: number;
  source: 'gps' | 'custom' | 'map';
}

/**
 * Builds an origin-aware French prompt when the user selects a destination point on the map.
 * Phrased so server grounding immediately gathers places, transport prices from the departure origin,
 * and a realistic budget/checklist in one pass.
 */
export function buildMapPointTripPrompt(
  destination: {label: string; lat?: number; lng?: number},
  departureOrigin?: DepartureOrigin | null,
): string {
  const destLabel = destination.label.trim() || 'ce lieu sur la carte';
  const coordsPart =
    typeof destination.lat === 'number' && typeof destination.lng === 'number'
      ? ` (${destination.lat.toFixed(4)}, ${destination.lng.toFixed(4)})`
      : '';
  const originLabel = departureOrigin?.label?.trim();
  const originPart = originLabel
    ? ` au départ de ${originLabel}${
        typeof departureOrigin?.lat === 'number' && typeof departureOrigin?.lng === 'number'
          ? ` (${departureOrigin.lat.toFixed(4)}, ${departureOrigin.lng.toFixed(4)})`
          : ''
      }`
    : '';
  return `Planifie un voyage complet prêt à partir vers ${destLabel}${coordsPart}${originPart} : options et prix de transport depuis mon point de départ, étapes horodatées jour par jour sur place, bonnes adresses, budget chiffré et checklist Prépa.`;
}

export interface CircuitMapPoint {
  id: string;
  label: string;
  lat: number;
  lng: number;
}

/**
 * Builds an origin-aware multi-stop circuit prompt from an ordered list of points picked on the map.
 */
export function buildMultiPointCircuitPrompt(
  points: CircuitMapPoint[],
  departureOrigin?: DepartureOrigin | null,
): string {
  const valid = points.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng),
  );
  if (valid.length === 0) {
    return buildMapPointTripPrompt({label: 'ce lieu sur la carte'}, departureOrigin);
  }
  if (valid.length === 1) {
    return buildMapPointTripPrompt(valid[0], departureOrigin);
  }

  const orderedList = valid
    .map(
      (p, idx) =>
        `${idx + 1}. ${p.label.trim() || `Étape ${idx + 1}`} (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})`,
    )
    .join(' → ');

  const originLabel = departureOrigin?.label?.trim();
  const originPart = originLabel
    ? ` au départ de ${originLabel}${
        typeof departureOrigin?.lat === 'number' && typeof departureOrigin?.lng === 'number'
          ? ` (${departureOrigin.lat.toFixed(4)}, ${departureOrigin.lng.toFixed(4)})`
          : ''
      }`
    : '';

  return `Planifie un circuit multi-étapes complet prêt à partir${originPart} passant dans l'ordre par ces ${valid.length} points sur la carte : ${orderedList}. Inclus les liaisons et temps de trajet optimisés entre chaque étape, un programme horodaté jour par jour, les bonnes adresses sur chaque étape, un budget chiffré et une checklist Prépa.`;
}

/**
 * Deterministically builds an ordered, deduplicated list of mutating app actions
 * to auto-apply immediately after an AI response so the AI manages the trip autonomously.
 */
export function buildAutoApplyActions(
  artifacts: TravelArtifact[],
  actions: AgentAppAction[],
): AgentAppAction[] {
  // Never auto-apply when presenting 3 distinct trip options — let the traveler compare and choose first!
  if (artifacts.some((a) => a.type === 'trip_options')) {
    return [];
  }

  const ordered: AgentAppAction[] = [];

  // 1. Trip creation / updates first
  for (const act of actions) {
    if (act.type === 'create_trip') ordered.push(act);
  }
  for (const act of actions) {
    if (act.type === 'update_trip') ordered.push(act);
  }

  // 2. Day replacements from explicit actions
  const replacedDays = new Set<number>();
  for (const act of actions) {
    if (act.type === 'replace_day_stops') {
      replacedDays.add(act.payload.dayNumber);
      ordered.push(act);
    }
  }

  // 3. Stops synthesized from day_plan (preferred) or places artifacts (no duplicates)
  const hasDayPlan = artifacts.some((a) => a.type === 'day_plan');
  const synthesizedStops: Array<{
    name: string;
    dayNumber: number;
    travelMode: TravelMode;
    category: WaypointCategory;
    lat?: number;
    lng?: number;
    notes?: string;
    startTime?: string;
    durationMin?: number;
  }> = [];
  const seenStopKeys = new Set<string>();

  for (const art of artifacts) {
    if (art.type === 'day_plan') {
      for (const day of art.days) {
        if (replacedDays.has(day.dayNumber)) continue;
        for (const s of day.stops) {
          const k = `${day.dayNumber}:${s.name.trim().toLowerCase()}`;
          if (seenStopKeys.has(k)) continue;
          seenStopKeys.add(k);
          synthesizedStops.push({
            name: s.name,
            dayNumber: day.dayNumber,
            travelMode: s.travelMode,
            category: s.category,
            lat: s.lat,
            lng: s.lng,
            notes: s.tip,
            ...(s.startTime ? {startTime: s.startTime} : {}),
            ...(s.durationMin ? {durationMin: s.durationMin} : {}),
          });
        }
      }
    } else if (art.type === 'places' && !hasDayPlan) {
      art.items.forEach((p, idx) => {
        const dNum = p.dayNumber ?? Math.min(idx + 1, 3);
        if (replacedDays.has(dNum)) return;
        const k = `${dNum}:${p.name.trim().toLowerCase()}`;
        if (seenStopKeys.has(k)) return;
        seenStopKeys.add(k);
        synthesizedStops.push({
          name: p.name,
          dayNumber: dNum,
          travelMode: p.category === 'hike' ? 'HIKING' : 'WALKING',
          category: p.category,
          lat: p.lat,
          lng: p.lng,
          notes: p.tip,
        });
      });
    }
  }

  if (synthesizedStops.length > 0) {
    ordered.push({
      id: 'auto_add_stops',
      type: 'add_stops',
      label: `Programme (${synthesizedStops.length} ét.)`,
      payload: {stops: synthesizedStops},
    });
  } else {
    for (const act of actions) {
      if (act.type === 'add_stops') ordered.push(act);
    }
  }

  // 4. Stop removals & route optimization
  for (const act of actions) {
    if (act.type === 'remove_stop') ordered.push(act);
  }
  for (const act of actions) {
    if (act.type === 'optimize_itinerary') ordered.push(act);
  }

  // 5. Expenses from budget_estimate artifacts + explicit add_expenses (deduplicated by title)
  const mergedExpenses: Array<{
    title: string;
    category: ExpenseCategory;
    amount: number;
    currency: string;
  }> = [];
  const seenExpenseTitles = new Set<string>();

  for (const art of artifacts) {
    if (art.type !== 'budget_estimate') continue;
    for (const item of art.items) {
      const key = item.label.trim().toLowerCase();
      if (!key || item.amount <= 0 || seenExpenseTitles.has(key)) continue;
      seenExpenseTitles.add(key);
      mergedExpenses.push({
        title: item.label,
        category: item.category,
        amount: item.amount,
        currency: art.currency,
      });
    }
  }
  for (const act of actions) {
    if (act.type !== 'add_expenses') continue;
    for (const item of act.payload.expenses) {
      const key = item.title.trim().toLowerCase();
      if (!key || item.amount <= 0 || seenExpenseTitles.has(key)) continue;
      seenExpenseTitles.add(key);
      mergedExpenses.push(item);
    }
  }
  if (mergedExpenses.length > 0) {
    ordered.push({
      id: 'auto_add_expenses',
      type: 'add_expenses',
      label: `Budget (${mergedExpenses.length})`,
      payload: {expenses: mergedExpenses},
    });
  }

  // 6. Checklist items from checklist artifacts + explicit add_checklist_items (deduplicated)
  const mergedChecklist: Array<{label: string; group: 'booking' | 'packing'}> = [];
  const seenCheck = new Set<string>();
  for (const art of artifacts) {
    if (art.type !== 'checklist') continue;
    const grp = art.group ?? 'booking';
    for (const lbl of art.items) {
      const k = lbl.trim().toLowerCase();
      if (!k || seenCheck.has(k)) continue;
      seenCheck.add(k);
      mergedChecklist.push({label: lbl.trim(), group: grp});
    }
  }
  for (const act of actions) {
    if (act.type !== 'add_checklist_items') continue;
    for (const it of act.payload.items) {
      const k = it.label.trim().toLowerCase();
      if (!k || seenCheck.has(k)) continue;
      seenCheck.add(k);
      mergedChecklist.push(it);
    }
  }
  if (mergedChecklist.length > 0) {
    ordered.push({
      id: 'auto_add_checklist',
      type: 'add_checklist_items',
      label: `Prépa (${mergedChecklist.length})`,
      payload: {items: mergedChecklist},
    });
  }

  // 7. Saved notes
  for (const act of actions) {
    if (act.type === 'save_note') ordered.push(act);
  }

  return ordered;
}

export function summarizeAutoAppliedActions(executed: AgentAppAction[]): string {
  const parts: string[] = [];
  let stopsAdded = 0;
  let expensesAdded = 0;
  let checksAdded = 0;
  let removed = 0;
  let updatedTrip = false;
  let optimized = false;
  let notesSaved = 0;

  for (const act of executed) {
    if (act.type === 'create_trip') parts.push('Voyage créé');
    else if (act.type === 'update_trip') updatedTrip = true;
    else if (act.type === 'add_stops') stopsAdded += act.payload.stops.length;
    else if (act.type === 'replace_day_stops') stopsAdded += act.payload.stops.length;
    else if (act.type === 'remove_stop') removed += 1;
    else if (act.type === 'optimize_itinerary') optimized = true;
    else if (act.type === 'add_expenses') expensesAdded += act.payload.expenses.length;
    else if (act.type === 'add_checklist_items') checksAdded += act.payload.items.length;
    else if (act.type === 'save_note') notesSaved += 1;
  }

  if (stopsAdded > 0) parts.push(`${stopsAdded} étape${stopsAdded > 1 ? 's' : ''}`);
  if (removed > 0) parts.push(`${removed} retirée${removed > 1 ? 's' : ''}`);
  if (optimized) parts.push('ordre optimisé');
  if (expensesAdded > 0) parts.push(`${expensesAdded} poste${expensesAdded > 1 ? 's' : ''} budget`);
  if (checksAdded > 0) parts.push(`${checksAdded} tâche${checksAdded > 1 ? 's' : ''} Prépa`);
  if (updatedTrip) parts.push('infos mises à jour');
  if (notesSaved > 0) parts.push(`${notesSaved} note${notesSaved > 1 ? 's' : ''}`);

  return parts.join(' · ');
}


