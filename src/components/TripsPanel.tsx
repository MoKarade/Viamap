import React, {useEffect, useMemo, useState} from 'react';
import {
  Bed,
  Bike,
  Calendar,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  ExternalLink,
  FileEdit,
  Footprints,
  HardDrive,
  History,
  ListChecks,
  Mail,
  MapPin,
  Mountain,
  Navigation,
  Plane,
  Play,
  Plus,
  Snowflake,
  Sparkles,
  Sun,
  TrainFront,
  Trash2,
  Undo2,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import type {
  Expense,
  ExpenseCategory,
  LatLngPoint,
  TravelMode,
  Trip,
  Waypoint,
  WaypointCategory,
} from '../types/travel';
import {getExpenseCategoryLabel} from '../utils/budget';
import {
  convertCurrency,
  FALLBACK_RATES_EUR,
  formatCad,
  formatExchangeRateBadge,
  normalizeCurrencyCode,
} from '../utils/currency';
import type {AgentRoleId, DepartureOrigin} from '../utils/travelAgents';
import {
  formatTripDateRangeFr,
  formatTripDisplayTitle,
  getTravelModeLabelFr,
  getTripDurationDays,
  groupWaypointsByDay,
} from '../utils/tripPlanner';
import {
  loadManualBookedIds,
  resolveItemBookingStatus,
  saveManualBookedIds,
} from '../utils/bookingStatus';
import {
  buildDefaultTripChecklist,
  computeDailyBudgetStats,
  computeLegDistanceKm,
  computeTripCountdown,
  computeTripReadiness,
  formatDistanceShort,
  getWaypointCategoryLabelFr,
  type TripChecklistItem,
} from '../utils/tripInsights';
import {
  buildGoogleMapsDayUrl,
  buildGoogleMapsLegDirectionsUrl,
  buildGoogleMapsPlaceUrl,
  computeDayScheduleSummary,
  estimateLegTravelMinutes,
  formatDurationMin,
} from '../utils/tripSchedule';
import type {ExtractedBooking} from './WorkspacePanel';
import {
  buildWeatherAdaptPrompt,
  type TripWeatherPayload,
  type WeatherIconKind,
} from '../utils/weather';
import {
  buildTripElevationBatch,
  buildTripElevationSignature,
  computeTripDailyMetricsSummary,
  formatElevationMeters,
} from '../utils/tripElevation';
import type {AiChangeHistoryEntry} from '../utils/aiHistory';
import {computeDoorToDoorComparison} from '../utils/doorToDoor';
import {DepartureOriginBar} from './DepartureOriginBar';
import {DoorToDoorCard} from './DoorToDoorCard';
import {ExpenseCategoryChart} from './ExpenseCategoryChart';
import {SpectralSparkleIcon, VerifiedCheckIcon} from './GoogleIcons';
import {TripDailyElevationPanel} from './TripDailyElevationPanel';
import {HikingElevationProfileChart} from './HikingElevationProfileChart';
import {TripDocumentsPanel} from './TripDocumentsPanel';
import {resolveTripCoverImage} from '../utils/starterTrips';
import {ECOSYSTEM_NOTES} from '../utils/ecosystemNotes';
import {buildOutboundAndReturnLegs, buildTripDayRouteSpecs} from '../utils/routeSolver';
import {getTripDayColor, getTripPrimaryColor} from '../utils/tripColors';
import {buildFlightStopBufferLabel} from '../utils/flightSchedule';
import type {TripDocumentItem} from '../utils/tripDocuments';
import type {FlightFinderContext} from './FlightTransportFinderModal';

export type TripSectionTab = 'plan' | 'agents' | 'budget' | 'docs' | 'prep' | 'notes';

interface TripsPanelProps {
  theme?: 'dark' | 'light';
  embeddedInStudio?: boolean;
  trips: Trip[];
  activeTrip: Trip | null;
  waypoints: Waypoint[];
  expenses: Expense[];
  notesCount: number;
  activeTripIsCached: boolean;
  departureOrigin: DepartureOrigin | null;
  gpsLoading?: boolean;
  onChangeDepartureOrigin: (origin: DepartureOrigin) => void;
  onLocateDepartureGps: () => void;
  onStartNewTripWithAi?: () => void;
  checklist?: TripChecklistItem[];
  onUpdateChecklist?: (updater: (prev: TripChecklistItem[]) => TripChecklistItem[]) => void;
  fxRates?: Record<string, number>;
  fxLive?: boolean;
  weather?: TripWeatherPayload | null;
  weatherLoading?: boolean;
  highlightedWaypointId?: string | null;
  onHoverWaypoint?: (wpId: string | null) => void;
  activeDayFilter?: number | 'all';
  onChangeDayFilter?: (day: number | 'all') => void;
  hideTopTitle?: boolean;
  notesSlot: React.ReactNode;
  agentsSlot?: React.ReactNode;
  activeTab?: TripSectionTab;
  onChangeTab?: (tab: TripSectionTab) => void;
  onSelectTrip: (tripId: string) => void;
  onCreateDraftTrip?: () => Promise<void> | void;
  onToggleTripStatus?: (tripId: string, nextStatus: 'draft' | 'planned') => Promise<void> | void;
  onDeleteTrip?: (tripId: string) => Promise<void> | void;
  onOpenStudioAi?: () => void;
  onSyncCalendarItinerary?: () => void;
  onOpenGmailImport?: () => void;
  onFocusLocation: (pt: LatLngPoint, zoom?: number) => void;
  onFitTripOnMap: () => void;
  onRouteDay: (dayWaypoints: Waypoint[]) => void;
  onRouteLeg?: (fromWp: Waypoint, toWp: Waypoint, mode: TravelMode) => void;
  onRouteOutbound?: () => void;
  onRouteReturn?: () => void;
  onAnimateDay?: (dayNumber: number) => void;
  onAnimateOutbound?: () => void;
  onAnimateReturn?: () => void;
  onOpenFlightFinder?: (ctx: FlightFinderContext) => void;
  tripDocuments?: TripDocumentItem[];
  onChangeTripDocuments?: (updater: (prev: TripDocumentItem[]) => TripDocumentItem[]) => void;
  autoDetectedBookings?: ExtractedBooking[];
  onImportAutoBooking?: (booking: ExtractedBooking) => Promise<void> | void;
  onDismissAutoBookings?: () => void;
  onCacheActiveTrip: () => Promise<void>;
  onOpenOfflineManager: () => void;
  onLaunchAgent: (agent: AgentRoleId, prompt: string) => void;
  aiHistory?: AiChangeHistoryEntry[];
  onUndoLastAiChange?: () => void;
  onRestoreAiHistoryEntry?: (entryId: string) => void;
  onTraceDoorToDoor?: (mode: TravelMode) => void;
}

const STOP_CATEGORIES: Array<{
  id: WaypointCategory;
  label: string;
  icon: React.ComponentType<{className?: string; style?: React.CSSProperties}>;
  accent: string;
  bg: string;
}> = [
  {id: 'sight', label: 'Lieu', icon: Compass, accent: 'var(--blue)', bg: 'var(--blue-bg)'},
  {id: 'hike', label: 'Rando', icon: Mountain, accent: 'var(--green)', bg: 'var(--green-bg)'},
  {id: 'restaurant', label: 'Resto', icon: Utensils, accent: 'var(--amber)', bg: 'var(--amber-bg)'},
  {id: 'hotel', label: 'Hôtel', icon: Bed, accent: 'var(--purple)', bg: 'var(--purple-bg)'},
  {id: 'transport', label: 'Train', icon: TrainFront, accent: 'var(--blue)', bg: 'var(--blue-bg)'},
  {id: 'flight', label: 'Vol', icon: Plane, accent: 'var(--blue)', bg: 'var(--blue-bg)'},
];

function getStopCategoryVisual(category: WaypointCategory) {
  return STOP_CATEGORIES.find((c) => c.id === category) ?? STOP_CATEGORIES[0];
}

function ModeMiniIcon({mode, className = 'w-3 h-3'}: {mode: TravelMode; className?: string}) {
  if (mode === 'HIKING') return <Mountain className={className} />;
  if (mode === 'WALKING') return <Footprints className={className} />;
  if (mode === 'BICYCLING') return <Bike className={className} />;
  if (mode === 'DRIVING') return <Car className={className} />;
  if (mode === 'FLIGHT') return <Plane className={className} />;
  return <TrainFront className={className} />;
}

function WeatherGlyph({kind, className = 'w-3.5 h-3.5'}: {kind: WeatherIconKind; className?: string}) {
  if (kind === 'sun') return <Sun className={`${className} text-[var(--amber)]`} />;
  if (kind === 'partly') return <CloudSun className={`${className} text-[var(--amber)]`} />;
  if (kind === 'rain') return <CloudRain className={`${className} text-[var(--blue)]`} />;
  if (kind === 'storm') return <CloudLightning className={`${className} text-[var(--purple)]`} />;
  if (kind === 'snow') return <Snowflake className={`${className} text-[var(--blue)]`} />;
  return <Cloud className={`${className} text-[var(--tx-3)]`} />;
}

export function loadTripChecklist(tripId: string, destination: string): TripChecklistItem[] {
  try {
    const raw = window.localStorage.getItem(`viamap_checklist_v1_${tripId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // fallback to defaults
  }
  return buildDefaultTripChecklist(destination);
}

export function saveTripChecklist(tripId: string, items: TripChecklistItem[]) {
  try {
    window.localStorage.setItem(`viamap_checklist_v1_${tripId}`, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export const TripsPanel: React.FC<TripsPanelProps> = ({
  theme = 'dark',
  embeddedInStudio = false,
  trips,
  activeTrip,
  waypoints,
  expenses,
  notesCount,
  activeTripIsCached,
  departureOrigin,
  gpsLoading = false,
  onChangeDepartureOrigin,
  onLocateDepartureGps,
  onStartNewTripWithAi,
  checklist: controlledChecklist,
  onUpdateChecklist,
  fxRates = FALLBACK_RATES_EUR,
  fxLive = false,
  weather = null,
  weatherLoading = false,
  highlightedWaypointId = null,
  onHoverWaypoint,
  activeDayFilter: controlledDayFilter,
  onChangeDayFilter,
  hideTopTitle = false,
  notesSlot,
  agentsSlot,
  activeTab: controlledTab,
  onChangeTab,
  onSelectTrip,
  onCreateDraftTrip,
  onToggleTripStatus,
  onDeleteTrip,
  onOpenStudioAi,
  onSyncCalendarItinerary,
  onOpenGmailImport,
  onFocusLocation,
  onFitTripOnMap,
  onRouteDay,
  onRouteLeg,
  onRouteOutbound,
  onRouteReturn,
  onAnimateDay,
  onAnimateOutbound,
  onAnimateReturn,
  onOpenFlightFinder,
  tripDocuments = [],
  onChangeTripDocuments,
  autoDetectedBookings = [],
  onImportAutoBooking,
  onDismissAutoBookings,
  onCacheActiveTrip,
  onOpenOfflineManager,
  onLaunchAgent,
  aiHistory = [],
  onUndoLastAiChange,
  onRestoreAiHistoryEntry,
  onTraceDoorToDoor,
}) => {
  const [localSectionTab, setLocalSectionTab] = useState<TripSectionTab>('plan');
  const sectionTab = controlledTab ?? localSectionTab;
  const setSectionTab = (next: TripSectionTab) => {
    setLocalSectionTab(next);
    onChangeTab?.(next);
  };
  const [localDayFilter, setLocalDayFilter] = useState<number | 'all'>('all');
  const selectedDayFilter = controlledDayFilter ?? localDayFilter;
  const setSelectedDayFilter = (next: number | 'all') => {
    setLocalDayFilter(next);
    onChangeDayFilter?.(next);
  };
  const [selectedCategory, setSelectedCategory] = useState<ExpenseCategory | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmDeleteTripId, setConfirmDeleteTripId] = useState<string | null>(null);
  const [deletingTrip, setDeletingTrip] = useState(false);
  const [openContextDrawer, setOpenContextDrawer] = useState<
    null | 'transport' | 'weather' | 'elevation'
  >(null);

  // Per-trip preparation checklist state (supports controlled state lifted to App)
  const [localChecklist, setLocalChecklist] = useState<TripChecklistItem[]>([]);
  const checklist = controlledChecklist ?? localChecklist;
  const [manualBookedIds, setManualBookedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setSelectedDayFilter('all');
    setSelectedCategory(null);
    setOpenContextDrawer(null);
    setConfirmDeleteTripId(null);
    setManualBookedIds(activeTrip?.id ? loadManualBookedIds(activeTrip.id) : {});
    if (!controlledChecklist) {
      if (activeTrip) {
        setLocalChecklist(loadTripChecklist(activeTrip.id, activeTrip.destination));
      } else {
        setLocalChecklist([]);
      }
    }
  }, [activeTrip?.id, activeTrip?.destination, controlledChecklist]);

  const toggleManualBooked = (itemId: string) => {
    if (!activeTrip?.id) return;
    setManualBookedIds((prev) => {
      const next = {...prev, [itemId]: !prev[itemId]};
      saveManualBookedIds(activeTrip.id, next);
      return next;
    });
  };

  const updateChecklist = (updater: (prev: TripChecklistItem[]) => TripChecklistItem[]) => {
    if (!activeTrip) return;
    if (onUpdateChecklist) {
      onUpdateChecklist(updater);
      return;
    }
    setLocalChecklist((prev) => {
      const next = updater(prev);
      saveTripChecklist(activeTrip.id, next);
      return next;
    });
  };

  const tripDurationDays = activeTrip
    ? getTripDurationDays(activeTrip.startDate, activeTrip.endDate)
    : 1;

  const dayGroups = useMemo(
    () => groupWaypointsByDay(waypoints, activeTrip?.startDate || ''),
    [waypoints, activeTrip?.startDate],
  );

  const highestDayNumber = Math.max(
    tripDurationDays,
    dayGroups.reduce((m, g) => Math.max(m, g.dayNumber), 1),
    1,
  );
  const totalVisibleDayTabs = Math.min(30, highestDayNumber);

  const visibleDayGroups = useMemo(() => {
    if (selectedDayFilter === 'all') return dayGroups;
    const found = dayGroups.find((g) => g.dayNumber === selectedDayFilter);
    if (found) return [found];
    return [
      {
        dayNumber: selectedDayFilter,
        dateLabel: '',
        waypoints: [],
      },
    ];
  }, [dayGroups, selectedDayFilter]);

  const tripCurrency = normalizeCurrencyCode(activeTrip?.budgetCurrency || 'CAD');
  const totalSpent = useMemo(
    () =>
      expenses.reduce(
        (sum, e) =>
          sum + convertCurrency(Number(e.amount) || 0, e.currency || tripCurrency, tripCurrency, fxRates),
        0,
      ),
    [expenses, tripCurrency, fxRates],
  );
  const target = activeTrip?.budgetTarget || 0;
  const budgetStats = useMemo(
    () => computeDailyBudgetStats(totalSpent, target, tripDurationDays),
    [totalSpent, target, tripDurationDays],
  );

  const foreignCurrenciesPresent = useMemo(() => {
    const set = new Set<string>();
    for (const ex of expenses) {
      const c = normalizeCurrencyCode(ex.currency);
      if (c !== tripCurrency) set.add(c);
    }
    return Array.from(set);
  }, [expenses, tripCurrency]);

  const checklistDoneCount = useMemo(
    () => checklist.filter((i) => i.done).length,
    [checklist],
  );

  const countdown = useMemo(
    () =>
      activeTrip
        ? computeTripCountdown(activeTrip.startDate, activeTrip.endDate)
        : {label: 'Nouveau', tone: 'neutral' as const},
    [activeTrip?.startDate, activeTrip?.endDate],
  );

  const readiness = useMemo(
    () =>
      computeTripReadiness({
        waypointsCount: waypoints.length,
        coveredDays: dayGroups.length,
        totalDays: tripDurationDays,
        expensesCount: expenses.length,
        checklistDone: checklistDoneCount,
        checklistTotal: checklist.length,
        isCached: activeTripIsCached,
      }),
    [
      waypoints.length,
      dayGroups.length,
      tripDurationDays,
      expenses.length,
      checklistDoneCount,
      checklist.length,
      activeTripIsCached,
    ],
  );

  const visibleExpenses = useMemo(
    () => (selectedCategory ? expenses.filter((e) => e.category === selectedCategory) : expenses),
    [expenses, selectedCategory],
  );

  // Batched real terrain elevation fetching per trip day (cached by coordinate signature)
  const [elevationCache, setElevationCache] = useState<Record<string, number[]>>({});
  const [elevationLoading, setElevationLoading] = useState(false);

  const elevationSignature = useMemo(() => buildTripElevationSignature(dayGroups), [dayGroups]);
  const elevationBatch = useMemo(() => buildTripElevationBatch(dayGroups, 96), [dayGroups]);

  useEffect(() => {
    if (!elevationSignature || elevationBatch.points.length === 0) {
      setElevationLoading(false);
      return;
    }
    if (elevationCache[elevationSignature]) {
      setElevationLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setElevationLoading(true);

    fetch('/api/maps/elevation', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({points: elevationBatch.points}),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {elevations?: Array<{elevation: number}>} | null) => {
        if (cancelled || !data || !Array.isArray(data.elevations)) return;
        const values = data.elevations.map((e) => Number(e.elevation));
        if (values.length > 0) {
          setElevationCache((prev) => ({...prev, [elevationSignature]: values}));
        }
      })
      .catch(() => {
        // Non-blocking enrichment: distance remains visible even offline
      })
      .finally(() => {
        if (!cancelled) setElevationLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [elevationSignature, elevationBatch, elevationCache]);

  const dailyMetricsSummary = useMemo(
    () =>
      computeTripDailyMetricsSummary(
        dayGroups,
        elevationBatch,
        elevationCache[elevationSignature],
      ),
    [dayGroups, elevationBatch, elevationCache, elevationSignature],
  );

  const dailyMetricByDay = useMemo(() => {
    const map = new Map<number, (typeof dailyMetricsSummary.days)[number]>();
    for (const d of dailyMetricsSummary.days) {
      map.set(d.dayNumber, d);
    }
    return map;
  }, [dailyMetricsSummary]);

  const doorToDoorSummary = useMemo(() => {
    if (
      !activeTrip ||
      !departureOrigin ||
      typeof departureOrigin.lat !== 'number' ||
      typeof departureOrigin.lng !== 'number' ||
      !waypoints[0]
    ) {
      return null;
    }
    const cmp = computeDoorToDoorComparison(
      {label: departureOrigin.label, lat: departureOrigin.lat, lng: departureOrigin.lng},
      {
        label: activeTrip.destination || waypoints[0].name || activeTrip.title,
        lat: waypoints[0].lat,
        lng: waypoints[0].lng,
      },
    );
    if (cmp.straightKm < 1.5) return null;
    const best =
      cmp.options.find((o) => o.recommended && o.available) ??
      cmp.options.find((o) => o.available) ??
      null;
    return best ? {straightKm: cmp.straightKm, best} : null;
  }, [activeTrip, departureOrigin, waypoints]);

  const toggleContextDrawer = (drawer: 'transport' | 'weather' | 'elevation') => {
    setOpenContextDrawer((prev) => (prev === drawer ? null : drawer));
  };

  const activeCoverUrl = activeTrip
    ? resolveTripCoverImage(activeTrip.destination, activeTrip.title)
    : '';
  const activeTripColor = useMemo(
    () => getTripPrimaryColor(activeTrip?.id ?? null, trips, theme),
    [activeTrip?.id, trips, theme],
  );
  const dayRouteSpecMap = useMemo(() => {
    const map = new Map<number, ReturnType<typeof buildTripDayRouteSpecs>[number]>();
    for (const s of buildTripDayRouteSpecs(waypoints, {departureOrigin})) {
      map.set(s.dayNum, s);
    }
    return map;
  }, [waypoints, departureOrigin]);

  return (
    <div className="space-y-3 min-w-0" data-testid="trips-studio">
      {/* Top Bar: Clean Trip Switcher + Studio IA + Blank Draft */}
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        {trips.length > 1 ? (
          <select
            aria-label="Choisir un voyage"
            data-testid="trip-selector"
            value={activeTrip?.id ?? ''}
            onChange={(e) => {
              onSelectTrip(e.target.value);
              setSelectedCategory(null);
            }}
            className="flex-1 min-w-0 h-9 px-3 text-[13px] font-semibold font-head text-[var(--tx)] bg-[var(--surface)] rounded-[12px] g-input truncate"
          >
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.status === 'draft' ? '[Brouillon] ' : ''}
                {formatTripDisplayTitle(t.destination, t.startDate, t.endDate)}
              </option>
            ))}
          </select>
        ) : hideTopTitle ? (
          <span className="text-[12.5px] font-semibold text-[var(--tx-2)] truncate">
            {activeTrip ? activeTrip.destination.split(',')[0] : 'Vos voyages'}
          </span>
        ) : (
          <h2 className="font-head text-[15px] font-bold text-[var(--tx)] truncate">
            Mes voyages
          </h2>
        )}
        <div className="flex items-center gap-1.5 shrink-0">
          {onCreateDraftTrip && (
            <button
              type="button"
              data-testid="new-draft-trip-btn"
              onClick={() => void onCreateDraftTrip()}
              title="Créer un brouillon vide"
              className="inline-flex items-center gap-1 h-8 px-3 text-[12px] font-semibold bg-[var(--surface)] hover:bg-[var(--surface-elevated)] text-[var(--tx-2)] hover:text-[var(--tx)] rounded-full g-tap g-focus whitespace-nowrap"
            >
              <FileEdit className="w-3 h-3 text-[var(--warning)]" />
              Brouillon
            </button>
          )}
          <button
            type="button"
            data-testid="new-trip-ai-btn"
            onClick={() => {
              if (onOpenStudioAi) onOpenStudioAi();
              else onStartNewTripWithAi?.();
            }}
            className="inline-flex items-center gap-1 h-8 px-3.5 text-[12px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap g-focus whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouveau
          </button>
        </div>
      </div>

      {/* Editable Departure Origin — shown cleanly on active trips */}
      {activeTrip && (
        <DepartureOriginBar
          departureOrigin={departureOrigin}
          gpsLoading={gpsLoading}
          onChangeDepartureOrigin={onChangeDepartureOrigin}
          onLocateDepartureGps={onLocateDepartureGps}
          compact
        />
      )}

      {/* Full-Auto Google Workspace Gmail Bookings Banner (zero manual menu required) */}
      {autoDetectedBookings.length > 0 && (
        <div
          data-testid="auto-workspace-bookings-banner"
          className="hp-card p-3.5 space-y-2 min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--blue)] truncate">
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Workspace auto · {autoDetectedBookings.length} réservation
                {autoDetectedBookings.length > 1 ? 's' : ''} détectée
                {autoDetectedBookings.length > 1 ? 's' : ''}
              </span>
            </span>
            {onDismissAutoBookings && (
              <button
                type="button"
                onClick={onDismissAutoBookings}
                aria-label="Masquer les réservations détectées"
                className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[var(--tx-3)] hover:text-[var(--tx)] hover:bg-[var(--surface)] g-tap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            {autoDetectedBookings.slice(0, 3).map((bk, idx) => (
              <div
                key={`${bk.title}-${idx}`}
                className="flex items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-[12px] px-2.5 py-2 min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold text-[var(--tx)] truncate">{bk.title}</p>
                  <p className="text-[10.5px] text-[var(--tx-3)] truncate tabular-nums">
                    {[
                      bk.date,
                      bk.location,
                      typeof bk.amount === 'number' && bk.amount > 0
                        ? `${bk.amount} ${bk.currency || 'CAD'}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {onImportAutoBooking && (
                  <button
                    type="button"
                    onClick={() => void onImportAutoBooking(bk)}
                    className="h-7 px-2.5 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] hover:bg-[var(--blue-solid)] hover:text-[var(--on-blue)] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors g-tap"
                  >
                    Importer
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI Undo & Change History Safety Bar (appears automatically after autonomous AI edits) */}
      {aiHistory.length > 0 && (
        <div
          data-testid="ai-history-bar"
          className="hp-card px-3 py-2 space-y-2 min-w-0"
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <button
              type="button"
              data-testid="ai-undo-btn"
              onClick={() => onUndoLastAiChange?.()}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-[var(--surface)] border border-[var(--border-hi)] hover:border-[var(--blue)]/60 text-[11px] font-semibold text-[var(--tx)] whitespace-nowrap g-tap g-focus"
            >
              <Undo2 className="w-3 h-3 text-[var(--blue)]" />
              Annuler (IA)
            </button>
            <button
              type="button"
              data-testid="ai-history-btn"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--tx-2)] hover:text-[var(--tx)] truncate g-tap"
            >
              <History className="w-3 h-3 text-[var(--purple)] shrink-0" />
              <span className="truncate tabular-nums">
                Historique IA ({aiHistory.length})
              </span>
            </button>
          </div>
          {historyOpen && (
            <ul
              data-testid="ai-history-drawer"
              className="space-y-1 pt-1.5 border-t border-[var(--border)] max-h-40 overflow-y-auto"
            >
              {aiHistory.map((entry, idx) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-[10px] px-2.5 py-1.5 text-[11px] min-w-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-[var(--tx)] truncate">
                      {idx === 0 ? 'Dernier : ' : ''}
                      {entry.summary}
                    </p>
                    <p className="text-[10px] text-[var(--tx-3)] tabular-nums">
                      {new Date(entry.createdAt).toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid={`ai-restore-entry-${idx}`}
                    onClick={() => {
                      onRestoreAiHistoryEntry?.(entry.id);
                      setHistoryOpen(false);
                    }}
                    className="shrink-0 h-6 px-2 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[10.5px] font-semibold hover:opacity-90 g-tap"
                  >
                    Restaurer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Empty state: clean direct launch to dedicated Studio IA (zero premade trips) */}
      {!activeTrip && (
        <div
          data-testid="trips-empty-state"
          className="hp-card p-6 text-center space-y-3"
        >
          <p className="font-head text-[16px] font-bold text-[var(--tx)]">
            Aucun voyage enregistré
          </p>
          <p className="text-[13px] text-[var(--tx-2)]">
            Choisissez destination et dates dans le Studio IA ($ CAD).
          </p>
          <button
            type="button"
            data-testid="empty-open-studio-ai-btn"
            onClick={() => {
              if (onOpenStudioAi) onOpenStudioAi();
              else onStartNewTripWithAi?.();
            }}
            className="w-full h-10 px-4 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 g-tap"
          >
            <SpectralSparkleIcon className="w-4 h-4" />
            <span>Ouvrir le Studio IA</span>
          </button>
        </div>
      )}

      {/* ACTIVE TRIP STUDIO — Clean Hero Cover Banner */}
      {activeTrip && (
        <>
          <div
            data-testid="trip-hero-card"
            className="relative overflow-hidden rounded-[20px] bg-[var(--surface)] min-w-0"
          >
            <div className="relative h-[96px] w-full overflow-hidden">
              <img
                src={activeCoverUrl}
                alt={activeTrip.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/15" />

              {/* Top Controls: Draft / Planned Toggle + Delete Trip */}
              <div className="absolute top-2 left-2.5 right-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="trip-status-toggle"
                  onClick={() =>
                    void onToggleTripStatus?.(
                      activeTrip.id,
                      activeTrip.status === 'draft' ? 'planned' : 'draft',
                    )
                  }
                  title={
                    activeTrip.status === 'draft'
                      ? 'Passer en voyage planifié'
                      : 'Mettre en brouillon'
                  }
                  className={`h-6 px-2.5 rounded-full text-[10.5px] font-semibold backdrop-blur-md inline-flex items-center gap-1 g-tap ${
                    activeTrip.status === 'draft'
                      ? 'bg-amber-400/90 text-black'
                      : 'bg-black/55 text-white border border-white/20 hover:bg-black/75'
                  }`}
                >
                  {activeTrip.status === 'draft' ? (
                    <>
                      <FileEdit className="w-3 h-3" />
                      Brouillon
                    </>
                  ) : (
                    <>
                      <Check className="w-3 h-3 text-emerald-300" />
                      Planifié
                    </>
                  )}
                </button>

                {onDeleteTrip && (
                  <button
                    type="button"
                    data-testid="trip-delete-btn"
                    onClick={() =>
                      setConfirmDeleteTripId((prev) =>
                        prev === activeTrip.id ? null : activeTrip.id,
                      )
                    }
                    aria-label="Supprimer ce voyage"
                    title="Supprimer ce voyage"
                    className="w-7 h-7 rounded-full bg-black/55 hover:bg-red-600/85 text-white/90 hover:text-white border border-white/20 backdrop-blur-md inline-flex items-center justify-center g-tap transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Clean Scannable Title & Key Facts over Bottom Gradient */}
              <div className="absolute bottom-2 left-3 right-3 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/70"
                    style={{backgroundColor: activeTripColor}}
                    title="Couleur de ce voyage sur la carte"
                  />
                  <h3 className="font-head text-[15px] font-bold text-white truncate drop-shadow-sm">
                    {formatTripDisplayTitle(
                      activeTrip.destination,
                      activeTrip.startDate,
                      activeTrip.endDate,
                    )}
                  </h3>
                </div>
                <p className="text-[11.5px] text-white/85 tabular-nums truncate">
                  {activeTrip.destination.split(',')[0]} ·{' '}
                  {waypoints.length} étape{waypoints.length > 1 ? 's' : ''}
                </p>
              </div>
            </div>

            {/* Inline 2-step Delete Confirmation (no window.confirm) */}
            {confirmDeleteTripId === activeTrip.id && onDeleteTrip && (
              <div
                data-testid="trip-delete-confirm"
                className="flex items-center justify-between gap-2 px-3 py-2 bg-[var(--red-bg)] border-t border-[var(--red)]/30 text-[12px]"
              >
                <span className="font-medium text-[var(--red)] truncate">
                  Supprimer « {activeTrip.title} » ?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTripId(null)}
                    className="h-7 px-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] text-[11px] font-medium g-tap"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    data-testid="trip-delete-confirm-btn"
                    disabled={deletingTrip}
                    onClick={async () => {
                      setDeletingTrip(true);
                      try {
                        await onDeleteTrip(activeTrip.id);
                        setConfirmDeleteTripId(null);
                      } finally {
                        setDeletingTrip(false);
                      }
                    }}
                    className="h-7 px-3 rounded-full bg-[var(--red)] text-white text-[11px] font-semibold g-tap disabled:opacity-50"
                  >
                    {deletingTrip ? '...' : 'Supprimer'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 5-Tab Studio Switcher (Plan / Budget / Docs / Prépa / Notes) + Dedicated Studio IA CTA */}
          <div className="space-y-2">
            <div
              role="tablist"
              aria-label="Sections du voyage"
              className="grid grid-cols-5 gap-1 p-1 bg-[var(--surface)] rounded-[12px] safe-grid"
            >
              {(
                [
                  {id: 'plan', label: 'Plan'},
                  {id: 'budget', label: 'Budget'},
                  {id: 'docs', label: 'Docs'},
                  {id: 'prep', label: 'Prépa'},
                  {id: 'notes', label: notesCount > 0 ? `Notes ${notesCount}` : 'Notes'},
                ] as const
              ).map((tab) => {
                const active = sectionTab === tab.id || (sectionTab === 'agents' && tab.id === 'plan');
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`trip-tab-${tab.id}`}
                    onClick={() => setSectionTab(tab.id)}
                    className={`inline-flex items-center justify-center h-9 px-1 text-[11.5px] font-semibold rounded-[12px] transition-colors whitespace-nowrap tabular-nums truncate g-tap g-focus ${
                      active
                        ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                        : 'text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {onOpenStudioAi && !embeddedInStudio && (
              <button
                type="button"
                data-testid="trip-open-studio-ai-btn"
                onClick={onOpenStudioAi}
                className="w-full h-9 px-3 rounded-full bg-[var(--accent-tint)] hover:opacity-90 text-[var(--accent)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 g-tap g-focus"
              >
                <SpectralSparkleIcon className="w-3.5 h-3.5" />
                <span>Travailler ce voyage dans le Studio IA</span>
              </button>
            )}
          </div>

          {/* ================================================================
              TAB 2: PROGRAMME — Content-first, calm, immediately scannable
             ================================================================ */}
          {(sectionTab === 'plan' || sectionTab === 'agents') && (
            <div className="space-y-3 min-w-0" data-testid="trip-plan-section">
              {/* Compact Collapsible Context Bar (Trajet · Météo · Relief — 1 line, opens on demand) */}
              {(doorToDoorSummary ||
                weatherLoading ||
                (weather && weather.days.length > 0) ||
                dayGroups.length > 0) && (
                <div className="space-y-2 min-w-0">
                  <div
                    data-testid="plan-context-bar"
                    className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                  >
                    {dayGroups.length > 0 && (
                      <button
                        type="button"
                        data-testid="context-toggle-elevation"
                        aria-expanded={openContextDrawer === 'elevation'}
                        onClick={() => toggleContextDrawer('elevation')}
                        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors g-tap g-focus ${
                          openContextDrawer === 'elevation'
                            ? 'bg-[var(--positive-tint)] text-[var(--positive)]'
                            : 'bg-[var(--surface)] text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
                        }`}
                      >
                        <Mountain className="w-3.5 h-3.5 text-[var(--positive)] shrink-0" />
                        <span>
                          {formatDistanceShort(dailyMetricsSummary.totalDistanceKm)}
                          {dailyMetricsSummary.totalElevationGainM > 0
                            ? ` · ${formatElevationMeters(dailyMetricsSummary.totalElevationGainM, '+')}`
                            : ''}
                        </span>
                        {openContextDrawer === 'elevation' ? (
                          <ChevronUp className="w-3 h-3 opacity-70" />
                        ) : (
                          <ChevronDown className="w-3 h-3 opacity-70" />
                        )}
                      </button>
                    )}

                    {(weatherLoading || (weather && weather.days.length > 0)) && (
                      <button
                        type="button"
                        data-testid="context-toggle-weather"
                        aria-expanded={openContextDrawer === 'weather'}
                        onClick={() => toggleContextDrawer('weather')}
                        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors g-tap g-focus ${
                          openContextDrawer === 'weather'
                            ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                            : 'bg-[var(--surface)] text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
                        }`}
                      >
                        {weather && weather.days[0] ? (
                          <>
                            <WeatherGlyph kind={weather.days[0].iconKind} className="w-3.5 h-3.5 shrink-0" />
                            <span>{Math.round(weather.days[0].tempMax)}°</span>
                          </>
                        ) : (
                          <>
                            <Sun className="w-3.5 h-3.5 text-[var(--warning)] shrink-0" />
                            <span>Météo</span>
                          </>
                        )}
                        {openContextDrawer === 'weather' ? (
                          <ChevronUp className="w-3 h-3 opacity-70" />
                        ) : (
                          <ChevronDown className="w-3 h-3 opacity-70" />
                        )}
                      </button>
                    )}

                    {doorToDoorSummary && (
                      <button
                        type="button"
                        data-testid="context-toggle-transport"
                        aria-expanded={openContextDrawer === 'transport'}
                        onClick={() => toggleContextDrawer('transport')}
                        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors g-tap g-focus ${
                          openContextDrawer === 'transport'
                            ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                            : 'bg-[var(--surface)] text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
                        }`}
                      >
                        <Navigation className="w-3 h-3 text-[var(--accent)] shrink-0" />
                        <span>
                          {doorToDoorSummary.best.labelFr} · {doorToDoorSummary.best.durationLabel}
                        </span>
                        {openContextDrawer === 'transport' ? (
                          <ChevronUp className="w-3 h-3 opacity-70" />
                        ) : (
                          <ChevronDown className="w-3 h-3 opacity-70" />
                        )}
                      </button>
                    )}
                  </div>

                  {/* Expanded Drawer: Relief & Distance par jour */}
                  {openContextDrawer === 'elevation' && dayGroups.length > 0 && (
                    <TripDailyElevationPanel
                      summary={dailyMetricsSummary}
                      loading={elevationLoading}
                      selectedDayFilter={selectedDayFilter}
                      onSelectDay={(day) => setSelectedDayFilter(day)}
                      onFocusLocation={onFocusLocation}
                    />
                  )}

                  {/* Expanded Drawer: Météo locale 3 jours */}
                  {openContextDrawer === 'weather' &&
                    (weatherLoading || (weather && weather.days.length > 0)) && (
                      <div
                        data-testid="trip-weather-strip"
                        className="hp-card p-3.5 space-y-2.5 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="text-[12.5px] font-semibold text-[var(--tx)] truncate">
                            Météo · {activeTrip.destination.split(',')[0]}
                          </span>
                          {weather && weather.days.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onLaunchAgent(
                                  'team',
                                  buildWeatherAdaptPrompt(activeTrip.destination, weather.days),
                                )
                              }
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent)] text-[11px] font-semibold whitespace-nowrap shrink-0 g-tap g-focus"
                            >
                              <SpectralSparkleIcon className="w-3 h-3" />
                              Adapter météo
                            </button>
                          )}
                        </div>
                        {weatherLoading && !weather ? (
                          <div className="grid grid-cols-3 gap-2 safe-grid">
                            {[0, 1, 2].map((i) => (
                              <div
                                key={i}
                                className="h-14 rounded-[12px] bg-[var(--surface-elevated)] animate-pulse"
                              />
                            ))}
                          </div>
                        ) : weather && weather.days.length > 0 ? (
                          <div className="grid grid-cols-3 gap-2 safe-grid">
                            {weather.days.slice(0, 3).map((d) => (
                              <div
                                key={d.date}
                                className="bg-[var(--surface-elevated)] rounded-[12px] px-2.5 py-2 min-w-0"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-[10px] font-semibold text-[var(--tx-3)] tabular-nums truncate">
                                    {d.dayShortFr}
                                  </span>
                                  <WeatherGlyph kind={d.iconKind} className="w-3.5 h-3.5 shrink-0" />
                                </div>
                                <p className="text-[12px] font-bold text-[var(--tx)] tabular-nums mt-1">
                                  {Math.round(d.tempMax)}°{' '}
                                  <span className="text-[10px] font-normal text-[var(--tx-3)]">
                                    / {Math.round(d.tempMin)}°
                                  </span>
                                </p>
                                <p
                                  className={`text-[10px] truncate tabular-nums ${
                                    d.isRainy ? 'text-[var(--blue)] font-medium' : 'text-[var(--tx-3)]'
                                  }`}
                                >
                                  {d.conditionLabel}
                                  {d.precipProb >= 20 ? ` · ${Math.round(d.precipProb)}%` : ''}
                                </p>
                              </div>
                            ))}
                          </div>
                        ) : null}
                        <p
                          data-testid="ecosystem-note-meteoscope-trip"
                          className="text-[10.5px] text-[var(--tx-3)] border-t border-[var(--border)] pt-1.5"
                        >
                          <strong className="text-[var(--tx-2)]">
                            {ECOSYSTEM_NOTES.meteoscope.appName} :
                          </strong>{' '}
                          {ECOSYSTEM_NOTES.meteoscope.shortNote}
                        </p>
                      </div>
                    )}

                  {/* Expanded Drawer: Comparateur Porte-à-Porte */}
                  {openContextDrawer === 'transport' &&
                    departureOrigin &&
                    typeof departureOrigin.lat === 'number' &&
                    typeof departureOrigin.lng === 'number' &&
                    waypoints[0] && (
                      <DoorToDoorCard
                        originLabel={departureOrigin.label}
                        originLat={departureOrigin.lat}
                        originLng={departureOrigin.lng}
                        destinationLabel={
                          activeTrip.destination || waypoints[0].name || activeTrip.title
                        }
                        destinationLat={waypoints[0].lat}
                        destinationLng={waypoints[0].lng}
                        onTraceMode={onTraceDoorToDoor}
                        onAskAi={(prompt) => onLaunchAgent('team', prompt)}
                      />
                    )}
                </div>
              )}

              {/* Calm Day Filter Bar + Inline Utility Links */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div
                  data-testid="day-filter-strip"
                  className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 flex-1 min-w-0"
                  style={{scrollSnapType: 'x mandatory'}}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedDayFilter('all')}
                    style={{scrollSnapAlign: 'start'}}
                    className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 tabular-nums transition-colors g-tap ${
                      selectedDayFilter === 'all'
                        ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                        : 'text-[var(--tx-3)] hover:text-[var(--tx)]'
                    }`}
                  >
                    Tous
                  </button>
                  {Array.from({length: totalVisibleDayTabs}, (_, i) => i + 1).map((dayNum) => {
                    const count =
                      dayGroups.find((g) => g.dayNumber === dayNum)?.waypoints.length ?? 0;
                    const active = selectedDayFilter === dayNum;
                    const dayDotColor = getTripDayColor(activeTrip.id, trips, dayNum, theme);
                    return (
                      <button
                        key={dayNum}
                        type="button"
                        onClick={() => setSelectedDayFilter(dayNum)}
                        style={{scrollSnapAlign: 'start'}}
                        className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 tabular-nums transition-colors g-tap ${
                          active
                            ? 'bg-[var(--surface-2)] text-[var(--tx)] border border-[var(--border-hi)]'
                            : count > 0
                              ? 'text-[var(--tx-2)] hover:text-[var(--tx)]'
                              : 'text-[var(--tx-3)]/65 hover:text-[var(--tx-2)]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{backgroundColor: dayDotColor}}
                        />
                        <span>J{dayNum}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Quiet icon-only/compact sync actions */}
                <div className="flex items-center gap-1 shrink-0">
                  {waypoints.length >= 2 && (
                    <button
                      type="button"
                      onClick={onFitTripOnMap}
                      title="Afficher toutes les étapes sur la carte"
                      aria-label="Tout voir sur la carte"
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--blue)] hover:bg-[var(--surface-2)] transition-colors g-tap"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onSyncCalendarItinerary && waypoints.length > 0 && (
                    <button
                      type="button"
                      onClick={onSyncCalendarItinerary}
                      title="Synchroniser dans Google Calendar"
                      aria-label="Synchroniser dans Google Calendar"
                      className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--blue)] hover:bg-[var(--surface-2)] transition-colors g-tap"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Day-by-Day Chronological Timeline (Zero nested cards, crisp vertical time rail) */}
              {visibleDayGroups.length === 0 ? (
                <div className="hp-card p-5 text-center space-y-2">
                  <Calendar className="w-5 h-5 text-[var(--tx-3)] mx-auto" />
                  <p className="font-head text-[14.5px] font-bold text-[var(--tx)]">
                    Votre programme est encore vierge
                  </p>
                  <p className="text-[12.5px] text-[var(--tx-3)]">
                    Demandez à l’assistant IA de bâtir votre programme jour par jour.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onLaunchAgent(
                        'team',
                        `Construis un voyage complet prêt à partir de ${Math.min(5, Math.max(2, tripDurationDays))} jours à ${activeTrip.destination} (mixte ville, nature, train/avion) avec horaires précis HH:MM, hôtels/restos, liens vols/trains et budget.`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 h-9 px-4 mt-1 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12.5px] font-semibold g-tap"
                  >
                    <SpectralSparkleIcon className="w-3.5 h-3.5" />
                    Générer mon voyage
                  </button>
                </div>
              ) : (
                <div className="space-y-3" data-testid="trip-stops-list">
                  {/* Explicit Outbound Route Card (Aller: vol/route + check-in + animation + comparateur IA) */}
                  {(() => {
                    const {outbound} = buildOutboundAndReturnLegs(waypoints, departureOrigin);
                    if (!outbound) return null;
                    const outboundMapsUrl = buildGoogleMapsLegDirectionsUrl(
                      {name: outbound.fromLabel, ...outbound.from},
                      {name: outbound.toLabel, ...outbound.to},
                      outbound.travelMode,
                      {departDate: activeTrip.startDate, returnDate: activeTrip.endDate},
                    );
                    const isOutboundFlight =
                      outbound.isLongFlight ||
                      outbound.travelMode === 'FLIGHT' ||
                      outboundMapsUrl.includes('/travel/flights');
                    return (
                      <div
                        data-testid="trip-outbound-route-card"
                        className="hp-card p-3.5 flex items-center justify-between gap-2 min-w-0"
                      >
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-[var(--tx)] truncate">
                            {outbound.label}
                          </p>
                          <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate">
                            {getTravelModeLabelFr(outbound.travelMode)} ·{' '}
                            {formatDistanceShort(outbound.distanceKm)}
                            {isOutboundFlight
                              ? ' · Enreg. -2h30 · Douanes +45 min'
                              : ' · Route réelle'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onOpenFlightFinder && (
                            <button
                              type="button"
                              data-testid="outbound-flight-finder-btn"
                              onClick={() =>
                                onOpenFlightFinder({
                                  origin: outbound.fromLabel,
                                  destination: activeTrip.destination || outbound.toLabel,
                                  departDate: activeTrip.startDate,
                                  returnDate: activeTrip.endDate,
                                  mode: isOutboundFlight
                                    ? 'FLIGHT'
                                    : outbound.travelMode === 'TRANSIT'
                                      ? 'TRANSIT'
                                      : 'DRIVING',
                                  legScope: 'roundtrip',
                                  stopLabel: outbound.label,
                                })
                              }
                              title="Comparer vols & transports aller-retour avec l'IA ($ CAD)"
                              aria-label="Comparer vols et transports avec l'IA"
                              className="w-7 h-7 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] inline-flex items-center justify-center hover:opacity-90 g-tap"
                            >
                              {isOutboundFlight ? (
                                <Plane className="w-3.5 h-3.5" />
                              ) : (
                                <TrainFront className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          {onAnimateOutbound && (
                            <button
                              type="button"
                              data-testid="animate-outbound-route-btn"
                              onClick={onAnimateOutbound}
                              title="Animer le trajet aller en 3D"
                              aria-label="Animer le trajet aller en 3D"
                              className="w-7 h-7 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--green)] inline-flex items-center justify-center hover:border-[var(--green)]/50 g-tap"
                            >
                              <Play className="w-3 h-3 fill-current" />
                            </button>
                          )}
                          {onRouteOutbound && (
                            <button
                              type="button"
                              data-testid="trace-outbound-route-btn"
                              onClick={onRouteOutbound}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[11px] font-semibold whitespace-nowrap g-tap"
                            >
                              <Navigation className="w-3 h-3" />
                              Tracer
                            </button>
                          )}
                          <a
                            href={outboundMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="outbound-gmaps-link"
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[10.5px] font-medium text-[var(--tx-2)] hover:text-[var(--blue)] whitespace-nowrap"
                          >
                            <ExternalLink className="w-2.5 h-2.5" />
                            {isOutboundFlight ? 'Vols' : 'Maps'}
                          </a>
                        </div>
                      </div>
                    );
                  })()}

                  {visibleDayGroups.map((group) => {
                    const daySummary = computeDayScheduleSummary(group.waypoints);
                    const dayElev = dailyMetricByDay.get(group.dayNumber);
                    const daySpec = dayRouteSpecMap.get(group.dayNumber);
                    const dayColor = getTripDayColor(activeTrip.id, trips, group.dayNumber, theme);
                    const lodgingReturnLeg = daySpec?.legs.find((l) => l.isLodgingReturn) ?? null;
                    const gmapsWaypoints = lodgingReturnLeg
                      ? [...group.waypoints, lodgingReturnLeg.to]
                      : group.waypoints;
                    const gmapsDayUrl = buildGoogleMapsDayUrl(gmapsWaypoints, {
                      departDate: activeTrip.startDate,
                    });
                    return (
                      <section
                        key={group.dayNumber}
                        className="hp-card p-4 space-y-3 min-w-0"
                      >
                        {/* Clean Day Header + Quiet Inline Actions */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{backgroundColor: dayColor}}
                                title={`Couleur du Jour ${group.dayNumber} sur la carte`}
                              />
                              {dayElev?.isHikingDay && (
                                <Mountain
                                  aria-label="Journée de randonnée"
                                  className="w-3.5 h-3.5 text-[var(--green)] shrink-0"
                                />
                              )}
                              <h4 className="font-head text-[14px] font-bold text-[var(--tx)] tabular-nums shrink-0">
                                Jour {group.dayNumber}
                              </h4>
                              {group.dateLabel && (
                                <span className="text-[11.5px] text-[var(--tx-3)] truncate tabular-nums">
                                  · {group.dateLabel}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px] font-medium">
                              {daySummary.totalKm > 0 && (
                                <span className="text-[var(--tx-2)]">
                                  {formatDistanceShort(daySummary.totalKm)}
                                </span>
                              )}
                              {daySummary.totalTravelMin > 0 && (
                                <span className="text-[var(--tx-3)]">
                                  · ~{formatDurationMin(daySummary.totalTravelMin)}
                                </span>
                              )}
                              {dayElev?.hasElevationData && dayElev.elevationGainM > 0 && (
                                <span className="text-[var(--green)] font-semibold">
                                  · {formatElevationMeters(dayElev.elevationGainM, '+')}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium pt-0.5">
                            {group.waypoints.length >= 2 && (
                              <button
                                type="button"
                                onClick={() => onRouteDay(group.waypoints)}
                                className="inline-flex items-center gap-1 text-[var(--blue)] hover:underline whitespace-nowrap g-focus rounded"
                              >
                                <Navigation className="w-3 h-3" />
                                Tracer
                              </button>
                            )}
                            {group.waypoints.length >= 2 && onAnimateDay && (
                              <button
                                type="button"
                                data-testid={`day-animate-btn-${group.dayNumber}`}
                                onClick={() => onAnimateDay(group.dayNumber)}
                                className="inline-flex items-center gap-1 text-[var(--green)] hover:underline whitespace-nowrap g-focus rounded font-semibold"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                Animer 3D
                              </button>
                            )}
                            {gmapsDayUrl && (
                              <a
                                href={gmapsDayUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Ouvrir le Jour ${group.dayNumber}`}
                                className="inline-flex items-center gap-1 text-[var(--tx-3)] hover:text-[var(--tx)] whitespace-nowrap g-focus rounded"
                              >
                                <ExternalLink className="w-3 h-3" />
                                {gmapsDayUrl.includes('/travel/flights')
                                  ? 'Google Vols'
                                  : 'Google Maps'}
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onLaunchAgent(
                                  'team',
                                  `Améliore ou ajuste le Jour ${group.dayNumber} à ${activeTrip.destination} (horaires, ordre optimal, restos ou visites).`,
                                )
                              }
                              className="inline-flex items-center gap-1 text-[var(--tx-3)] hover:text-[var(--purple)] whitespace-nowrap g-focus rounded"
                            >
                              <Sparkles className="w-3 h-3 text-[var(--purple)]" />
                              Ajuster IA
                            </button>
                          </div>
                        </div>

                        {/* Interactive Altimetric Profile for Hiking Days (open by default, collapsible to 1 line) */}
                        {dayElev?.isHikingDay &&
                          (dayElev.hasElevationData && dayElev.profile.length >= 2 ? (
                            <HikingElevationProfileChart
                              day={dayElev}
                              compact
                              collapsible
                              onFocusLocation={onFocusLocation}
                            />
                          ) : elevationLoading && group.waypoints.length >= 2 ? (
                            <div
                              aria-label="Chargement du profil altimétrique"
                              className="bg-[var(--surface)]/75 border border-[var(--border)] rounded-[14px] p-2.5 h-[160px] animate-pulse flex flex-col justify-between"
                            >
                              <div className="h-3 w-28 rounded bg-[var(--surface-3)]" />
                              <div className="h-24 w-full rounded bg-[var(--surface-3)]/70" />
                              <div className="h-2.5 w-44 rounded bg-[var(--surface-3)]" />
                            </div>
                          ) : null)}

                        {/* Clean Vertical Timeline Stops (No Nested Card Boxes or Pill Clutter) */}
                        {group.waypoints.length === 0 ? (
                          <p className="text-[12px] text-[var(--tx-3)] text-center py-3">
                            Journée libre — demandez à l’IA de la remplir.
                          </p>
                        ) : (
                          <ol className="pt-1 border-t border-[var(--border)]">
                            {group.waypoints.map((wp, idx) => {
                              const catVis = getStopCategoryVisual(wp.category);
                              const CatIcon = catVis.icon;
                              const nextWp = group.waypoints[idx + 1];
                              const legKm = nextWp
                                ? computeLegDistanceKm(
                                    {lat: wp.lat, lng: wp.lng},
                                    {lat: nextWp.lat, lng: nextWp.lng},
                                  )
                                : null;
                              const legMin =
                                legKm !== null && nextWp
                                  ? estimateLegTravelMinutes(
                                      legKm,
                                      nextWp.travelMode || wp.travelMode || 'WALKING',
                                    )
                                  : null;
                              const legMode = nextWp?.travelMode || wp.travelMode || 'WALKING';
                              const isHighlighted = highlightedWaypointId === wp.id;
                              const isLast = idx === group.waypoints.length - 1;
                              const stopMapsUrl = buildGoogleMapsPlaceUrl({
                                name: wp.name,
                                lat: wp.lat,
                                lng: wp.lng,
                                placeId: wp.placeId,
                              });
                              const legMapsUrl = nextWp
                                ? buildGoogleMapsLegDirectionsUrl(wp, nextWp, legMode, {
                                    departDate: activeTrip.startDate,
                                    returnDate: activeTrip.endDate,
                                  })
                                : null;
                              const bookingCategory =
                                wp.category === 'hotel' ||
                                wp.category === 'flight' ||
                                wp.category === 'transport'
                                  ? wp.category
                                  : null;
                              const bookingMatch = bookingCategory
                                ? resolveItemBookingStatus({
                                    itemId: wp.id,
                                    name: wp.name,
                                    category: bookingCategory,
                                    notes: wp.notes,
                                    autoDetectedBookings,
                                    tripDocuments,
                                    manualBookedIds,
                                  })
                                : null;

                                const isFlightOrTransport =
                                  wp.category === 'flight' ||
                                  wp.travelMode === 'FLIGHT' ||
                                  wp.category === 'transport';
                                const flightBufferBadge =
                                  wp.category === 'flight' || wp.travelMode === 'FLIGHT'
                                    ? buildFlightStopBufferLabel(wp)
                                    : null;
                                const specLeg = daySpec?.legs[idx] ?? null;

                                return (
                                <li
                                  key={wp.id}
                                  className="min-w-0"
                                  onMouseEnter={() => onHoverWaypoint?.(wp.id)}
                                  onMouseLeave={() => onHoverWaypoint?.(null)}
                                >
                                  <div
                                    className={`w-full flex items-stretch gap-1 rounded-[12px] px-1.5 py-2 transition-colors ${
                                      isHighlighted
                                        ? 'bg-[var(--surface-elevated)]'
                                        : 'hover:bg-[var(--surface-elevated)]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onFocusLocation({lat: wp.lat, lng: wp.lng}, 14)}
                                      className="flex-1 min-w-0 text-left flex items-stretch gap-2.5 g-focus rounded-[10px]"
                                    >
                                      {/* Time + Step Number Column */}
                                      <div className="w-[46px] shrink-0 text-right tabular-nums pt-0.5">
                                        <p className="text-[12px] font-semibold text-[var(--tx)] leading-tight">
                                          {wp.startTime || `#${idx + 1}`}
                                        </p>
                                        {wp.durationMin ? (
                                          <p className="text-[10px] text-[var(--tx-3)] leading-tight mt-0.5">
                                            {formatDurationMin(wp.durationMin)}
                                          </p>
                                        ) : wp.startTime ? (
                                          <p className="text-[10px] text-[var(--tx-3)] leading-tight mt-0.5">
                                            Étape {idx + 1}
                                          </p>
                                        ) : null}
                                      </div>

                                      {/* Vertical Timeline Rail + Numbered Day-Color Node */}
                                      <div className="flex flex-col items-center shrink-0">
                                        <span
                                          className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 relative"
                                          style={{backgroundColor: catVis.bg, color: catVis.accent}}
                                          title={`Arrêt ${idx + 1} · ${getWaypointCategoryLabelFr(wp.category)}`}
                                        >
                                          <CatIcon className="w-3.5 h-3.5" />
                                          <span
                                            className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full text-[8.5px] font-extrabold flex items-center justify-center text-[#0B1220] tabular-nums"
                                            style={{backgroundColor: dayColor}}
                                          >
                                            {idx + 1}
                                          </span>
                                        </span>
                                        {!isLast && (
                                          <span className="w-px flex-1 min-h-[12px] bg-[var(--border-hi)] mt-1" />
                                        )}
                                      </div>

                                      {/* Stop Name, Buffer Info & Quiet Metadata */}
                                      <div className="min-w-0 flex-1 pt-0.5">
                                        <p className="text-[13px] font-semibold text-[var(--tx)] leading-snug">
                                          {wp.name}
                                        </p>
                                        {flightBufferBadge && (
                                          <p
                                            data-testid={`stop-flight-buffer-${wp.id}`}
                                            className="text-[10.5px] font-medium text-[var(--blue)] mt-0.5 tabular-nums"
                                          >
                                            {flightBufferBadge}
                                          </p>
                                        )}
                                        {wp.notes && (
                                          <p className="text-[11.5px] text-[var(--tx-2)] line-clamp-2 mt-0.5 leading-snug">
                                            {wp.notes}
                                          </p>
                                        )}
                                        <p className="text-[10.5px] text-[var(--tx-3)] mt-1 tabular-nums">
                                          {getWaypointCategoryLabelFr(wp.category)}
                                          {typeof wp.estimatedCost === 'number' && wp.estimatedCost > 0
                                            ? ` · ${wp.estimatedCost} ${activeTrip.budgetCurrency}`
                                            : ''}
                                        </p>
                                      </div>
                                    </button>

                                    <div className="self-start mt-0.5 flex items-center gap-1 shrink-0">
                                      {isFlightOrTransport && onOpenFlightFinder && (
                                        <button
                                          type="button"
                                          data-testid={`stop-flight-finder-${wp.id}`}
                                          onClick={() =>
                                            onOpenFlightFinder({
                                              origin: departureOrigin?.label || 'Montréal (YUL)',
                                              destination: activeTrip.destination || wp.name,
                                              departDate: activeTrip.startDate,
                                              returnDate: activeTrip.endDate,
                                              mode:
                                                wp.category === 'flight' || wp.travelMode === 'FLIGHT'
                                                  ? 'FLIGHT'
                                                  : wp.travelMode === 'DRIVING'
                                                    ? 'DRIVING'
                                                    : 'TRANSIT',
                                              legScope: /retour|return/i.test(wp.name)
                                                ? 'return'
                                                : 'roundtrip',
                                              stopLabel: wp.name,
                                            })
                                          }
                                          title="Rechercher et comparer des vols / transports avec l'IA ($ CAD)"
                                          aria-label={`Comparer vols ou transports pour ${wp.name}`}
                                          className="w-7 h-7 rounded-full inline-flex items-center justify-center bg-[var(--blue-bg)] text-[var(--blue)] hover:opacity-90 transition-opacity shrink-0 g-tap g-focus"
                                        >
                                          {wp.category === 'flight' || wp.travelMode === 'FLIGHT' ? (
                                            <Plane className="w-3.5 h-3.5" />
                                          ) : (
                                            <TrainFront className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                      {bookingMatch && (
                                        <button
                                          type="button"
                                          data-testid={`stop-booking-status-${wp.id}`}
                                          onClick={() => toggleManualBooked(wp.id)}
                                          title={
                                            bookingMatch.status === 'booked'
                                              ? `Réservé (${bookingMatch.sourceLabel}) — cliquer pour modifier`
                                              : 'Aucune confirmation trouvée dans Mail / DriveAI — cliquer si réservé'
                                          }
                                          className={`h-6 px-2 rounded-full text-[10px] font-semibold border inline-flex items-center gap-1 whitespace-nowrap g-tap ${
                                            bookingMatch.status === 'booked'
                                              ? 'bg-[var(--green-bg)] text-[var(--green)] border-[var(--green)]/35'
                                              : 'bg-[var(--surface-2)] text-[var(--tx-3)] border-[var(--border)] hover:text-[var(--tx)]'
                                          }`}
                                        >
                                          {bookingMatch.status === 'booked' ? (
                                            <Check className="w-2.5 h-2.5 shrink-0" />
                                          ) : (
                                            <Mail className="w-2.5 h-2.5 shrink-0 opacity-75" />
                                          )}
                                          <span>{bookingMatch.label}</span>
                                        </button>
                                      )}
                                      {/* Exact Google Maps Place Link (works for drafts & planned trips) */}
                                      <a
                                        href={stopMapsUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        data-testid={`stop-gmaps-link-${wp.id}`}
                                        title={`Ouvrir ${wp.name} dans Google Maps`}
                                        aria-label={`Ouvrir ${wp.name} dans Google Maps`}
                                        className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--tx-3)] hover:text-[var(--blue)] hover:bg-[var(--surface-2)] transition-colors shrink-0 g-tap g-focus"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                      </a>
                                    </div>
                                  </div>

                                  {/* Interactive Inter-Stop Route Connector: clear transport mode + multimodal P+R transfer + 1-click trace */}
                                  {legKm !== null && legMin !== null && nextWp && (
                                    <div className="flex items-center gap-2 px-1.5 py-1 text-[11px] text-[var(--tx-2)] tabular-nums min-w-0">
                                      <span className="w-[46px] shrink-0" />
                                      <span className="w-6 shrink-0 flex justify-center">
                                        <span className="w-px h-5 bg-[var(--border-hi)]" />
                                      </span>
                                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <button
                                          type="button"
                                          data-testid={`trace-leg-${group.dayNumber}-${idx}`}
                                          onClick={() => {
                                            if (onRouteLeg) {
                                              onRouteLeg(wp, nextWp, legMode);
                                            } else {
                                              onRouteDay([wp, nextWp]);
                                            }
                                          }}
                                          title={`Tracer le trajet exact de ${wp.name} vers ${nextWp.name}`}
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--blue)]/60 hover:text-[var(--blue)] transition-colors g-tap truncate max-w-full"
                                        >
                                          <ModeMiniIcon mode={legMode} className="w-3 h-3 text-[var(--blue)] shrink-0" />
                                          <span className="font-medium truncate">
                                            {getTravelModeLabelFr(legMode)} · {formatDistanceShort(legKm)} · ~
                                            {formatDurationMin(legMin)}
                                          </span>
                                          <Navigation className="w-2.5 h-2.5 opacity-70 shrink-0" />
                                        </button>
                                        {specLeg?.multimodalTransfer && (
                                          <span
                                            data-testid={`leg-multimodal-${group.dayNumber}-${idx}`}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--amber-bg)] text-[var(--amber)] text-[10px] font-semibold whitespace-nowrap"
                                          >
                                            {specLeg.multimodalTransfer.label}
                                          </span>
                                        )}
                                        {legMapsUrl && (
                                          <a
                                            href={legMapsUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            data-testid={`leg-gmaps-link-${group.dayNumber}-${idx}`}
                                            title={
                                              legMapsUrl.includes('/travel/flights')
                                                ? `Vol sur Google Vols : ${wp.name} → ${nextWp.name}`
                                                : `Itinéraire exact Google Maps : ${wp.name} → ${nextWp.name}`
                                            }
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10.5px] font-medium text-[var(--tx-3)] hover:text-[var(--blue)] hover:bg-[var(--surface)] transition-colors whitespace-nowrap"
                                          >
                                            <ExternalLink className="w-2.5 h-2.5" />
                                            {legMapsUrl.includes('/travel/flights')
                                              ? 'Google Vols'
                                              : 'Maps'}
                                          </a>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </li>
                              );
                            })}

                            {/* Automatic End-of-Day Return to Lodging Step (keeps timeline synced with mapped route!) */}
                            {lodgingReturnLeg && (
                              <li
                                key={`lodging-ret-${group.dayNumber}`}
                                data-testid={`day-${group.dayNumber}-lodging-return`}
                                className="min-w-0 pt-1.5 mt-1 border-t border-dashed border-[var(--border)]"
                              >
                                <div className="flex items-center justify-between gap-2 px-1.5 py-1.5 rounded-[10px] bg-[var(--surface)]/70">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onFocusLocation(
                                        {lat: lodgingReturnLeg.to.lat, lng: lodgingReturnLeg.to.lng},
                                        15,
                                      )
                                    }
                                    className="flex items-center gap-2 min-w-0 text-left g-tap"
                                  >
                                    <span
                                      className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                                      style={{backgroundColor: `${dayColor}22`, color: dayColor}}
                                    >
                                      <Bed className="w-3.5 h-3.5" />
                                    </span>
                                    <div className="min-w-0">
                                      <p className="text-[12px] font-semibold text-[var(--tx)] truncate">
                                        Retour logement · {lodgingReturnLeg.to.name}
                                      </p>
                                      <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums">
                                        {getTravelModeLabelFr(lodgingReturnLeg.mode)} ·{' '}
                                        {formatDistanceShort(lodgingReturnLeg.distanceKm)}
                                      </p>
                                    </div>
                                  </button>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {onRouteLeg && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onRouteLeg(
                                            lodgingReturnLeg.from,
                                            lodgingReturnLeg.to,
                                            lodgingReturnLeg.mode,
                                          )
                                        }
                                        className="h-6 px-2 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[10.5px] font-medium text-[var(--tx-2)] hover:text-[var(--blue)] whitespace-nowrap g-tap"
                                      >
                                        Tracer
                                      </button>
                                    )}
                                    <a
                                      href={buildGoogleMapsLegDirectionsUrl(
                                        lodgingReturnLeg.from,
                                        lodgingReturnLeg.to,
                                        lodgingReturnLeg.mode,
                                        {departDate: activeTrip.startDate},
                                      )}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="h-6 px-2 rounded-full text-[10.5px] font-medium text-[var(--tx-3)] hover:text-[var(--blue)] inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <ExternalLink className="w-2.5 h-2.5" />
                                      Maps
                                    </a>
                                  </div>
                                </div>
                              </li>
                            )}
                          </ol>
                        )}
                      </section>
                    );
                  })}

                  {/* Explicit Detailed Return Route Card (Aller -> Étapes -> Retour sur routes réelles) */}
                  {(() => {
                    const {returnLeg} = buildOutboundAndReturnLegs(waypoints, departureOrigin);
                    if (!returnLeg) return null;
                    const returnMapsUrl = buildGoogleMapsLegDirectionsUrl(
                      {name: returnLeg.fromLabel, ...returnLeg.from},
                      {name: returnLeg.toLabel, ...returnLeg.to},
                      returnLeg.travelMode,
                      {departDate: activeTrip.endDate || activeTrip.startDate},
                    );
                    const isReturnFlight =
                      returnLeg.isLongFlight || returnMapsUrl.includes('/travel/flights');
                    return (
                      <div
                        data-testid="trip-return-route-card"
                        className="hp-card p-3.5 flex items-center justify-between gap-2 min-w-0"
                      >
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-[var(--tx)] truncate">
                            {returnLeg.label}
                          </p>
                          <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate">
                            {getTravelModeLabelFr(returnLeg.travelMode)} ·{' '}
                            {formatDistanceShort(returnLeg.distanceKm)} ·{' '}
                            {isReturnFlight ? 'Vol retour · Enreg. -2h30' : 'Route réelle'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onOpenFlightFinder && (
                            <button
                              type="button"
                              data-testid="return-flight-finder-btn"
                              onClick={() =>
                                onOpenFlightFinder({
                                  origin: departureOrigin?.label || returnLeg.toLabel,
                                  destination: activeTrip.destination || returnLeg.fromLabel,
                                  departDate: activeTrip.startDate,
                                  returnDate: activeTrip.endDate,
                                  mode: isReturnFlight
                                    ? 'FLIGHT'
                                    : returnLeg.travelMode === 'TRANSIT'
                                      ? 'TRANSIT'
                                      : 'DRIVING',
                                  legScope: 'return',
                                  stopLabel: returnLeg.label,
                                })
                              }
                              title="Comparer vols & transports retour avec l'IA ($ CAD)"
                              aria-label="Comparer vols et transports retour avec l'IA"
                              className="w-7 h-7 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] inline-flex items-center justify-center hover:opacity-90 g-tap"
                            >
                              {isReturnFlight ? (
                                <Plane className="w-3.5 h-3.5" />
                              ) : (
                                <TrainFront className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          {onAnimateReturn && (
                            <button
                              type="button"
                              data-testid="animate-return-route-btn"
                              onClick={onAnimateReturn}
                              title="Animer le trajet retour en 3D"
                              aria-label="Animer le trajet retour en 3D"
                              className="w-7 h-7 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--green)] inline-flex items-center justify-center hover:border-[var(--green)]/50 g-tap"
                            >
                              <Play className="w-3 h-3 fill-current" />
                            </button>
                          )}
                          {onRouteReturn && (
                            <button
                              type="button"
                              data-testid="trace-return-route-btn"
                              onClick={onRouteReturn}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[11px] font-semibold whitespace-nowrap g-tap"
                            >
                              <Navigation className="w-3 h-3" />
                              Tracer retour
                            </button>
                          )}
                          <a
                            href={returnMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="return-gmaps-link"
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[10.5px] font-medium text-[var(--tx-2)] hover:text-[var(--blue)] whitespace-nowrap"
                          >
                            <ExternalLink className="w-2.5 h-2.5" />
                            {isReturnFlight ? 'Google Vols' : 'Maps'}
                          </a>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              TAB 2: BUDGET (Daily Burn KPIs + Recharts Donut + AI Price Check)
             ================================================================ */}
          {sectionTab === 'budget' && (
            <div className="space-y-3.5 min-w-0" data-testid="trip-budget-section">
              {/* Daily Budget KPI strip */}
              <div className="grid grid-cols-2 gap-2.5 safe-grid">
                <div className="hp-fact">
                  <p className="text-[12px] text-[var(--tx-3)]">Dépensé / jour</p>
                  <p className="font-head text-[18px] font-bold text-[var(--tx)] tabular-nums mt-0.5">
                    {budgetStats.perDaySpent.toFixed(0)} {activeTrip.budgetCurrency}
                  </p>
                </div>
                <div className="hp-fact">
                  <p className="text-[12px] text-[var(--tx-3)]">
                    {budgetStats.overBudget ? 'Dépassement' : 'Marge restante'}
                  </p>
                  <p
                    className={`font-head text-[18px] font-bold tabular-nums mt-0.5 ${
                      budgetStats.overBudget ? 'text-[var(--alert)]' : 'text-[var(--positive)]'
                    }`}
                  >
                    {target > 0
                      ? budgetStats.overBudget
                        ? `+${Math.abs(budgetStats.remaining).toFixed(0)} ${activeTrip.budgetCurrency}`
                        : `${budgetStats.remaining.toFixed(0)} ${activeTrip.budgetCurrency}`
                      : 'Libre'}
                  </p>
                </div>
              </div>

              {/* Recharts Category Donut (multi-currency converted automatically) */}
              <ExpenseCategoryChart
                expenses={expenses}
                currency={tripCurrency}
                fxRates={fxRates}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
              />

              {/* Multi-Currency Conversion Banner when foreign currency is selected or used */}
              {foreignCurrenciesPresent.length > 0 && (
                <div
                  data-testid="fx-conversion-banner"
                  className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[14px] px-3 py-2 flex items-center justify-between gap-2 text-[11px] tabular-nums"
                >
                  <span className="text-[var(--tx-2)] truncate">
                    Conversion auto → {tripCurrency} :{' '}
                    <strong className="text-[var(--tx)]">
                      {foreignCurrenciesPresent
                        .slice(0, 2)
                        .map((c) => formatExchangeRateBadge(c, tripCurrency, fxRates))
                        .filter(Boolean)
                        .join(' · ')}
                    </strong>
                  </span>
                  <span className="text-[10px] text-[var(--tx-3)] shrink-0">
                    {fxLive ? 'Taux réel' : 'Taux ref.'}
                  </span>
                </div>
              )}

              {/* 1-tap AI Price Checkers directly inside Budget */}
              <div className="grid grid-cols-2 gap-1.5 safe-grid">
                <button
                  type="button"
                  onClick={() =>
                    onLaunchAgent(
                      'transport',
                      `Compare les prix réalistes d'avion, train et navettes pour ${activeTrip.destination} en ${tripCurrency} avec liens de réservation.`,
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[11px] font-semibold text-[var(--tx)] g-tap truncate"
                >
                  <Plane className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
                  <span className="truncate">Prix vols &amp; trains</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchAgent(
                      'budget',
                      `Estime un budget complet (${tripCurrency}) hébergements, repas et activités pour ${tripDurationDays} jours à ${activeTrip.destination}.`,
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[11px] font-semibold text-[var(--tx)] g-tap truncate"
                >
                  <Wallet className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                  <span className="truncate">Estimer hôtels</span>
                </button>
              </div>

              {/* AI-managed expenses list (zero manual forms or delete buttons) */}
              {visibleExpenses.length > 0 && (
                <ul className="divide-y divide-[var(--divider)] hp-card overflow-hidden">
                  {visibleExpenses.map((ex) => {
                    const exCurr = normalizeCurrencyCode(ex.currency);
                    const isForeign = exCurr !== tripCurrency;
                    const convertedVal = isForeign
                      ? convertCurrency(Number(ex.amount) || 0, exCurr, tripCurrency, fxRates)
                      : Number(ex.amount) || 0;
                    return (
                      <li
                        key={ex.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[var(--tx)] truncate">
                            {ex.title}
                          </p>
                          <p className="text-[11px] text-[var(--tx-3)] tabular-nums">
                            {getExpenseCategoryLabel(ex.category)} · {ex.date}
                          </p>
                        </div>
                        <div className="text-right tabular-nums shrink-0">
                          <p className="text-[13px] font-semibold text-[var(--tx)] leading-tight">
                            {Number(ex.amount).toFixed(0)} {exCurr}
                          </p>
                          {isForeign && (
                            <p className="text-[10px] text-[var(--blue)] leading-tight">
                              ≈ {convertedVal.toFixed(0)} {tripCurrency}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Future Ecosystem Integration Note — FinanceAI */}
              <div
                data-testid="ecosystem-note-financeai-trip"
                className="rounded-[12px] border border-dashed border-[var(--border-hi)] bg-[var(--surface-2)]/55 px-3 py-2 text-[11px] text-[var(--tx-2)]"
              >
                <strong className="text-[var(--tx)]">{ECOSYSTEM_NOTES.financeai.appName} :</strong>{' '}
                {ECOSYSTEM_NOTES.financeai.detailNote}
              </div>
            </div>
          )}

          {/* ================================================================
              TAB 3: DOCUMENTS DU VOYAGE (Passeport, Billets, Réservations · DriveAI)
             ================================================================ */}
          {sectionTab === 'docs' && (
            <div data-testid="trip-docs-section" className="min-w-0">
              <TripDocumentsPanel
                compact
                tripTitle={activeTrip.title}
                destination={activeTrip.destination}
                documents={tripDocuments}
                onChangeDocuments={onChangeTripDocuments ?? (() => {})}
                autoDetectedBookings={autoDetectedBookings}
              />
            </div>
          )}

          {/* ================================================================
              TAB 3: PRÉPA (Bookings & Packing Checklist + Offline Pack)
             ================================================================ */}
          {sectionTab === 'prep' && (
            <div className="space-y-3.5 min-w-0" data-testid="trip-prep-section">
              {/* Progress, Readiness Milestones & AI Checklist Helper */}
              <div className="hp-card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ListChecks className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <span className="text-[13.5px] font-semibold text-[var(--tx)] tabular-nums">
                      Préparation · {checklistDoneCount}/{checklist.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onLaunchAgent(
                        'architect',
                        `Crée une checklist ultra-pratique (réservations, météo, équipement) pour ${tripDurationDays} jours à ${activeTrip.destination}.`,
                      )
                    }
                    className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[var(--purple-bg)] text-[var(--purple)] text-[11.5px] font-semibold g-tap whitespace-nowrap"
                  >
                    <SpectralSparkleIcon className="w-3 h-3" />
                    Checklist IA
                  </button>
                </div>
                <div className="w-full h-1.5 bg-[var(--surface-elevated)] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${
                        checklist.length > 0
                          ? Math.round((checklistDoneCount / checklist.length) * 100)
                          : 0
                      }%`,
                      backgroundColor: 'var(--positive)',
                    }}
                  />
                </div>
                <div className="flex items-center gap-3 text-[11.5px] flex-wrap pt-0.5">
                  {readiness.checks.map((chk) => (
                    <button
                      key={chk.key}
                      type="button"
                      onClick={() => {
                        if (chk.key === 'stops') setSectionTab('plan');
                        else if (chk.key === 'budget') setSectionTab('budget');
                      }}
                      className={`inline-flex items-center gap-1 g-focus rounded ${
                        chk.done ? 'text-[var(--tx)] font-medium' : 'text-[var(--tx-3)]'
                      }`}
                    >
                      <Check
                        className={`w-3 h-3 ${
                          chk.done ? 'text-[var(--positive)]' : 'opacity-30'
                        }`}
                      />
                      <span>{chk.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Grouped Checklist: clean hairline-divided rows (no nested card boxes) */}
              {(['booking', 'packing'] as const).map((grp) => {
                const items = checklist.filter((i) => i.group === grp);
                if (items.length === 0) return null;
                return (
                  <div
                    key={grp}
                    className="hp-card px-4 py-3 space-y-1"
                  >
                    <p className="text-[11.5px] font-semibold text-[var(--tx-3)] pb-1">
                      {grp === 'booking' ? 'Réservations & logistique' : 'Valise & essentiels'}
                    </p>
                    <ul className="divide-y divide-[var(--divider)]">
                      {items.map((item) => (
                        <li key={item.id} className="min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              updateChecklist((prev) =>
                                prev.map((it) =>
                                  it.id === item.id ? {...it, done: !it.done} : it,
                                ),
                              )
                            }
                            className="w-full min-w-0 text-left flex items-center gap-2.5 py-2.5 text-[13px] g-tap"
                          >
                            <span
                              className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                item.done
                                  ? 'bg-[var(--positive)] border-[var(--positive)] text-[var(--on-blue)]'
                                  : 'border-[var(--border-hi)]'
                              }`}
                            >
                              {item.done && <Check className="w-3 h-3" />}
                            </span>
                            <span
                              className={`truncate ${
                                item.done
                                  ? 'line-through text-[var(--tx-3)]'
                                  : 'text-[var(--tx)] font-medium'
                              }`}
                            >
                              {item.label}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}

              {/* Offline Pack Card */}
              <div className="hp-card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-[var(--tx)]">
                      Accès hors-ligne
                    </p>
                    <p className="text-[12px] text-[var(--tx-3)]">
                      {activeTripIsCached
                        ? 'Étapes, notes et budget prêts sans réseau.'
                        : 'Téléchargez ce voyage pour le consulter sans réseau.'}
                    </p>
                  </div>
                  {activeTripIsCached && (
                    <VerifiedCheckIcon tone="green" className="w-4 h-4 shrink-0" />
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void onCacheActiveTrip()}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 text-[12px] font-semibold bg-[var(--surface-elevated)] hover:bg-[var(--surface-3)] text-[var(--tx)] rounded-full g-tap whitespace-nowrap"
                  >
                    <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" />
                    {activeTripIsCached ? 'Actualiser pack' : 'Sauver hors-ligne'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenOfflineManager}
                    className="h-8 px-3.5 text-[12px] font-medium text-[var(--tx-2)] hover:text-[var(--tx)] rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-3)] g-tap whitespace-nowrap"
                  >
                    Gérer les packs
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              TAB 4: NOTES & RECHERCHE IA
             ================================================================ */}
          {sectionTab === 'notes' && (
            <div className="min-w-0" data-testid="trip-notes-section">
              {notesSlot}
            </div>
          )}
        </>
      )}
    </div>
  );
};
