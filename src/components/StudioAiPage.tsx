import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowRight,
  BedDouble,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  CloudSun,
  Compass,
  ExternalLink,
  FolderArchive,
  FolderKanban,
  HardDrive,
  LayoutGrid,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Plane,
  Plus,
  RotateCcw,
  ShieldAlert,
  TrainFront,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import type {
  ChatMessage,
  Expense,
  LatLngPoint,
  RouteEndpoint,
  Trip,
  TripNote,
  Waypoint,
} from '../types/travel';
import {
  SPECIALIST_AGENTS,
  getSpecialistAgentMeta,
  type AgentAppAction,
  type DepartureOrigin,
  type SpecialistAgentId,
  type TripOptionProposal,
} from '../utils/travelAgents';
import {ECOSYSTEM_NOTES} from '../utils/ecosystemNotes';
import {formatCad} from '../utils/currency';
import {
  buildOutboundAndReturnLegs,
  buildTripDayRouteSpecs,
  sortTripWaypointsByDayAndTime,
} from '../utils/routeSolver';
import {getTripDayColor, getTripPrimaryColor} from '../utils/tripColors';
import {
  computeDocumentsReadiness,
  type AutoBookingLike,
  type TripDocumentItem,
} from '../utils/tripDocuments';
import type {TripChecklistItem} from '../utils/tripInsights';
import {
  buildGoogleMapsDayUrl,
  buildGoogleMapsLegDirectionsUrl,
  buildGoogleMapsPlaceUrl,
  resolveRealLodgingUrl,
} from '../utils/tripSchedule';
import {
  addDaysToIso,
  formatTripDateRangeFr,
  formatTripDisplayTitle,
  getSeasonLabelFr,
  getTripDurationDays,
} from '../utils/tripPlanner';
import {
  loadManualBookedIds,
  resolveItemBookingStatus,
  saveManualBookedIds,
} from '../utils/bookingStatus';
import type {TripWeatherPayload} from '../utils/weather';
import {ConciergePanel, type ExternalAssistantRequest} from './ConciergePanel';
import {DepartureOriginBar} from './DepartureOriginBar';
import type {FlightFinderContext} from './FlightTransportFinderModal';
import {PlaceAutocompleteInput} from './PlaceAutocompleteInput';
import {TripDocumentsPanel} from './TripDocumentsPanel';

export type StudioViewId = 'overview' | 'documents' | SpecialistAgentId;

interface StudioAiPageProps {
  projects: Trip[];
  activeProjectId: string | null;
  onSelectProject: (tripId: string | null) => void;
  onCreateNewProject: () => void;
  selectedDestination: RouteEndpoint | null;
  onSelectDestination: (dest: RouteEndpoint | null) => void;
  onUpdateProjectDates?: (startDate: string, endDate: string) => void;
  activeTripDestination?: string;
  activeTripCenter?: LatLngPoint;
  activeSpecialist: SpecialistAgentId;
  onChangeSpecialist: (agent: SpecialistAgentId) => void;
  controlledStudioView?: StudioViewId;
  onChangeStudioView?: (view: StudioViewId) => void;
  overviewTripsPanelSlot?: React.ReactNode;
  onOpenFlightFinder?: (ctx: FlightFinderContext) => void;
  messagesBySpecialist: Record<string, ChatMessage[]>;
  onMessagesChangeForSpecialist: (
    agent: SpecialistAgentId,
    updater: React.SetStateAction<ChatMessage[]>,
  ) => void;
  tripContextSummary: string;
  tripCurrency?: string;
  tripStartDate?: string;
  tripEndDate?: string;
  weather?: TripWeatherPayload | null;
  weatherContext?: string;
  waypoints?: Waypoint[];
  expenses?: Expense[];
  notes?: TripNote[];
  checklist?: TripChecklistItem[];
  tripDocuments?: TripDocumentItem[];
  onChangeTripDocuments?: (updater: (prev: TripDocumentItem[]) => TripDocumentItem[]) => void;
  autoDetectedBookings?: AutoBookingLike[];
  onRouteReturn?: () => void;
  onFocusLocation?: (pt: LatLngPoint, zoom?: number) => void;
  mapCenter: LatLngPoint;
  departureOrigin?: DepartureOrigin | null;
  gpsLoading?: boolean;
  onChangeDepartureOrigin?: (origin: DepartureOrigin) => void;
  onLocateDepartureGps?: () => void;
  externalRequest?: ExternalAssistantRequest | null;
  onClearExternalRequest?: () => void;
  onBusyChange?: (busy: boolean) => void;
  onBeforeAutoApply?: (meta: {messageId: string; summary: string}) => void;
  canUndo?: boolean;
  onUndoLastAiChange?: () => void;
  onChooseTripOption: (option: TripOptionProposal, asDraft: boolean) => Promise<void> | void;
  onExecuteAction: (action: AgentAppAction) => Promise<void>;
  onFocusDestinationOnMap: () => void;
  onOpenPlan: () => void;
  onOpenBudget: () => void;
  onFitTripOnMap: () => void;
  onSyncCalendar: () => void;
  compactMapSplit?: boolean;
  onToggleMapSplit?: () => void;
  onCloseMobileToMap?: () => void;
}

const SPECIALIST_ICON_MAP: Record<SpecialistAgentId, React.ComponentType<{className?: string}>> = {
  planner: Compass,
  lodging: BedDouble,
  flights: Plane,
  transit: TrainFront,
  sights: Camera,
  avoid: ShieldAlert,
  food: UtensilsCrossed,
  budget: Wallet,
  practical: ClipboardCheck,
};

export const StudioAiPage: React.FC<StudioAiPageProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onCreateNewProject,
  selectedDestination,
  onSelectDestination,
  onUpdateProjectDates,
  activeTripDestination,
  activeTripCenter,
  activeSpecialist,
  onChangeSpecialist,
  controlledStudioView,
  onChangeStudioView,
  overviewTripsPanelSlot,
  onOpenFlightFinder,
  messagesBySpecialist,
  onMessagesChangeForSpecialist,
  tripContextSummary,
  tripCurrency = 'CAD',
  tripStartDate,
  tripEndDate,
  weather = null,
  weatherContext,
  waypoints = [],
  expenses = [],
  notes = [],
  checklist = [],
  tripDocuments = [],
  onChangeTripDocuments,
  autoDetectedBookings = [],
  onRouteReturn,
  onFocusLocation,
  mapCenter,
  departureOrigin,
  gpsLoading = false,
  onChangeDepartureOrigin,
  onLocateDepartureGps,
  externalRequest,
  onClearExternalRequest,
  onBusyChange,
  onBeforeAutoApply,
  canUndo = false,
  onUndoLastAiChange,
  onChooseTripOption,
  onExecuteAction,
  onFocusDestinationOnMap,
  onOpenPlan,
  onOpenBudget,
  onFitTripOnMap,
  onSyncCalendar,
  compactMapSplit = false,
  onToggleMapSplit,
  onCloseMobileToMap,
}) => {
  const [destInputText, setDestInputText] = useState(selectedDestination?.label || '');
  const [resolvingDest, setResolvingDest] = useState(false);
  const [destError, setDestError] = useState<string | null>(null);
  const [editingDeparture, setEditingDeparture] = useState(false);
  const [editingDates, setEditingDates] = useState(false);
  const [draftStartInput, setDraftStartInput] = useState(tripStartDate || '');
  const [draftEndInput, setDraftEndInput] = useState(tripEndDate || '');
  const [localStudioView, setLocalStudioView] = useState<StudioViewId>(
    controlledStudioView ?? activeSpecialist,
  );
  const studioView: StudioViewId = controlledStudioView ?? localStudioView;
  const setStudioView = (next: StudioViewId) => {
    setLocalStudioView(next);
    onChangeStudioView?.(next);
  };
  const [existingExpanded, setExistingExpanded] = useState(true);
  const bookingStorageKey = activeProjectId ?? '__new__';
  const [manualBookedIds, setManualBookedIds] = useState<Record<string, boolean>>(() =>
    loadManualBookedIds(bookingStorageKey),
  );

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  useEffect(() => {
    setDestInputText(selectedDestination?.label || '');
  }, [activeProjectId, selectedDestination?.label]);

  useEffect(() => {
    setDraftStartInput(tripStartDate || '');
    setDraftEndInput(tripEndDate || '');
  }, [activeProjectId, tripStartDate, tripEndDate]);

  useEffect(() => {
    setManualBookedIds(loadManualBookedIds(bookingStorageKey));
  }, [bookingStorageKey]);

  const toggleManualBooked = (itemId: string) => {
    setManualBookedIds((prev) => {
      const next = {...prev, [itemId]: !prev[itemId]};
      saveManualBookedIds(bookingStorageKey, next);
      return next;
    });
  };

  // Keep studioView synced if an external action triggers a specialist directly
  useEffect(() => {
    if (externalRequest) {
      setStudioView(activeSpecialist);
    }
  }, [externalRequest, activeSpecialist]);

  const hasValidDates = Boolean(
    tripStartDate &&
      tripEndDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(tripStartDate) &&
      /^\d{4}-\d{2}-\d{2}$/.test(tripEndDate) &&
      tripEndDate >= tripStartDate,
  );
  const seasonLabel = getSeasonLabelFr(tripStartDate || draftStartInput);
  const dateRangeShort = hasValidDates
    ? formatTripDateRangeFr(tripStartDate!, tripEndDate!)
    : null;
  const durationDaysCount = hasValidDates
    ? getTripDurationDays(tripStartDate!, tripEndDate!)
    : null;

  const applyDurationPreset = (days: number) => {
    const baseStart =
      draftStartInput && /^\d{4}-\d{2}-\d{2}$/.test(draftStartInput)
        ? draftStartInput
        : new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const nextEnd = addDaysToIso(baseStart, Math.max(0, days - 1));
    setDraftStartInput(baseStart);
    setDraftEndInput(nextEnd);
    onUpdateProjectDates?.(baseStart, nextEnd);
  };

  const handleConfirmDates = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draftStartInput || !draftEndInput || draftEndInput < draftStartInput) return;
    onUpdateProjectDates?.(draftStartInput, draftEndInput);
    setEditingDates(false);
  };

  const activeMeta = getSpecialistAgentMeta(activeSpecialist);
  const rawActiveMessages = messagesBySpecialist?.[activeSpecialist];
  const activeMessages = Array.isArray(rawActiveMessages) ? rawActiveMessages : undefined;

  const sortedWaypoints = useMemo(() => sortTripWaypointsByDayAndTime(waypoints), [waypoints]);
  const lodgingWaypoints = useMemo(
    () => sortedWaypoints.filter((w) => w.category === 'hotel'),
    [sortedWaypoints],
  );
  const flightWaypoints = useMemo(
    () => sortedWaypoints.filter((w) => w.category === 'flight'),
    [sortedWaypoints],
  );
  const transitWaypoints = useMemo(
    () => sortedWaypoints.filter((w) => w.category === 'transport'),
    [sortedWaypoints],
  );
  const sightWaypoints = useMemo(
    () => sortedWaypoints.filter((w) => w.category === 'sight' || w.category === 'hike'),
    [sortedWaypoints],
  );
  const foodWaypoints = useMemo(
    () => sortedWaypoints.filter((w) => w.category === 'restaurant'),
    [sortedWaypoints],
  );
  const totalBudgetCad = useMemo(
    () => expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [expenses],
  );
  const docsReadiness = useMemo(() => computeDocumentsReadiness(tripDocuments), [tripDocuments]);
  const terminalLegs = useMemo(
    () => buildOutboundAndReturnLegs(sortedWaypoints, departureOrigin),
    [sortedWaypoints, departureOrigin],
  );

  const dayCount = useMemo(() => {
    const days = new Set(sortedWaypoints.map((w) => w.dayNumber));
    return days.size;
  }, [sortedWaypoints]);

  const selectCategoryView = (view: StudioViewId) => {
    setStudioView(view);
    if (view !== 'overview' && view !== 'documents') {
      onChangeSpecialist(view);
    }
  };

  const handleConfirmTypedDestination = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const query = destInputText.trim();
    if (query.length < 2 || resolvingDest) return;
    setResolvingDest(true);
    setDestError(null);
    try {
      const res = await fetch('/api/maps/geocode', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({query}),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          found?: boolean;
          label?: string;
          lat?: number;
          lng?: number;
        };
        if (data.found && typeof data.lat === 'number' && typeof data.lng === 'number') {
          const resolved: RouteEndpoint = {
            label: data.label || query,
            lat: data.lat,
            lng: data.lng,
          };
          setDestInputText(resolved.label);
          onSelectDestination(resolved);
          return;
        }
      }
      onSelectDestination({label: query});
    } catch {
      onSelectDestination({label: query});
    } finally {
      setResolvingDest(false);
    }
  };

  const handleUseActiveTripDestination = async () => {
    if (!activeTripDestination) return;
    setDestInputText(activeTripDestination);
    if (activeTripCenter) {
      onSelectDestination({
        label: activeTripDestination,
        lat: activeTripCenter.lat,
        lng: activeTripCenter.lng,
      });
      return;
    }
    setResolvingDest(true);
    try {
      const res = await fetch('/api/maps/geocode', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({query: activeTripDestination}),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          found?: boolean;
          label?: string;
          lat?: number;
          lng?: number;
        };
        if (data.found && typeof data.lat === 'number' && typeof data.lng === 'number') {
          onSelectDestination({
            label: data.label || activeTripDestination,
            lat: data.lat,
            lng: data.lng,
          });
          return;
        }
      }
      onSelectDestination({label: activeTripDestination});
    } catch {
      onSelectDestination({label: activeTripDestination});
    } finally {
      setResolvingDest(false);
    }
  };

  // Build category-specific "Déjà prévu dans ce projet" summary shown ABOVE the AI editor
  const categoryExistingSummary = useMemo(() => {
    const items: Array<{label: string; meta?: string; url?: string; pt?: LatLngPoint}> = [];
    let emptyHint = 'Rien encore enregistré pour cette catégorie. Utilisez l’assistant IA ci-dessous pour la bâtir.';
    let footerNote: string | null = null;

    if (activeSpecialist === 'planner') {
      sortedWaypoints.slice(0, 6).forEach((w) =>
        items.push({
          label: `J${w.dayNumber}${w.startTime ? ` · ${w.startTime}` : ''} — ${w.name}`,
          meta: w.travelMode,
          url: buildGoogleMapsPlaceUrl({name: w.name, lat: w.lat, lng: w.lng, placeId: w.placeId}),
          pt: {lat: w.lat, lng: w.lng},
        }),
      );
      if (terminalLegs.returnLeg) {
        items.push({
          label: terminalLegs.returnLeg.label,
          meta: `${terminalLegs.returnLeg.distanceKm.toFixed(1)} km · Retour`,
          url: buildGoogleMapsLegDirectionsUrl(
            {name: terminalLegs.returnLeg.fromLabel, ...terminalLegs.returnLeg.from},
            {name: terminalLegs.returnLeg.toLabel, ...terminalLegs.returnLeg.to},
            terminalLegs.returnLeg.travelMode,
          ),
        });
      }
      emptyHint = 'Aucun itinéraire encore enregistré. Lancez les questions IA ci-dessous pour comparer 3 brouillons.';
    } else if (activeSpecialist === 'lodging') {
      lodgingWaypoints.forEach((w) =>
        items.push({
          label: w.name,
          meta: [
            `Jour ${w.dayNumber}`,
            w.estimatedCost ? formatCad(w.estimatedCost) : '',
            w.notes ? w.notes.slice(0, 48) : '',
          ]
            .filter(Boolean)
            .join(' · '),
          url: buildGoogleMapsPlaceUrl({name: w.name, lat: w.lat, lng: w.lng, placeId: w.placeId}),
          pt: {lat: w.lat, lng: w.lng},
        }),
      );
      expenses
        .filter((e) => e.category === 'lodging')
        .forEach((e) =>
          items.push({
            label: e.title,
            meta: `${formatCad(e.amount)} (dépense logement)`,
          }),
        );
      emptyHint = 'Aucun hébergement encore choisi. Demandez à l’agent Logements de comparer Airbnb, Booking.com et Vrbo.';
    } else if (activeSpecialist === 'flights') {
      flightWaypoints.forEach((w) =>
        items.push({
          label: w.name,
          meta: `Jour ${w.dayNumber}${w.startTime ? ` · ${w.startTime}` : ''}`,
          pt: {lat: w.lat, lng: w.lng},
        }),
      );
      expenses
        .filter((e) => e.category === 'flight')
        .forEach((e) => items.push({label: e.title, meta: formatCad(e.amount)}));
      emptyHint = 'Aucun vol encore enregistré. Demandez à l’agent Vols de comparer les options aller-retour en $ CAD.';
    } else if (activeSpecialist === 'transit') {
      if (terminalLegs.outbound) {
        items.push({
          label: terminalLegs.outbound.label,
          meta: `${terminalLegs.outbound.distanceKm.toFixed(1)} km`,
          url: buildGoogleMapsLegDirectionsUrl(
            {name: terminalLegs.outbound.fromLabel, ...terminalLegs.outbound.from},
            {name: terminalLegs.outbound.toLabel, ...terminalLegs.outbound.to},
            terminalLegs.outbound.travelMode,
          ),
        });
      }
      transitWaypoints.forEach((w) =>
        items.push({
          label: `J${w.dayNumber} — ${w.name}`,
          meta: w.travelMode,
          pt: {lat: w.lat, lng: w.lng},
        }),
      );
      if (terminalLegs.returnLeg) {
        items.push({
          label: terminalLegs.returnLeg.label,
          meta: `${terminalLegs.returnLeg.distanceKm.toFixed(1)} km · Retour route`,
          url: buildGoogleMapsLegDirectionsUrl(
            {name: terminalLegs.returnLeg.fromLabel, ...terminalLegs.returnLeg.from},
            {name: terminalLegs.returnLeg.toLabel, ...terminalLegs.returnLeg.to},
            terminalLegs.returnLeg.travelMode,
          ),
        });
      }
      emptyHint = 'Aucun trajet détaillé encore enregistré. Demandez à l’agent Trajets de planifier l’aller, les déplacements et le retour.';
    } else if (activeSpecialist === 'sights') {
      sightWaypoints.slice(0, 8).forEach((w) =>
        items.push({
          label: `J${w.dayNumber} — ${w.name}`,
          meta: w.notes ? w.notes.slice(0, 52) : undefined,
          url: buildGoogleMapsPlaceUrl({name: w.name, lat: w.lat, lng: w.lng, placeId: w.placeId}),
          pt: {lat: w.lat, lng: w.lng},
        }),
      );
      emptyHint = 'Aucune visite ou activité enregistrée. Demandez à l’agent À voir les incontournables et concerts/événements.';
    } else if (activeSpecialist === 'food') {
      foodWaypoints.slice(0, 8).forEach((w) =>
        items.push({
          label: `J${w.dayNumber} — ${w.name}`,
          meta: w.estimatedCost ? formatCad(w.estimatedCost) : w.notes?.slice(0, 44),
          url: buildGoogleMapsPlaceUrl({name: w.name, lat: w.lat, lng: w.lng, placeId: w.placeId}),
          pt: {lat: w.lat, lng: w.lng},
        }),
      );
      emptyHint = 'Aucun restaurant enregistré. Demandez à l’agent Restos des adresses locales et cafés selon la météo.';
    } else if (activeSpecialist === 'budget') {
      if (activeProject?.budgetTarget) {
        items.push({
          label: `Objectif budget : ${formatCad(activeProject.budgetTarget)}`,
          meta: `Prévu / dépensé : ${formatCad(totalBudgetCad)} (${expenses.length} poste${expenses.length > 1 ? 's' : ''})`,
        });
      }
      expenses.slice(0, 5).forEach((e) =>
        items.push({
          label: e.title,
          meta: formatCad(e.amount),
        }),
      );
      footerNote = `${ECOSYSTEM_NOTES.financeai.appName} : ${ECOSYSTEM_NOTES.financeai.shortNote}`;
      emptyHint = 'Aucune dépense encore enregistrée. Demandez à l’agent Budget de chiffrer tout le voyage en $ CAD.';
    } else if (activeSpecialist === 'avoid') {
      notes
        .filter((n) => /évit|evit|piège|piege|arnaque|danger/i.test(`${n.title} ${n.content}`))
        .slice(0, 5)
        .forEach((n) => items.push({label: n.title, meta: n.content.slice(0, 60)}));
      emptyHint = 'Aucune note « À éviter » enregistrée. Demandez à l’agent À éviter les pièges touristiques, horaires et quartiers.';
    } else if (activeSpecialist === 'practical') {
      checklist.slice(0, 6).forEach((c) =>
        items.push({
          label: `${c.done ? '✓' : '○'} ${c.label}`,
          meta: c.done ? 'Fait' : 'À faire',
        }),
      );
      emptyHint = 'Aucune tâche logistique enregistrée. Demandez à l’agent Logistique la check-list météo, valise et formalités.';
    }

    return {items, emptyHint, footerNote};
  }, [
    activeSpecialist,
    sortedWaypoints,
    lodgingWaypoints,
    flightWaypoints,
    transitWaypoints,
    sightWaypoints,
    foodWaypoints,
    expenses,
    notes,
    checklist,
    activeProject,
    totalBudgetCad,
    terminalLegs,
  ]);

  const dayRouteSpecs = useMemo(
    () => buildTripDayRouteSpecs(waypoints, {departureOrigin}),
    [waypoints, departureOrigin],
  );
  const activeProjectColor = useMemo(
    () => getTripPrimaryColor(activeProjectId, projects, 'dark'),
    [activeProjectId, projects],
  );
  const avoidNotes = useMemo(
    () =>
      notes.filter((n) =>
        /évit|evit|piège|piege|arnaque|danger|vigilance/i.test(`${n.title} ${n.content}`),
      ),
    [notes],
  );
  const checklistDoneCount = useMemo(
    () => checklist.filter((c) => c.done).length,
    [checklist],
  );
  const budgetPct = useMemo(() => {
    const target = Number(activeProject?.budgetTarget ?? 0);
    if (target <= 0) return 0;
    return Math.min(100, Math.round((totalBudgetCad / target) * 100));
  }, [activeProject?.budgetTarget, totalBudgetCad]);

  const weatherHeadline = useMemo(() => {
    if (!weather?.days?.length) return null;
    const d0 = weather.days[0];
    return `${d0.dayShortFr} ${Math.round(d0.tempMax)}°/${Math.round(d0.tempMin)}° · ${d0.conditionLabel}${
      d0.precipProb >= 25 ? ` (${Math.round(d0.precipProb)}% pluie)` : ''
    }`;
  }, [weather]);

  return (
    <div
      data-testid="studio-ai-page"
      className="flex flex-col h-full min-h-0 bg-[var(--bg)] text-[var(--tx)] min-w-0"
    >
      {/* Top Studio Header Bar — Clean Visual Context + Dates + Map Toggle */}
      <header className="shrink-0 bg-[var(--surface)] border-b border-[var(--divider)] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="font-head text-[16px] font-bold text-[var(--tx)] leading-tight truncate">
                {activeProject
                  ? formatTripDisplayTitle(
                      activeProject.destination,
                      activeProject.startDate,
                      activeProject.endDate,
                    )
                  : selectedDestination && hasValidDates
                    ? formatTripDisplayTitle(selectedDestination.label, tripStartDate, tripEndDate)
                    : 'Nouveau projet'}
              </h1>
              {activeProject && studioView !== 'overview' && (
                <button
                  type="button"
                  data-testid="studio-header-overview-btn"
                  onClick={() => selectCategoryView('overview')}
                  className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--blue)] hover:underline whitespace-nowrap shrink-0 g-tap"
                >
                  <span>Vue complète</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 text-[12px] text-[var(--tx-2)] mt-0.5 min-w-0 flex-wrap">
              {selectedDestination ? (
                <>
                  <button
                    type="button"
                    data-testid="studio-selected-destination-btn"
                    onClick={onFocusDestinationOnMap}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--blue)] hover:underline truncate max-w-[220px] sm:max-w-[260px] g-tap"
                  >
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{selectedDestination.label}</span>
                  </button>
                  {onUpdateProjectDates && (
                    <>
                      <span aria-hidden="true" className="text-[var(--tx-3)]">
                        ·
                      </span>
                      <button
                        type="button"
                        data-testid="studio-dates-btn"
                        onClick={() => setEditingDates((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--tx-2)] hover:text-[var(--blue)] whitespace-nowrap g-tap"
                      >
                        <Calendar className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
                        <span>
                          {dateRangeShort
                            ? `${dateRangeShort}${seasonLabel ? ` · ${seasonLabel}` : ''}`
                            : 'Choisir dates'}
                        </span>
                      </button>
                    </>
                  )}
                  {weatherHeadline && (
                    <>
                      <span aria-hidden="true" className="text-[var(--tx-3)]">
                        ·
                      </span>
                      <span
                        data-testid="studio-header-weather"
                        title={ECOSYSTEM_NOTES.meteoscope.shortNote}
                        className="inline-flex items-center gap-1 text-[11.5px] text-[var(--tx-2)] whitespace-nowrap"
                      >
                        <CloudSun className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                        <span>{weatherHeadline}</span>
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    data-testid="studio-change-destination-btn"
                    onClick={() => {
                      setDestInputText('');
                      onSelectDestination(null);
                    }}
                    className="text-[11px] font-medium text-[var(--tx-3)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap"
                  >
                    Modifier
                  </button>
                </>
              ) : (
                <span className="text-[var(--tx-3)] truncate">
                  Destination + dates requises
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onChangeDepartureOrigin && onLocateDepartureGps && (
            <button
              type="button"
              onClick={() => setEditingDeparture((v) => !v)}
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-3)] text-[12px] font-medium text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap g-tap"
            >
              <span className="truncate max-w-[140px]">
                {departureOrigin?.label
                  ? `Départ : ${departureOrigin.label.split(',')[0]}`
                  : 'Départ'}
              </span>
            </button>
          )}

          {onToggleMapSplit && (
            <button
              type="button"
              data-testid="studio-toggle-map-split"
              onClick={onToggleMapSplit}
              title={compactMapSplit ? 'Studio large' : 'Plus de carte'}
              className="hidden min-[960px]:inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-3)] text-[12px] font-medium text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap g-tap"
            >
              {compactMapSplit ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Studio large</span>
                </>
              ) : (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Plus de carte</span>
                </>
              )}
            </button>
          )}

          {onCloseMobileToMap && (
            <button
              type="button"
              onClick={onCloseMobileToMap}
              className="min-[760px]:hidden inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--surface-elevated)] text-[12px] font-medium text-[var(--tx)] whitespace-nowrap g-tap"
            >
              <MapPin className="w-3.5 h-3.5 text-[var(--accent)]" />
              Carte 3D
            </button>
          )}
        </div>
      </header>

      {/* Inline Dates Editor Bar */}
      {editingDates && onUpdateProjectDates && (
        <form
          onSubmit={handleConfirmDates}
          className="shrink-0 px-4 sm:px-5 py-2.5 border-b border-[var(--divider)] bg-[var(--surface)] flex items-center gap-2 flex-wrap"
        >
          <input
            type="date"
            value={draftStartInput}
            onChange={(e) => {
              const nextStart = e.target.value;
              setDraftStartInput(nextStart);
              if (!draftEndInput || draftEndInput < nextStart) {
                setDraftEndInput(addDaysToIso(nextStart, 4));
              }
            }}
            className="h-8 px-2.5 rounded-[12px] bg-[var(--surface-elevated)] text-[12px] text-[var(--tx)] tabular-nums g-input"
          />
          <ArrowRight className="w-3.5 h-3.5 text-[var(--tx-3)]" />
          <input
            type="date"
            value={draftEndInput}
            min={draftStartInput || undefined}
            onChange={(e) => setDraftEndInput(e.target.value)}
            className="h-8 px-2.5 rounded-[12px] bg-[var(--surface-elevated)] text-[12px] text-[var(--tx)] tabular-nums g-input"
          />
          <div className="flex items-center gap-1">
            {[3, 5, 7, 14].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => applyDurationPreset(d)}
                className="h-7 px-2.5 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--accent-tint)] text-[11.5px] font-semibold text-[var(--tx-2)] hover:text-[var(--accent)] tabular-nums g-tap"
              >
                {d}j
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={!draftStartInput || !draftEndInput || draftEndInput < draftStartInput}
            className="h-8 px-3.5 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold disabled:opacity-40 g-tap"
          >
            Valider
          </button>
        </form>
      )}

      {/* Collapsible Departure Bar when editing */}
      {editingDeparture && onChangeDepartureOrigin && onLocateDepartureGps && (
        <div className="shrink-0 px-4 sm:px-5 py-2.5 border-b border-[var(--divider)] bg-[var(--surface)]">
          <DepartureOriginBar
            departureOrigin={departureOrigin ?? null}
            gpsLoading={gpsLoading}
            compact
            onChangeDepartureOrigin={(origin) => {
              onChangeDepartureOrigin(origin);
              setEditingDeparture(false);
            }}
            onLocateDepartureGps={onLocateDepartureGps}
          />
        </div>
      )}

      {/* Main Dedicated Studio Body: Sidebar (Projects + Vue complète + 9 Categories + Documents) + Main Canvas */}
      <div className="flex-1 min-h-0 flex flex-col min-[900px]:flex-row min-w-0 overflow-hidden">
        <nav
          aria-label="Projets de voyage, vue complète et catégories IA"
          data-testid="studio-specialists-nav"
          className="shrink-0 border-b min-[900px]:border-b-0 min-[900px]:border-r border-[var(--divider)] bg-[var(--surface)] min-[900px]:w-[236px] overflow-x-auto min-[900px]:overflow-y-auto panel-scroll"
        >
          {/* Travel Projects Switcher */}
          <div
            data-testid="studio-projects-switcher"
            className="p-2.5 min-[900px]:p-3 border-b border-[var(--divider)] space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--tx-3)]">
                <FolderKanban className="w-3.5 h-3.5" />
                Projets de voyage
              </span>
              <button
                type="button"
                data-testid="studio-new-project-btn"
                onClick={() => {
                  setDestInputText('');
                  onCreateNewProject();
                }}
                className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap g-tap"
              >
                <Plus className="w-3 h-3" />
                Nouveau
              </button>
            </div>

            <div className="flex min-[900px]:flex-col gap-1 overflow-x-auto no-scrollbar">
              <button
                type="button"
                data-testid="studio-project-new"
                onClick={() => {
                  setDestInputText('');
                  onSelectProject(null);
                }}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] text-[12.5px] text-left transition-colors whitespace-nowrap shrink-0 g-tap ${
                  activeProjectId === null
                    ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-elevated)] font-medium'
                }`}
              >
                <span className="truncate">+ Nouveau projet</span>
              </button>
              {projects.map((proj) => {
                const isSelected = activeProjectId === proj.id;
                const isDraft = proj.status === 'draft';
                const projColor = getTripPrimaryColor(proj.id, projects, 'dark');
                return (
                  <button
                    key={proj.id}
                    type="button"
                    data-testid={`studio-project-${proj.id}`}
                    onClick={() => onSelectProject(proj.id)}
                    className={`flex items-center justify-between gap-1.5 px-3 py-2 rounded-[12px] text-[12.5px] text-left transition-colors whitespace-nowrap min-[900px]:whitespace-normal shrink-0 g-tap ${
                      isSelected
                        ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-elevated)] font-medium'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{backgroundColor: projColor}}
                      />
                      <span className="truncate">
                        {formatTripDisplayTitle(proj.destination, proj.startDate, proj.endDate)}
                      </span>
                    </span>
                    {isDraft && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--warning-tint)] text-[var(--warning)] shrink-0">
                        Brouillon
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Navigation: Vue complète (Tout voir) + Documents + 9 Specialist Categories */}
          <div className="flex min-[900px]:flex-col gap-1 p-2.5 min-[900px]:p-3">
            <p className="hidden min-[900px]:block px-2.5 pt-0.5 pb-1 text-[11.5px] font-medium text-[var(--tx-3)] truncate">
              {activeProject ? `Vues · ${activeProject.title}` : 'Vues du projet'}
            </p>

            {/* Vue complète (Tout voir) */}
            <button
              type="button"
              data-testid="studio-view-overview-btn"
              aria-current={studioView === 'overview' ? 'page' : undefined}
              onClick={() => selectCategoryView('overview')}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] text-[13px] transition-colors whitespace-nowrap shrink-0 g-tap g-focus ${
                studioView === 'overview'
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-elevated)] font-medium'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <LayoutGrid className="w-4 h-4 shrink-0" />
                <span className="truncate">Vue complète</span>
              </span>
              {sortedWaypoints.length > 0 && (
                <span className="text-[11px] tabular-nums opacity-75">{sortedWaypoints.length}</span>
              )}
            </button>

            {/* Documents du voyage (DriveAI) */}
            <button
              type="button"
              data-testid="studio-view-documents-btn"
              aria-current={studioView === 'documents' ? 'page' : undefined}
              onClick={() => selectCategoryView('documents')}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] text-[13px] transition-colors whitespace-nowrap shrink-0 g-tap g-focus ${
                studioView === 'documents'
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-elevated)] font-medium'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <FolderArchive className="w-4 h-4 shrink-0" />
                <span className="truncate">Documents</span>
              </span>
              <span className="text-[11px] tabular-nums opacity-75">
                {docsReadiness.ready}/{docsReadiness.total}
              </span>
            </button>

            <div className="hidden min-[900px]:block my-1.5 border-t border-[var(--divider)]" />
            <p className="hidden min-[900px]:block px-2.5 pt-0.5 pb-1 text-[11.5px] font-medium text-[var(--tx-3)] truncate">
              Par catégorie (Déjà fait + IA)
            </p>

            {SPECIALIST_AGENTS.map((agent) => {
              const Icon = SPECIALIST_ICON_MAP[agent.id];
              const isActive = studioView === agent.id;
              const agentMsgs = messagesBySpecialist?.[agent.id];
              const threadCount = Array.isArray(agentMsgs)
                ? agentMsgs.filter((m) => m && m.role === 'user').length
                : 0;
              return (
                <button
                  key={agent.id}
                  type="button"
                  data-testid={`specialist-btn-${agent.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => selectCategoryView(agent.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] text-[13px] transition-colors whitespace-nowrap shrink-0 g-tap g-focus ${
                    isActive
                      ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-elevated)] font-medium'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{agent.shortLabel}</span>
                  </span>
                  {threadCount > 0 && (
                    <span className="text-[11px] tabular-nums opacity-75">{threadCount}</span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Main Workspace Canvas */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {studioView === 'documents' ? (
            <div className="flex-1 overflow-y-auto panel-scroll px-4 sm:px-6 py-4">
              <TripDocumentsPanel
                tripTitle={activeProject?.title}
                destination={selectedDestination?.label || activeTripDestination}
                documents={tripDocuments}
                onChangeDocuments={onChangeTripDocuments ?? (() => {})}
                autoDetectedBookings={autoDetectedBookings}
              />
            </div>
          ) : studioView === 'overview' ? (
            <div
              data-testid="studio-overview-view"
              className="flex-1 overflow-y-auto panel-scroll px-4 sm:px-6 py-4"
            >
              {activeProject && overviewTripsPanelSlot ? (
                <div className="max-w-[660px] mx-auto min-w-0" data-testid="studio-overview-trips-panel">
                  {overviewTripsPanelSlot}
                </div>
              ) : (
              <div className="max-w-[960px] mx-auto space-y-4">
                {/* Overview Header */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="font-head text-[18px] font-bold text-[var(--tx)]">
                      {activeProject
                        ? formatTripDisplayTitle(
                            activeProject.destination,
                            activeProject.startDate,
                            activeProject.endDate,
                          )
                        : 'Vue complète'}
                    </h2>
                  </div>
                  {sortedWaypoints.length > 0 && (
                    <button
                      type="button"
                      onClick={onFitTripOnMap}
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-[var(--surface)] hover:bg-[var(--surface-elevated)] text-[12px] font-semibold text-[var(--accent)] g-tap"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      Tout cadrer sur la carte 3D
                    </button>
                  )}
                </div>

                {/* Weather Banner + Meteoscope Note */}
                <div
                  data-testid="studio-overview-weather"
                  className="hp-card p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CloudSun className="w-4 h-4 text-[var(--warning)] shrink-0" />
                      <h3 className="text-[13.5px] font-semibold text-[var(--tx)] truncate">
                        Météo prise en compte partout
                        {selectedDestination?.label ? ` · ${selectedDestination.label.split(',')[0]}` : ''}
                      </h3>
                    </div>
                    <span className="hp-pill hp-pill-pos whitespace-nowrap">
                      Active dans tous les agents IA
                    </span>
                  </div>
                  {weather && weather.days.length > 0 ? (
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                      {weather.days.slice(0, 5).map((d) => (
                        <div
                          key={d.date}
                          className="bg-[var(--surface-elevated)] rounded-[12px] px-3 py-2 text-[11.5px] tabular-nums"
                        >
                          <p className="text-[var(--tx-3)] font-semibold">{d.dayShortFr}</p>
                          <p className="font-bold text-[var(--tx)] mt-0.5">
                            {Math.round(d.tempMax)}° / {Math.round(d.tempMin)}°
                          </p>
                          <p className="text-[10.5px] text-[var(--tx-2)] truncate">
                            {d.conditionLabel}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[12.5px] text-[var(--tx-3)]">
                      Sélectionnez une destination pour charger les prévisions locales et adapter
                      automatiquement activités, trajets et valise.
                    </p>
                  )}
                  <p
                    data-testid="ecosystem-note-meteoscope-studio"
                    className="text-[11.5px] text-[var(--tx-3)] border-t border-[var(--divider)] pt-2.5"
                  >
                    <strong className="text-[var(--tx-2)]">{ECOSYSTEM_NOTES.meteoscope.appName} :</strong>{' '}
                    {ECOSYSTEM_NOTES.meteoscope.detailNote}
                  </p>
                </div>

                {/* All-Category Overview Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Itinéraire & Retour */}
                  <div className="hp-card p-4 space-y-2 flex flex-col">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--tx)]">
                        <Compass className="w-4 h-4 text-[var(--accent)]" />
                        Itinéraire &amp; Trajets
                      </span>
                      <button
                        type="button"
                        onClick={() => selectCategoryView('transit')}
                        className="text-[12px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                      >
                        Modifier IA →
                      </button>
                    </div>
                    <p className="text-[12.5px] text-[var(--tx-2)] tabular-nums">
                      {sortedWaypoints.length > 0
                        ? `${sortedWaypoints.length} étapes sur ${dayCount} jour${dayCount > 1 ? 's' : ''}`
                        : 'Aucune étape encore planifiée.'}
                    </p>
                    {terminalLegs.returnLeg && (
                      <div className="pt-2 border-t border-[var(--divider)] flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="text-[var(--tx-2)] truncate tabular-nums">
                          {terminalLegs.returnLeg.label} ({terminalLegs.returnLeg.distanceKm.toFixed(0)} km)
                        </span>
                        {onRouteReturn && (
                          <button
                            type="button"
                            onClick={onRouteReturn}
                            className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 g-tap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Tracer retour
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Logements */}
                  <div className="hp-card p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--tx)] min-w-0 truncate">
                        <BedDouble className="w-4 h-4 text-[var(--purple)] shrink-0" />
                        <span className="truncate tabular-nums">Logements ({lodgingWaypoints.length})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => selectCategoryView('lodging')}
                        className="text-[12px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                      >
                        Modifier IA →
                      </button>
                    </div>
                    {lodgingWaypoints.length > 0 ? (
                      <ul className="space-y-1 text-[12.5px] text-[var(--tx-2)]">
                        {lodgingWaypoints.slice(0, 3).map((w) => (
                          <li key={w.id} className="truncate">
                            · {w.name}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[12.5px] text-[var(--tx-3)]">
                        Aucun logement retenu (Airbnb, Booking, Vrbo…).
                      </p>
                    )}
                  </div>

                  {/* Vols */}
                  <div className="hp-card p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--tx)] min-w-0 truncate">
                        <Plane className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="truncate tabular-nums">Vols ({flightWaypoints.length})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => selectCategoryView('flights')}
                        className="text-[12px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                      >
                        Modifier IA →
                      </button>
                    </div>
                    <p className="text-[12.5px] text-[var(--tx-2)]">
                      {flightWaypoints.length > 0
                        ? flightWaypoints.map((w) => w.name).slice(0, 2).join(' · ')
                        : 'Aucun vol enregistré pour l’instant.'}
                    </p>
                  </div>

                  {/* À voir & Restos */}
                  <div className="hp-card p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--tx)] min-w-0 truncate">
                        <Camera className="w-4 h-4 text-[var(--positive)] shrink-0" />
                        <span className="truncate tabular-nums">
                          À voir ({sightWaypoints.length}) &amp; Restos ({foodWaypoints.length})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => selectCategoryView('sights')}
                        className="text-[12px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                      >
                        Modifier IA →
                      </button>
                    </div>
                    <p className="text-[12.5px] text-[var(--tx-2)] truncate">
                      {[...sightWaypoints, ...foodWaypoints]
                        .slice(0, 3)
                        .map((w) => w.name)
                        .join(' · ') || 'Aucune visite ni adresse encore ajoutée.'}
                    </p>
                  </div>

                  {/* Budget ($ CAD) + FinanceAI Note */}
                  <div className="hp-card p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--tx)] min-w-0 truncate">
                        <Wallet className="w-4 h-4 text-[var(--warning)] shrink-0" />
                        <span className="truncate">Budget ($ CAD)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => selectCategoryView('budget')}
                        className="text-[12px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                      >
                        Modifier IA →
                      </button>
                    </div>
                    <p className="text-[13px] font-semibold text-[var(--tx)] tabular-nums">
                      {formatCad(totalBudgetCad)}
                      {activeProject?.budgetTarget
                        ? ` / ${formatCad(activeProject.budgetTarget)}`
                        : ' (objectif libre)'}
                    </p>
                    <p
                      data-testid="ecosystem-note-financeai-studio"
                      className="text-[11px] text-[var(--tx-3)] border-t border-[var(--divider)] pt-2"
                    >
                      <strong className="text-[var(--tx-2)]">{ECOSYSTEM_NOTES.financeai.appName} :</strong>{' '}
                      {ECOSYSTEM_NOTES.financeai.shortNote}
                    </p>
                  </div>

                  {/* Documents du voyage + DriveAI Note */}
                  <div className="hp-card p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--tx)] min-w-0 truncate">
                        <FolderArchive className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="truncate tabular-nums">
                          Documents ({docsReadiness.ready}/{docsReadiness.total})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => selectCategoryView('documents')}
                        className="text-[12px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                      >
                        Ouvrir →
                      </button>
                    </div>
                    <p className="text-[12.5px] text-[var(--tx-2)]">
                      Passeport, billets aller-retour, réservations, assurances et pièces utiles.
                    </p>
                    <p className="text-[11px] text-[var(--tx-3)] border-t border-[var(--divider)] pt-2 flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
                      <span>
                        <strong className="text-[var(--tx-2)]">{ECOSYSTEM_NOTES.driveai.appName} :</strong>{' '}
                        {ECOSYSTEM_NOTES.driveai.shortNote}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
              )}
            </div>
          ) : !selectedDestination || !hasValidDates ? (
            <div
              data-testid="studio-destination-gate"
              className="flex-1 overflow-y-auto panel-scroll flex flex-col justify-center px-5 sm:px-8 py-6"
            >
              <div className="w-full max-w-[560px] mx-auto space-y-4 hp-settle">
                <div className="space-y-1">
                  <p className="text-[12px] font-semibold text-[var(--accent)]">
                    {activeMeta.shortLabel}
                  </p>
                  <h2 className="font-head text-[24px] sm:text-[26px] font-bold text-[var(--tx)] leading-[1.15]">
                    Où et quand partez-vous ?
                  </h2>
                </div>

                {/* Step 1: Destination */}
                <form
                  onSubmit={(e) => void handleConfirmTypedDestination(e)}
                  className="hp-card p-5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2.5 text-[14px] font-head font-bold text-[var(--tx)]">
                      <span
                        className="hp-step-badge"
                        style={
                          selectedDestination
                            ? {
                                backgroundColor: 'var(--positive-tint)',
                                color: 'var(--positive)',
                              }
                            : undefined
                        }
                      >
                        {selectedDestination ? '✓' : '1'}
                      </span>
                      Destination
                    </span>
                    {selectedDestination && (
                      <span className="hp-pill hp-pill-pos truncate max-w-[220px]">
                        {selectedDestination.label}
                      </span>
                    )}
                  </div>
                  <div className="flex items-stretch gap-2">
                    <PlaceAutocompleteInput
                      id="studio-destination-input"
                      label="Destination"
                      placeholder="Ex : Lisbonne, Kyoto, Banff..."
                      value={destInputText}
                      onChangeText={(txt) => {
                        setDestInputText(txt);
                        setDestError(null);
                      }}
                      onSelectPlace={(ep) => {
                        setDestInputText(ep.label);
                        onSelectDestination(ep);
                      }}
                    />
                    <button
                      type="submit"
                      data-testid="studio-confirm-destination-btn"
                      disabled={resolvingDest || destInputText.trim().length < 2}
                      className="h-[42px] px-4 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 g-tap g-focus"
                    >
                      {resolvingDest ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <span>Valider</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                  {destError && <p className="text-[12.5px] text-[var(--alert)]">{destError}</p>}
                  {activeTripDestination && !selectedDestination && (
                    <button
                      type="button"
                      data-testid="studio-use-active-trip-dest-btn"
                      disabled={resolvingDest}
                      onClick={() => void handleUseActiveTripDestination()}
                      className="text-[12px] font-semibold text-[var(--accent)] hover:underline g-tap"
                    >
                      Reprendre : {activeTripDestination}
                    </button>
                  )}
                </form>

                {/* Step 2: Mandatory Dates (Season + Events + Prices depend on dates) */}
                <form
                  onSubmit={handleConfirmDates}
                  data-testid="studio-date-gate"
                  className="hp-card p-5 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2.5 text-[14px] font-head font-bold text-[var(--tx)]">
                      <span
                        className="hp-step-badge"
                        style={
                          hasValidDates
                            ? {
                                backgroundColor: 'var(--positive-tint)',
                                color: 'var(--positive)',
                              }
                            : undefined
                        }
                      >
                        {hasValidDates ? '✓' : '2'}
                      </span>
                      Dates du voyage
                    </span>
                    {seasonLabel && (
                      <span className="hp-pill hp-pill-warn tabular-nums">
                        {seasonLabel}
                        {durationDaysCount ? ` · ${durationDaysCount} j` : ''}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-[11.5px] font-medium text-[var(--tx-3)]">Départ</span>
                      <input
                        type="date"
                        data-testid="studio-start-date-input"
                        value={draftStartInput}
                        onChange={(e) => {
                          const nextStart = e.target.value;
                          setDraftStartInput(nextStart);
                          const nextEnd =
                            draftEndInput && draftEndInput >= nextStart
                              ? draftEndInput
                              : addDaysToIso(nextStart, 6);
                          setDraftEndInput(nextEnd);
                          if (nextStart && nextEnd >= nextStart) {
                            onUpdateProjectDates?.(nextStart, nextEnd);
                          }
                        }}
                        className="w-full h-10 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[13px] text-[var(--tx)] tabular-nums g-input"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11.5px] font-medium text-[var(--tx-3)]">Retour</span>
                      <input
                        type="date"
                        data-testid="studio-end-date-input"
                        value={draftEndInput}
                        min={draftStartInput || undefined}
                        onChange={(e) => {
                          const nextEnd = e.target.value;
                          setDraftEndInput(nextEnd);
                          if (draftStartInput && nextEnd >= draftStartInput) {
                            onUpdateProjectDates?.(draftStartInput, nextEnd);
                          }
                        }}
                        className="w-full h-10 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[13px] text-[var(--tx)] tabular-nums g-input"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-[var(--divider)]">
                    <div className="flex items-center gap-1.5">
                      {[3, 5, 7, 14].map((d) => (
                        <button
                          key={d}
                          type="button"
                          data-testid={`studio-duration-preset-${d}`}
                          onClick={() => applyDurationPreset(d)}
                          className="h-8 px-3 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--accent-tint)] text-[12px] font-semibold text-[var(--tx-2)] hover:text-[var(--accent)] tabular-nums g-tap"
                        >
                          {d} jours
                        </button>
                      ))}
                    </div>
                    <button
                      type="submit"
                      data-testid="studio-confirm-dates-btn"
                      disabled={!draftStartInput || !draftEndInput || draftEndInput < draftStartInput}
                      className="h-9 px-4 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 g-tap"
                    >
                      <span>Continuer</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col px-4 sm:px-6 py-4 max-w-[960px] w-full mx-auto space-y-3">
              {/* Visual "Déjà prévu pour cette catégorie" dashboard card RIGHT ABOVE the AI assistant */}
              <section
                data-testid="studio-category-existing"
                className="shrink-0 hp-card overflow-hidden"
              >
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExistingExpanded((v) => !v)}
                    className="flex items-center gap-2.5 min-w-0 text-left g-tap"
                  >
                    <span
                      className="w-7 h-7 rounded-[12px] flex items-center justify-center shrink-0"
                      style={{backgroundColor: `${activeProjectColor}22`, color: activeProjectColor}}
                    >
                      {React.createElement(SPECIALIST_ICON_MAP[activeSpecialist], {
                        className: 'w-3.5 h-3.5',
                      })}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-bold text-[var(--tx)] truncate leading-tight">
                        Déjà prévu · {activeMeta.shortLabel}
                      </p>
                      <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums truncate">
                        {activeSpecialist === 'budget'
                          ? `${formatCad(totalBudgetCad)}${activeProject?.budgetTarget ? ` / ${formatCad(activeProject.budgetTarget)}` : ''} · ${expenses.length} poste${expenses.length > 1 ? 's' : ''}`
                          : activeSpecialist === 'practical'
                            ? `${checklistDoneCount}/${checklist.length} tâches prêtes`
                            : activeSpecialist === 'transit'
                              ? `${dayRouteSpecs.length} jour${dayRouteSpecs.length > 1 ? 's' : ''}${terminalLegs.returnLeg ? ` · Retour ${Math.round(terminalLegs.returnLeg.distanceKm)} km` : ''}`
                              : `${categoryExistingSummary.items.length} élément${categoryExistingSummary.items.length > 1 ? 's' : ''} planifié${categoryExistingSummary.items.length > 1 ? 's' : ''}`}
                      </p>
                    </div>
                    {existingExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 text-[var(--tx-3)] shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--tx-3)] shrink-0" />
                    )}
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    {(activeSpecialist === 'flights' || activeSpecialist === 'transit') &&
                      onOpenFlightFinder && (
                        <button
                          type="button"
                          data-testid="studio-open-flight-finder-btn"
                          onClick={() =>
                            onOpenFlightFinder({
                              origin: departureOrigin?.label || 'Montréal (YUL)',
                              destination:
                                selectedDestination?.label || activeProject?.destination || '',
                              departDate: tripStartDate || '',
                              returnDate: tripEndDate || '',
                              mode: activeSpecialist === 'flights' ? 'FLIGHT' : 'TRANSIT',
                              legScope: 'roundtrip',
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[11.5px] font-semibold whitespace-nowrap g-tap"
                        >
                          {activeSpecialist === 'flights' ? (
                            <Plane className="w-3 h-3" />
                          ) : (
                            <TrainFront className="w-3 h-3" />
                          )}
                          <span>Comparer IA ($ CAD)</span>
                        </button>
                      )}
                    {activeSpecialist === 'transit' && terminalLegs.returnLeg && onRouteReturn && (
                      <button
                        type="button"
                        onClick={onRouteReturn}
                        className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[var(--surface-elevated)] text-[var(--tx)] hover:text-[var(--accent)] text-[11.5px] font-semibold whitespace-nowrap g-tap"
                      >
                        <Navigation className="w-3 h-3" />
                        <span>Tracer retour</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => selectCategoryView('overview')}
                      className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap g-tap"
                    >
                      Tout voir
                    </button>
                  </div>
                </div>

                {existingExpanded && (
                  <div
                    data-testid="studio-category-visual-cards"
                    className="px-4 pb-3.5 pt-2.5 border-t border-[var(--divider)] space-y-2.5 max-h-[210px] overflow-y-auto panel-scroll"
                  >
                    {/* 1. PLANNER: Visual Day-by-Day Color Cards */}
                    {activeSpecialist === 'planner' ? (
                      dayRouteSpecs.length === 0 ? (
                        <p className="text-[12px] text-[var(--tx-3)]">
                          {categoryExistingSummary.emptyHint}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {dayRouteSpecs.map((spec) => {
                            const dayColor = getTripDayColor(activeProjectId, projects, spec.dayNum, 'dark');
                            const dayKm = spec.legs.reduce((s, l) => s + l.distanceKm, 0);
                            return (
                              <div
                                key={spec.dayNum}
                                className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 space-y-1.5 min-w-0"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--tx)] tabular-nums">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full shrink-0"
                                      style={{backgroundColor: dayColor}}
                                    />
                                    Jour {spec.dayNum}
                                  </span>
                                  <span className="text-[10.5px] text-[var(--tx-3)] tabular-nums">
                                    {spec.stops.length} ét.{dayKm > 0.2 ? ` · ${dayKm.toFixed(0)} km` : ''}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[var(--tx-2)] truncate">
                                  {spec.stops.map((s) => s.name.split('—')[0].trim()).join(' → ')}
                                </p>
                                {spec.lodgingEnd && (
                                  <p className="inline-flex items-center gap-1 text-[10.5px] text-[var(--tx-3)] truncate">
                                    <BedDouble className="w-3 h-3 shrink-0" style={{color: dayColor}} />
                                    <span className="truncate">Fin : {spec.lodgingEnd.name}</span>
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : activeSpecialist === 'lodging' ? (
                      /* 2. LODGING: Visual Hotel/Airbnb Cards */
                      lodgingWaypoints.length === 0 &&
                      expenses.filter((e) => e.category === 'lodging').length === 0 ? (
                        <p className="text-[11.5px] text-[var(--tx-3)]">
                          {categoryExistingSummary.emptyHint}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {lodgingWaypoints.map((w) => {
                            const dayColor = getTripDayColor(activeProjectId, projects, w.dayNumber, 'dark');
                            const bk = resolveItemBookingStatus({
                              itemId: w.id,
                              name: w.name,
                              category: 'hotel',
                              notes: w.notes,
                              autoDetectedBookings,
                              tripDocuments,
                              manualBookedIds,
                            });
                            return (
                              <div
                                key={w.id}
                                className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 space-y-1.5 min-w-0"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-[12px] font-bold text-[var(--tx)] truncate">
                                      {w.name}
                                    </p>
                                    <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums flex items-center gap-1.5 mt-0.5">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{backgroundColor: dayColor}}
                                      />
                                      <span>
                                        J{w.dayNumber}
                                        {w.estimatedCost ? ` · ${formatCad(w.estimatedCost)}` : ''}
                                      </span>
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {onFocusLocation && (
                                      <button
                                        type="button"
                                        onClick={() => onFocusLocation({lat: w.lat, lng: w.lng}, 15)}
                                        title="Carte 3D"
                                        className="w-6 h-6 rounded-full bg-[var(--surface)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center justify-center g-tap"
                                      >
                                        <MapPin className="w-3 h-3" />
                                      </button>
                                    )}
                                    <a
                                      href={buildGoogleMapsPlaceUrl({
                                        name: w.name,
                                        lat: w.lat,
                                        lng: w.lng,
                                        placeId: w.placeId,
                                      })}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Google Maps"
                                      className="w-6 h-6 rounded-full bg-[var(--surface)] text-[var(--blue)] inline-flex items-center justify-center g-tap"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    data-testid={`studio-booking-status-${w.id}`}
                                    onClick={() => toggleManualBooked(w.id)}
                                    className={`inline-flex items-center gap-1 text-[10.5px] font-semibold g-tap ${
                                      bk.status === 'booked'
                                        ? 'text-[var(--green)]'
                                        : 'text-[var(--tx-3)] hover:text-[var(--tx)]'
                                    }`}
                                  >
                                    {bk.status === 'booked' ? (
                                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                                    ) : (
                                      <Clock className="w-3 h-3 shrink-0" />
                                    )}
                                    <span>
                                      {bk.label} · {bk.sourceLabel}
                                    </span>
                                  </button>
                                  {(() => {
                                    const lodgingLink = resolveRealLodgingUrl(
                                      {
                                        name: w.name,
                                        platform: /airbnb/i.test(w.name) ? 'Airbnb' : undefined,
                                        pricePerNightCad: w.estimatedCost,
                                      },
                                      selectedDestination?.label || activeProject?.destination || '',
                                      tripStartDate,
                                      tripEndDate,
                                    );
                                    return (
                                      <a
                                        href={lodgingLink.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        data-testid={`studio-lodging-link-${w.id}`}
                                        className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--blue)] hover:underline whitespace-nowrap shrink-0"
                                      >
                                        <span>{lodgingLink.platformLabel}</span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </a>
                                    );
                                  })()}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : activeSpecialist === 'transit' ? (
                      /* 3. TRANSIT: Visual Aller + Day Roads (ending at lodging) + Retour Cards */
                      dayRouteSpecs.length === 0 && !terminalLegs.outbound && !terminalLegs.returnLeg ? (
                        <p className="text-[11.5px] text-[var(--tx-3)]">
                          {categoryExistingSummary.emptyHint}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {terminalLegs.outbound && (
                            <div className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 flex items-center justify-between gap-2 min-w-0">
                              <div className="min-w-0">
                                <p className="text-[11.5px] font-bold text-[var(--tx)] truncate">
                                  {terminalLegs.outbound.label}
                                </p>
                                <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums">
                                  {Math.round(terminalLegs.outbound.distanceKm)} km ·{' '}
                                  {terminalLegs.outbound.isLongFlight ? 'Google Vols' : 'Route'}
                                </p>
                              </div>
                              <a
                                href={buildGoogleMapsLegDirectionsUrl(
                                  {name: terminalLegs.outbound.fromLabel, ...terminalLegs.outbound.from},
                                  {name: terminalLegs.outbound.toLabel, ...terminalLegs.outbound.to},
                                  terminalLegs.outbound.travelMode,
                                  {departDate: tripStartDate, returnDate: tripEndDate},
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={terminalLegs.outbound.isLongFlight ? 'Ouvrir Google Vols' : 'Google Maps'}
                                className="w-6 h-6 rounded-full bg-[var(--surface)] text-[var(--blue)] inline-flex items-center justify-center shrink-0"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                          {dayRouteSpecs.map((spec) => {
                            const dayColor = getTripDayColor(activeProjectId, projects, spec.dayNum, 'dark');
                            const dayKm = spec.legs.reduce((s, l) => s + l.distanceKm, 0);
                            const gStops =
                              spec.lodgingEnd && spec.stops[spec.stops.length - 1]?.id !== spec.lodgingEnd.id
                                ? [...spec.stops, spec.lodgingEnd]
                                : spec.stops;
                            return (
                              <div
                                key={spec.dayNum}
                                className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 flex items-center justify-between gap-2 min-w-0"
                              >
                                <div className="min-w-0">
                                  <p className="text-[11.5px] font-bold text-[var(--tx)] inline-flex items-center gap-1.5 tabular-nums">
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{backgroundColor: dayColor}}
                                    />
                                    J{spec.dayNum} · {dayKm >= 1 ? `${dayKm.toFixed(1)} km` : `${spec.stops.length} ét.`}
                                  </p>
                                  <p className="text-[10.5px] text-[var(--tx-3)] truncate">
                                    {spec.lodgingEnd
                                      ? `Fin : ${spec.lodgingEnd.name}`
                                      : spec.stops.map((s) => s.name).join(' → ')}
                                  </p>
                                </div>
                                {gStops.length >= 2 && (
                                  <a
                                    href={buildGoogleMapsDayUrl(gStops, {departDate: tripStartDate}) ?? '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-6 h-6 rounded-full bg-[var(--surface)] text-[var(--blue)] inline-flex items-center justify-center shrink-0"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            );
                          })}
                          {terminalLegs.returnLeg && (
                            <div className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 flex items-center justify-between gap-2 min-w-0">
                              <div className="min-w-0">
                                <p className="text-[11.5px] font-bold text-[var(--tx)] truncate">
                                  {terminalLegs.returnLeg.label}
                                </p>
                                <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums">
                                  {Math.round(terminalLegs.returnLeg.distanceKm)} km ·{' '}
                                  {terminalLegs.returnLeg.isLongFlight ? 'Google Vols' : 'Route'}
                                </p>
                              </div>
                              <a
                                href={buildGoogleMapsLegDirectionsUrl(
                                  {name: terminalLegs.returnLeg.fromLabel, ...terminalLegs.returnLeg.from},
                                  {name: terminalLegs.returnLeg.toLabel, ...terminalLegs.returnLeg.to},
                                  terminalLegs.returnLeg.travelMode,
                                  {departDate: tripEndDate},
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={terminalLegs.returnLeg.isLongFlight ? 'Ouvrir Google Vols' : 'Google Maps'}
                                className="w-6 h-6 rounded-full bg-[var(--surface)] text-[var(--blue)] inline-flex items-center justify-center shrink-0"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                        </div>
                      )
                    ) : activeSpecialist === 'budget' ? (
                      /* 4. BUDGET: Visual Progress Bar + Expense Tiles + FinanceAI note */
                      <div className="space-y-2">
                        {activeProject?.budgetTarget ? (
                          <div className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between text-[11.5px] tabular-nums">
                              <span className="font-semibold text-[var(--tx)]">
                                {formatCad(totalBudgetCad)} dépensés / prévus
                              </span>
                              <span className="font-bold text-[var(--tx-2)]">
                                {budgetPct}% · Objectif {formatCad(activeProject.budgetTarget)}
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  budgetPct > 90
                                    ? 'bg-[var(--red)]'
                                    : budgetPct > 70
                                      ? 'bg-[var(--amber)]'
                                      : 'bg-[var(--green)]'
                                }`}
                                style={{width: `${Math.max(4, budgetPct)}%`}}
                              />
                            </div>
                          </div>
                        ) : null}
                        {expenses.length > 0 ? (
                          <div className="grid grid-cols-2 gap-1.5">
                            {expenses.slice(0, 6).map((e) => (
                              <div
                                key={e.id}
                                className="bg-[var(--surface-elevated)] rounded-[12px] px-2.5 py-2 flex items-center justify-between gap-2 min-w-0"
                              >
                                <span className="text-[11px] font-medium text-[var(--tx-2)] truncate">
                                  {e.title}
                                </span>
                                <span className="text-[11.5px] font-bold text-[var(--tx)] tabular-nums shrink-0">
                                  {formatCad(e.amount)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11.5px] text-[var(--tx-3)]">
                            {categoryExistingSummary.emptyHint}
                          </p>
                        )}
                      </div>
                    ) : activeSpecialist === 'sights' ||
                      activeSpecialist === 'food' ||
                      activeSpecialist === 'flights' ? (
                      /* 5. SIGHTS / FOOD / FLIGHTS: 2-Column Visual Venue Cards */
                      (() => {
                        const list =
                          activeSpecialist === 'sights'
                            ? sightWaypoints
                            : activeSpecialist === 'food'
                              ? foodWaypoints
                              : flightWaypoints;
                        if (list.length === 0) {
                          return (
                            <p className="text-[11.5px] text-[var(--tx-3)]">
                              {categoryExistingSummary.emptyHint}
                            </p>
                          );
                        }
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {list.slice(0, 8).map((w) => {
                              const dayColor = getTripDayColor(
                                activeProjectId,
                                projects,
                                w.dayNumber,
                                'dark',
                              );
                              return (
                                <div
                                  key={w.id}
                                  className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 flex items-start justify-between gap-2 min-w-0"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[12px] font-semibold text-[var(--tx)] truncate">
                                      {w.name}
                                    </p>
                                    <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums inline-flex items-center gap-1.5 mt-0.5">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{backgroundColor: dayColor}}
                                      />
                                      <span>
                                        J{w.dayNumber}
                                        {w.startTime ? ` · ${w.startTime}` : ''}
                                        {w.estimatedCost ? ` · ${formatCad(w.estimatedCost)}` : ''}
                                      </span>
                                    </p>
                                    {w.notes && (
                                      <p className="text-[10.5px] text-[var(--tx-2)] truncate mt-0.5">
                                        {w.notes}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {activeSpecialist === 'flights' && onOpenFlightFinder && (
                                      <button
                                        type="button"
                                        data-testid={`studio-flight-card-finder-${w.id}`}
                                        onClick={() =>
                                          onOpenFlightFinder({
                                            origin: departureOrigin?.label || 'Montréal (YUL)',
                                            destination:
                                              selectedDestination?.label ||
                                              activeProject?.destination ||
                                              w.name,
                                            departDate: tripStartDate || '',
                                            returnDate: tripEndDate || '',
                                            mode: 'FLIGHT',
                                            legScope: /retour|return/i.test(w.name)
                                              ? 'return'
                                              : 'roundtrip',
                                            stopLabel: w.name,
                                          })
                                        }
                                        title="Comparer et remplacer ce vol avec l'IA ($ CAD)"
                                        aria-label={`Comparer les vols pour ${w.name}`}
                                        className="w-6 h-6 rounded-[7px] bg-[var(--blue-bg)] text-[var(--blue)] inline-flex items-center justify-center g-tap"
                                      >
                                        <Plane className="w-3 h-3" />
                                      </button>
                                    )}
                                    {onFocusLocation && (
                                      <button
                                        type="button"
                                        onClick={() => onFocusLocation({lat: w.lat, lng: w.lng}, 15)}
                                        title="Voir sur la carte"
                                        className="w-6 h-6 rounded-full bg-[var(--surface)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center justify-center g-tap"
                                      >
                                        <MapPin className="w-3 h-3" />
                                      </button>
                                    )}
                                    <a
                                      href={buildGoogleMapsPlaceUrl({
                                        name: w.name,
                                        lat: w.lat,
                                        lng: w.lng,
                                        placeId: w.placeId,
                                      })}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Ouvrir dans Google Maps"
                                      className="w-6 h-6 rounded-full bg-[var(--surface)] text-[var(--blue)] inline-flex items-center justify-center g-tap"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()
                    ) : activeSpecialist === 'practical' ? (
                      /* 6. LOGISTICS: Readiness Progress Bar + Checklist Grid */
                      checklist.length === 0 ? (
                        <p className="text-[11.5px] text-[var(--tx-3)]">
                          {categoryExistingSummary.emptyHint}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[var(--green)]"
                                style={{
                                  width: `${Math.round((checklistDoneCount / Math.max(1, checklist.length)) * 100)}%`,
                                }}
                              />
                            </div>
                            <span className="text-[10.5px] font-semibold text-[var(--tx-2)] tabular-nums">
                              {checklistDoneCount}/{checklist.length}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {checklist.slice(0, 6).map((c) => (
                              <div
                                key={c.id}
                                className="bg-[var(--surface-elevated)] rounded-[12px] px-2.5 py-1.5 flex items-center gap-2 text-[11px] min-w-0"
                              >
                                <span
                                  className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] font-bold shrink-0 ${
                                    c.done
                                      ? 'bg-[var(--green-bg)] text-[var(--green)]'
                                      : 'bg-[var(--surface-2)] text-[var(--tx-3)]'
                                  }`}
                                >
                                  {c.done ? '✓' : '·'}
                                </span>
                                <span
                                  className={`truncate ${
                                    c.done ? 'line-through text-[var(--tx-3)]' : 'text-[var(--tx)]'
                                  }`}
                                >
                                  {c.label}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    ) : /* 7. AVOID: Visual Warning Cards */ avoidNotes.length === 0 ? (
                      <p className="text-[11.5px] text-[var(--tx-3)]">
                        {categoryExistingSummary.emptyHint}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {avoidNotes.slice(0, 4).map((n) => (
                          <div
                            key={n.id}
                            className="bg-[var(--surface-elevated)] rounded-[12px] p-2.5 space-y-1 min-w-0"
                          >
                            <p className="text-[11.5px] font-bold text-[var(--tx)] truncate flex items-center gap-1.5">
                              <ShieldAlert className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                              <span className="truncate">{n.title}</span>
                            </p>
                            <p className="text-[10.5px] text-[var(--tx-2)] line-clamp-2">
                              {n.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Discreet Weather (Meteoscope) or FinanceAI note inside category */}
                    {categoryExistingSummary.footerNote ? (
                      <p className="text-[10.5px] text-[var(--tx-3)] pt-1.5 border-t border-[var(--border)]">
                        {categoryExistingSummary.footerNote}
                      </p>
                    ) : weatherHeadline ? (
                      <p className="text-[10.5px] text-[var(--tx-3)] pt-1.5 border-t border-[var(--border)] flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <CloudSun className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                          <span className="truncate">Météo : {weatherHeadline}</span>
                        </span>
                        <span className="shrink-0 opacity-80">Note : Meteoscope</span>
                      </p>
                    ) : null}
                  </div>
                )}
              </section>

              <div className="flex-1 min-h-0 flex flex-col">
                <ConciergePanel
                  key={`${activeProjectId ?? '__new__'}:${activeSpecialist}:${selectedDestination.label}`}
                  activeSpecialist={activeSpecialist}
                  selectedDestination={selectedDestination}
                  tripContextSummary={tripContextSummary}
                  tripCurrency={tripCurrency}
                  tripDestination={selectedDestination.label}
                  tripStartDate={tripStartDate}
                  tripEndDate={tripEndDate}
                  weatherContext={weatherContext}
                  mapCenter={
                    typeof selectedDestination.lat === 'number' &&
                    typeof selectedDestination.lng === 'number'
                      ? {lat: selectedDestination.lat, lng: selectedDestination.lng}
                      : mapCenter
                  }
                  departureOrigin={departureOrigin}
                  gpsLoading={gpsLoading}
                  onChangeDepartureOrigin={onChangeDepartureOrigin}
                  onLocateDepartureGps={onLocateDepartureGps}
                  showDepartureBar={false}
                  hideTitle
                  externalRequest={externalRequest}
                  onClearExternalRequest={onClearExternalRequest}
                  messages={activeMessages}
                  onMessagesChange={(updater) =>
                    onMessagesChangeForSpecialist(activeSpecialist, updater)
                  }
                  onBusyChange={onBusyChange}
                  onBeforeAutoApply={onBeforeAutoApply}
                  canUndo={canUndo}
                  onUndoLastAiChange={onUndoLastAiChange}
                  onChooseTripOption={onChooseTripOption}
                  onExecuteAction={onExecuteAction}
                  onOpenPlan={onOpenPlan}
                  onOpenBudget={onOpenBudget}
                  onFitTripOnMap={onFitTripOnMap}
                  onSyncCalendar={onSyncCalendar}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
