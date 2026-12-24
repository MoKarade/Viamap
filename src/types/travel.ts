export type TravelMode = 'HIKING' | 'WALKING' | 'BICYCLING' | 'DRIVING' | 'TRANSIT' | 'FLIGHT';

export type TripStatus = 'draft' | 'planned' | 'active' | 'completed';

export type WaypointCategory =
  | 'hike'
  | 'sight'
  | 'hotel'
  | 'restaurant'
  | 'transport'
  | 'flight'
  | 'other';

export type NoteCategory = 'note' | 'research' | 'booking' | 'checklist';

export type ExpenseCategory =
  | 'flight'
  | 'lodging'
  | 'food'
  | 'transport'
  | 'activity'
  | 'gear'
  | 'other';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface TrackPoint {
  lat: number;
  lng: number;
  ele?: number;
  ts?: string;
}

export interface Trip {
  id: string;
  ownerId: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  status: TripStatus;
  budgetCurrency: string;
  budgetTarget: number;
  summary?: string;
  offlineCached: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Waypoint {
  id: string;
  ownerId: string;
  tripId: string;
  name: string;
  address?: string;
  category: WaypointCategory;
  lat: number;
  lng: number;
  dayNumber: number;
  travelMode: TravelMode;
  notes?: string;
  placeId?: string;
  estimatedCost?: number;
  startTime?: string;
  durationMin?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TripNote {
  id: string;
  ownerId: string;
  tripId: string;
  title: string;
  content: string;
  category: NoteCategory;
  tags: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RecordedTrack {
  id: string;
  ownerId: string;
  tripId: string;
  name: string;
  sourceFormat: 'takeout' | 'gpx' | 'geojson' | 'live';
  travelMode: TravelMode;
  distanceKm: number;
  elevationGainM: number;
  elevationLossM?: number;
  durationMinutes: number;
  pointCount: number;
  startedAt?: string;
  endedAt?: string;
  sampledPoints: TrackPoint[];
  fullPoints?: TrackPoint[];
  createdAt?: unknown;
}

export interface Expense {
  id: string;
  ownerId: string;
  tripId: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  currency: string;
  date: string;
  sourceRef?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RouteEndpoint {
  label: string;
  lat?: number;
  lng?: number;
  placeId?: string;
}

export interface RouteCostItem {
  label: string;
  amountCad: number;
  note?: string;
}

export interface RouteOptionDetail {
  id: string;
  title: string;
  badge?: string;
  subtitle: string;
  travelMode: TravelMode;
  distanceMeters: number;
  durationMillis: number;
  doorToDoorMillis?: number;
  estimatedCostCad: number;
  costRangeCad?: [number, number];
  costLabel: string;
  costBreakdown: RouteCostItem[];
  co2Kg?: number;
  calories?: number;
  elevationGainM?: number;
  highlights: string[];
  stepsSummary?: string[];
  path?: LatLngPoint[];
  isRealAlternative?: boolean;
}

export interface ModeQuickEstimate {
  mode: TravelMode;
  durationMillis: number;
  estimatedCostCad: number;
  costLabel: string;
  feasible: boolean;
}

export interface ComputedRouteSummary {
  distanceMeters: number;
  durationMillis: number;
  travelMode: TravelMode;
  originLabel: string;
  destinationLabel: string;
  elevationGainM?: number;
  co2Kg?: number;
  flightPath?: LatLngPoint[];
  stepsSummary?: string[];
  options?: RouteOptionDetail[];
  selectedOptionId?: string;
  modeEstimates?: Partial<Record<TravelMode, ModeQuickEstimate>>;
  usedFallbackGeometry?: boolean;
}

export interface CitationLink {
  title: string;
  url: string;
  kind: 'web' | 'place';
  snippets?: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: 'maps' | 'search' | 'planner' | 'deep_think';
  agent?: 'team' | 'scout' | 'transport' | 'budget' | 'architect';
  stage?: 'discover' | 'options' | 'refine' | 'ready';
  agentReports?: Array<{
    agentId: 'scout' | 'transport' | 'budget' | 'architect';
    label: string;
    highlight: string;
  }>;
  quickQuestions?: Array<{
    id: string;
    question: string;
    options: string[];
    multiSelect?: boolean;
  }>;
  answeredChoices?: Record<string, string[]>;
  finalBrief?: {
    headline: string;
    highlights: string[];
    nextTip?: string;
    readyToApply: boolean;
  };
  artifacts?: unknown[];
  actions?: unknown[];
  followUps?: Array<{
    label: string;
    prompt: string;
    agent?: 'team' | 'scout' | 'transport' | 'budget' | 'architect';
  }>;
  thoughts?: string[];
  citations?: CitationLink[];
  autoAppliedSummary?: string;
  createdAt: string;
}

export interface SemanticMatch {
  id: string;
  title: string;
  type: string;
  snippet: string;
  score: number;
}
