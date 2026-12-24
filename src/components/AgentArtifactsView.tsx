import React, {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  ArrowRight,
  BedDouble,
  Calendar,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ExternalLink,
  Footprints,
  HardDrive,
  Layers,
  ListChecks,
  MapPin,
  Maximize2,
  Music,
  Navigation,
  Plane,
  RotateCcw,
  Ticket,
  TrainFront,
  Wallet,
  X,
} from 'lucide-react';
import type {TravelMode} from '../types/travel';
import {EXPENSE_CATEGORY_META, getExpenseCategoryLabel} from '../utils/budget';
import {formatCad} from '../utils/currency';
import {getTravelModeLabelFr} from '../utils/tripPlanner';
import {
  buildGoogleMapsLegDirectionsUrl,
  buildGoogleMapsPlaceUrl,
  buildHotelBookingUrl,
  buildLodgingPlatformUrls,
  resolveRealLodgingUrl,
} from '../utils/tripSchedule';
import {
  buildTransportBookingUrl,
  computeArtifactBriefStats,
  summarizeArtifactTab,
  type AgentAppAction,
  type AgentFinalBrief,
  type AgentFollowUpChip,
  type BudgetEstimateArtifact,
  type ChecklistArtifact,
  type ConversationStage,
  type DayPlanArtifact,
  type EventsArtifact,
  type LodgingCompareArtifact,
  type PlacesArtifact,
  type TransportArtifact,
  type TravelArtifact,
} from '../utils/travelAgents';
import {SpectralSparkleIcon, VerifiedCheckIcon} from './GoogleIcons';

interface AgentArtifactsViewProps {
  messageId: string;
  artifacts: TravelArtifact[];
  actions: AgentAppAction[];
  followUps?: AgentFollowUpChip[];
  finalBrief?: AgentFinalBrief;
  stage?: ConversationStage;
  autoAppliedSummary?: string;
  canUndo?: boolean;
  onUndoLastAiChange?: () => void;
  tripDestination?: string;
  tripCurrency?: string;
  tripStartDate?: string;
  tripEndDate?: string;
  openWorkbenchSignal?: number;
  onExecuteAction: (action: AgentAppAction) => Promise<void>;
  onSendFollowUp?: (prompt: string) => void;
  onOpenPlan?: () => void;
  onOpenBudget?: () => void;
  onFitTripOnMap?: () => void;
  onSyncCalendar?: () => void;
}

function ModeIcon({mode, className = 'w-3.5 h-3.5'}: {mode: TravelMode; className?: string}) {
  if (mode === 'FLIGHT') return <Plane className={className} />;
  if (mode === 'TRANSIT') return <TrainFront className={className} />;
  if (mode === 'DRIVING') return <Car className={className} />;
  return <Footprints className={className} />;
}

export const AgentArtifactsView: React.FC<AgentArtifactsViewProps> = ({
  messageId,
  artifacts,
  actions,
  followUps = [],
  finalBrief,
  stage,
  autoAppliedSummary,
  canUndo = false,
  onUndoLastAiChange,
  tripDestination,
  tripCurrency = 'CAD',
  tripStartDate,
  tripEndDate,
  openWorkbenchSignal,
  onExecuteAction,
  onSendFollowUp,
  onOpenPlan,
  onOpenBudget,
  onFitTripOnMap,
  onSyncCalendar,
}) => {
  const [doneKeys, setDoneKeys] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [activeArtifactIdx, setActiveArtifactIdx] = useState(0);
  const [selectedDayByArt, setSelectedDayByArt] = useState<Record<string, number | 'all'>>({});
  const [expandedLists, setExpandedLists] = useState<Record<string, boolean>>({});
  const [platformFilterByArt, setPlatformFilterByArt] = useState<Record<string, string>>({});
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [workbenchTab, setWorkbenchTab] = useState<'all' | number>('all');

  useEffect(() => {
    if (openWorkbenchSignal && openWorkbenchSignal > 0 && artifacts.length > 0) {
      setWorkbenchOpen(true);
    }
  }, [openWorkbenchSignal, artifacts.length]);

  useEffect(() => {
    if (!workbenchOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWorkbenchOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [workbenchOpen]);

  const runAction = async (key: string, action: AgentAppAction) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await onExecuteAction(action);
      setDoneKeys((prev) => ({...prev, [key]: true}));
    } finally {
      setBusyKey(null);
    }
  };

  // Non-mutating map / route / offline actions remain clickable; mutating ones are already auto-applied by AI
  const viewActions = actions.filter(
    (act) =>
      act.type === 'focus_map' || act.type === 'trace_route' || act.type === 'cache_offline',
  );

  const renderDayPlan = (art: DayPlanArtifact, artIdx: number, inWorkbench = false) => {
    const applyAllKey = `${messageId}_dayplan_${artIdx}`;
    const defaultDay = inWorkbench ? 'all' : art.days[0]?.dayNumber ?? 'all';
    const activeDayFilter = selectedDayByArt[applyAllKey] ?? defaultDay;
    const visibleDays =
      inWorkbench || activeDayFilter === 'all'
        ? art.days
        : art.days.filter((d) => d.dayNumber === activeDayFilter);

    return (
      <div
        key={`${applyAllKey}_${inWorkbench ? 'wb' : 'inline'}`}
        data-testid="artifact-day-plan"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-3 space-y-2 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
            <p className="text-[13px] font-semibold tracking-normal text-[var(--tx)] truncate">
              {art.title}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 h-6 px-2 text-[10px] font-semibold rounded-full bg-[var(--green-bg)] text-[var(--green)] whitespace-nowrap shrink-0">
            <Check className="w-3 h-3" />
            Dans le plan
          </span>
        </div>

        {/* Per-day compact pill pagination in chat so multi-day itineraries never force long vertical scroll */}
        {!inWorkbench && art.days.length > 1 && (
          <div
            data-testid="day-plan-pills"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5"
          >
            {art.days.map((d) => {
              const active = activeDayFilter === d.dayNumber;
              return (
                <button
                  key={d.dayNumber}
                  type="button"
                  onClick={() =>
                    setSelectedDayByArt((prev) => ({...prev, [applyAllKey]: d.dayNumber}))
                  }
                  className={`h-6 px-2.5 rounded-full text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 border transition-colors g-tap ${
                    active
                      ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)]'
                      : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                  }`}
                >
                  J{d.dayNumber}
                  <span className="ml-1 opacity-70">{d.stops.length}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedDayByArt((prev) => ({...prev, [applyAllKey]: 'all'}))}
              className={`h-6 px-2.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors g-tap ${
                activeDayFilter === 'all'
                  ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)] font-semibold'
                  : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-3)] hover:text-[var(--tx)]'
              }`}
            >
              Tous
            </button>
          </div>
        )}

        <div className="space-y-2">
          {visibleDays.map((day) => {
            const routeDayKey = `${applyAllKey}_route_${day.dayNumber}`;
            return (
              <div
                key={day.dayNumber}
                className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <p className="text-[12px] font-semibold text-[var(--tx)] tabular-nums truncate">
                    Jour {day.dayNumber}{' '}
                    <span className="font-normal text-[var(--tx-3)]">· {day.theme}</span>
                  </p>
                  {day.stops.length >= 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(routeDayKey, {
                          id: routeDayKey,
                          type: 'trace_route',
                          label: `Tracer J${day.dayNumber}`,
                          payload: {
                            originLabel: day.stops[0].name,
                            destinationLabel: day.stops[day.stops.length - 1].name,
                            travelMode: day.stops[0].travelMode,
                            originLat: day.stops[0].lat,
                            originLng: day.stops[0].lng,
                            destinationLat: day.stops[day.stops.length - 1].lat,
                            destinationLng: day.stops[day.stops.length - 1].lng,
                          },
                        })
                      }
                      aria-label={`Tracer l'itinéraire du jour ${day.dayNumber}`}
                      className="h-6 px-2 rounded-full text-[10px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center gap-1 shrink-0 g-tap"
                    >
                      <Navigation className="w-2.5 h-2.5" />
                      Tracer
                    </button>
                  )}
                </div>

                <ul className="space-y-1">
                  {day.stops.map((stop, sIdx) => {
                    const stopKey = `${applyAllKey}_${day.dayNumber}_${sIdx}`;
                    return (
                      <li
                        key={stopKey}
                        className="flex items-start justify-between gap-2 text-[12px] pt-1 border-t border-[var(--border)] first:border-t-0 first:pt-0 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {stop.startTime && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[6px] bg-[var(--blue-bg)] text-[var(--blue)] text-[10px] font-semibold tabular-nums shrink-0">
                                <Clock className="w-2.5 h-2.5" />
                                {stop.startTime}
                              </span>
                            )}
                            <p className="font-medium text-[var(--tx)] truncate">{stop.name}</p>
                          </div>
                          <p className="text-[11px] text-[var(--tx-3)] line-clamp-1">
                            {getTravelModeLabelFr(stop.travelMode)}
                            {stop.tip ? ` · ${stop.tip}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {stop.lat !== undefined && stop.lng !== undefined && (
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(`${stopKey}_map`, {
                                  id: `${stopKey}_map`,
                                  type: 'focus_map',
                                  label: stop.name,
                                  payload: {
                                    label: stop.name,
                                    lat: stop.lat!,
                                    lng: stop.lng!,
                                    zoom: 13,
                                  },
                                })
                              }
                              aria-label={`Voir ${stop.name} sur la carte`}
                              className="w-6 h-6 rounded-full text-[var(--tx-3)] hover:text-[var(--blue)] hover:bg-[var(--surface)] inline-flex items-center justify-center shrink-0 g-tap"
                            >
                              <MapPin className="w-3 h-3" />
                            </button>
                          )}
                          <a
                            href={buildGoogleMapsPlaceUrl({
                              name: tripDestination
                                ? `${stop.name} ${tripDestination}`
                                : stop.name,
                              lat: stop.lat,
                              lng: stop.lng,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Ouvrir ${stop.name} dans Google Maps`}
                            className="w-6 h-6 rounded-full text-[var(--tx-3)] hover:text-[var(--blue)] hover:bg-[var(--surface)] inline-flex items-center justify-center shrink-0 g-tap"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderPlaces = (art: PlacesArtifact, artIdx: number, inWorkbench = false) => {
    const allKey = `${messageId}_places_${artIdx}`;
    const showAll = inWorkbench || Boolean(expandedLists[allKey]);
    const visiblePlaces = showAll ? art.items : art.items.slice(0, 3);
    const hiddenCount = art.items.length - visiblePlaces.length;
    return (
      <div
        key={`${allKey}_${inWorkbench ? 'wb' : 'inline'}`}
        data-testid="artifact-places"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-3 space-y-2 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Compass className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
            <p className="text-[13px] font-semibold tracking-normal text-[var(--tx)] truncate">
              {art.title}
            </p>
          </div>
          <span className="text-[10px] font-semibold text-[var(--green)] bg-[var(--green-bg)] px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 tabular-nums">
            {art.items.length} lieux
          </span>
        </div>

        <ul className="space-y-1.5">
          {visiblePlaces.map((place, pIdx) => {
            const pKey = `${allKey}_${pIdx}`;
            return (
              <li
                key={pKey}
                className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-2.5 space-y-1.5 min-w-0"
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-[var(--tx)] truncate">
                      {place.name}
                    </p>
                    <p className="text-[11px] text-[var(--tx-3)] truncate tabular-nums">
                      {[place.kind, place.rating, place.priceHint].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {place.lat !== undefined && place.lng !== undefined && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(`${pKey}_map`, {
                            id: `${pKey}_map`,
                            type: 'focus_map',
                            label: place.name,
                            payload: {
                              label: place.name,
                              lat: place.lat!,
                              lng: place.lng!,
                              zoom: 14,
                            },
                          })
                        }
                        aria-label={`Centrer la carte sur ${place.name}`}
                        className="h-6 px-2 rounded-full text-[10px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center gap-1 g-tap"
                      >
                        <MapPin className="w-3 h-3" />
                        Carte
                      </button>
                    )}
                    {place.category === 'hotel' && (
                      <a
                        href={buildHotelBookingUrl(
                          place.name,
                          tripDestination,
                          tripStartDate,
                          tripEndDate,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Réserver ${place.name}`}
                        className="h-6 px-2 rounded-full text-[10px] font-semibold bg-[var(--purple-bg)] text-[var(--purple)] inline-flex items-center gap-1 g-tap whitespace-nowrap"
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        Réserver
                      </a>
                    )}
                    <a
                      href={
                        place.url ||
                        buildGoogleMapsPlaceUrl({
                          name: tripDestination
                            ? `${place.name} ${tripDestination}`
                            : place.name,
                          lat: place.lat,
                          lng: place.lng,
                        })
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Ouvrir ${place.name} sur Google Maps`}
                      className="w-6 h-6 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-3)] hover:text-[var(--blue)] inline-flex items-center justify-center"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
                {place.tip && (
                  <p className="text-[11px] text-[var(--tx-2)] line-clamp-2">{place.tip}</p>
                )}
              </li>
            );
          })}
        </ul>
        {!inWorkbench && art.items.length > 3 && (
          <button
            type="button"
            onClick={() => setExpandedLists((prev) => ({...prev, [allKey]: !prev[allKey]}))}
            className="w-full h-7 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center gap-1 g-tap"
          >
            {hiddenCount > 0 ? (
              <>
                <ChevronDown className="w-3 h-3" />
                Voir {hiddenCount} autre{hiddenCount > 1 ? 's' : ''}
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3" />
                Réduire
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const renderTransport = (art: TransportArtifact, artIdx: number, inWorkbench = false) => {
    const baseKey = `${messageId}_transport_${artIdx}`;
    const showAll = inWorkbench || Boolean(expandedLists[baseKey]);
    const visibleOptions = showAll ? art.options : art.options.slice(0, 2);
    const hiddenCount = art.options.length - visibleOptions.length;
    return (
      <div
        key={`${baseKey}_${inWorkbench ? 'wb' : 'inline'}`}
        data-testid="artifact-transport"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-3 space-y-2 min-w-0"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Plane className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
          <p className="text-[13px] font-semibold tracking-normal text-[var(--tx)] truncate">
            {art.title}
          </p>
        </div>

        <ul className="space-y-1.5">
          {visibleOptions.map((opt, idx) => {
            const routeKey = `${baseKey}_route_${idx}`;
            const bookingUrl =
              opt.mode === 'FLIGHT' && opt.originLabel && opt.destinationLabel
                ? buildGoogleMapsLegDirectionsUrl(
                    {name: opt.originLabel},
                    {name: opt.destinationLabel},
                    'FLIGHT',
                    {departDate: tripStartDate, returnDate: tripEndDate},
                  )
                : buildTransportBookingUrl(opt);
            return (
              <li
                key={`${baseKey}_${idx}`}
                className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-2.5 space-y-1.5 min-w-0"
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] flex items-center justify-center shrink-0 mt-0.5">
                      <ModeIcon mode={opt.mode} className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-[var(--tx)] line-clamp-2 leading-snug">
                        {opt.label}
                      </p>
                      <p className="text-[11px] text-[var(--tx-3)] truncate tabular-nums">
                        {[opt.provider, opt.duration].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>
                  <span className="text-[12px] font-semibold text-[var(--tx)] tabular-nums whitespace-nowrap shrink-0">
                    {opt.priceLabel}
                  </span>
                </div>

                {opt.tip && <p className="text-[11px] text-[var(--tx-2)] line-clamp-2">{opt.tip}</p>}

                <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                  {opt.originLabel && opt.destinationLabel && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(routeKey, {
                          id: routeKey,
                          type: 'trace_route',
                          label: opt.label,
                          payload: {
                            originLabel: opt.originLabel!,
                            destinationLabel: opt.destinationLabel!,
                            travelMode: opt.mode,
                          },
                        })
                      }
                      className="h-6 px-2.5 rounded-full text-[10px] font-semibold bg-[var(--blue-bg)] text-[var(--blue)] inline-flex items-center gap-1 g-tap"
                    >
                      <Navigation className="w-3 h-3" />
                      Tracer
                    </button>
                  )}
                  <a
                    href={bookingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Vérifier les prix pour ${opt.label}`}
                    className="h-6 px-2.5 rounded-full text-[10px] font-semibold bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center gap-1 g-tap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {opt.mode === 'FLIGHT' ? 'Google Vols' : 'Prix / Réserver'}
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
        {!inWorkbench && art.options.length > 2 && (
          <button
            type="button"
            onClick={() => setExpandedLists((prev) => ({...prev, [baseKey]: !prev[baseKey]}))}
            className="w-full h-7 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center gap-1 g-tap"
          >
            {hiddenCount > 0 ? (
              <>
                <ChevronDown className="w-3 h-3" />
                Voir {hiddenCount} autre{hiddenCount > 1 ? 's' : ''} option{hiddenCount > 1 ? 's' : ''}
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3" />
                Réduire
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const renderBudget = (art: BudgetEstimateArtifact, artIdx: number, inWorkbench = false) => {
    const key = `${messageId}_budget_${artIdx}`;
    const total = art.items.reduce((sum, i) => sum + i.amount, 0);
    const showAll = inWorkbench || Boolean(expandedLists[key]);
    const visibleItems = showAll ? art.items : art.items.slice(0, 4);
    const hiddenCount = art.items.length - visibleItems.length;

    return (
      <div
        key={`${key}_${inWorkbench ? 'wb' : 'inline'}`}
        data-testid="artifact-budget"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-3 space-y-2 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Wallet className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
            <p className="text-[13px] font-semibold tracking-normal text-[var(--tx)] truncate">
              {art.title} ·{' '}
              <span className="tabular-nums">
                {total.toFixed(0)} {art.currency}
              </span>
            </p>
          </div>
          <span className="inline-flex items-center gap-1 h-6 px-2 text-[10px] font-semibold rounded-full bg-[var(--green-bg)] text-[var(--green)] whitespace-nowrap shrink-0">
            <Check className="w-3 h-3" />
            Synchronisé
          </span>
        </div>

        <ul className="divide-y divide-[var(--border)] bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] overflow-hidden">
          {visibleItems.map((item, idx) => (
            <li
              key={idx}
              className="px-2.5 py-2 flex items-center justify-between gap-2 text-[12px] min-w-0"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{backgroundColor: EXPENSE_CATEGORY_META[item.category].colorVar}}
                />
                <div className="min-w-0">
                  <p className="font-medium text-[var(--tx)] truncate">{item.label}</p>
                  <p className="text-[10px] text-[var(--tx-3)] truncate">
                    {getExpenseCategoryLabel(item.category)}
                    {item.note ? ` · ${item.note}` : ''}
                  </p>
                </div>
              </div>
              <span className="font-semibold text-[var(--tx)] tabular-nums whitespace-nowrap shrink-0">
                {item.amount.toFixed(0)} {art.currency}
              </span>
            </li>
          ))}
        </ul>
        {!inWorkbench && art.items.length > 4 && (
          <button
            type="button"
            onClick={() => setExpandedLists((prev) => ({...prev, [key]: !prev[key]}))}
            className="w-full h-7 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center gap-1 g-tap"
          >
            {hiddenCount > 0 ? (
              <>
                <ChevronDown className="w-3 h-3" />
                Voir {hiddenCount} autre{hiddenCount > 1 ? 's' : ''} poste{hiddenCount > 1 ? 's' : ''}
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3" />
                Réduire
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const renderChecklist = (art: ChecklistArtifact, artIdx: number, inWorkbench = false) => {
    const key = `${messageId}_check_${artIdx}`;
    const showAll = inWorkbench || Boolean(expandedLists[key]);
    const visibleItems = showAll ? art.items : art.items.slice(0, 4);
    const hiddenCount = art.items.length - visibleItems.length;

    return (
      <div
        key={`${key}_${inWorkbench ? 'wb' : 'inline'}`}
        data-testid="artifact-checklist"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-3 space-y-2 min-w-0"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ListChecks className="w-3.5 h-3.5 text-[var(--purple)] shrink-0" />
            <p className="text-[13px] font-semibold tracking-normal text-[var(--tx)] truncate">
              {art.title}
            </p>
          </div>
          <span className="inline-flex items-center gap-1 h-6 px-2 text-[10px] font-semibold rounded-full bg-[var(--green-bg)] text-[var(--green)] whitespace-nowrap shrink-0">
            <Check className="w-3 h-3" />
            Dans Prépa
          </span>
        </div>

        <ul className="space-y-1">
          {visibleItems.map((item, idx) => (
            <li
              key={`${key}_${idx}`}
              className="flex items-center gap-2 px-2 py-1 rounded-[10px] bg-[var(--surface-2)] text-[12px] text-[var(--tx-2)]"
            >
              <Check className="w-3 h-3 text-[var(--purple)] shrink-0" />
              <span className="min-w-0 break-words">{item}</span>
            </li>
          ))}
        </ul>
        {!inWorkbench && art.items.length > 4 && (
          <button
            type="button"
            onClick={() => setExpandedLists((prev) => ({...prev, [key]: !prev[key]}))}
            className="w-full h-7 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center gap-1 g-tap"
          >
            {hiddenCount > 0 ? (
              <>
                <ChevronDown className="w-3 h-3" />
                Voir {hiddenCount} autre{hiddenCount > 1 ? 's' : ''}
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3" />
                Réduire
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const renderLodgingCompare = (
    art: LodgingCompareArtifact,
    artIdx: number,
    inWorkbench = false,
  ) => {
    const key = `${messageId}_lodging_${artIdx}`;
    const showAll = inWorkbench || Boolean(expandedLists[key]);
    const activePlatform = platformFilterByArt[key] ?? 'all';
    const destName = art.destination || tripDestination || 'Destination';
    const featured = art.listings.filter((l) => l.featured);
    const curatedTop = featured.length > 0 ? featured.slice(0, 3) : art.listings.slice(0, 3);
    const filteredAll =
      activePlatform === 'all'
        ? art.listings
        : art.listings.filter(
            (l) => l.platform.toLowerCase() === activePlatform.toLowerCase(),
          );
    const visibleListings = showAll ? filteredAll : curatedTop;
    const platforms = Array.from(new Set(art.listings.map((l) => l.platform)));
    const platformLinks = buildLodgingPlatformUrls(destName, tripStartDate, tripEndDate);

    return (
      <div
        key={`${key}_${inWorkbench ? 'wb' : 'inline'}`}
        data-testid="artifact-lodging-compare"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-3 space-y-2.5 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <BedDouble className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
            <p className="text-[13px] font-semibold text-[var(--tx)] truncate">{art.title}</p>
          </div>
          <span className="text-[10px] font-semibold text-[var(--blue)] bg-[var(--blue-bg)] px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 tabular-nums">
            {showAll
              ? `${visibleListings.length} / ${art.listings.length} dispos`
              : `Top ${curatedTop.length} / ${art.listings.length}`}
          </span>
        </div>

        {/* Platform filter bar revealed when browsing all availabilities */}
        {showAll && platforms.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setPlatformFilterByArt((prev) => ({...prev, [key]: 'all'}))}
              className={`h-6 px-2.5 rounded-full text-[10.5px] font-semibold border whitespace-nowrap shrink-0 g-tap ${
                activePlatform === 'all'
                  ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)]'
                  : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-2)]'
              }`}
            >
              Tous ({art.listings.length})
            </button>
            {platforms.map((plat) => (
              <button
                key={plat}
                type="button"
                onClick={() => setPlatformFilterByArt((prev) => ({...prev, [key]: plat}))}
                className={`h-6 px-2.5 rounded-full text-[10.5px] font-medium border whitespace-nowrap shrink-0 g-tap ${
                  activePlatform === plat
                    ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                }`}
              >
                {plat}
              </button>
            ))}
          </div>
        )}

        <ul className="space-y-1.5">
          {visibleListings.map((item, idx) => {
            const lKey = `${key}_${idx}`;
            const resolvedLink = resolveRealLodgingUrl(
              item,
              destName,
              tripStartDate,
              tripEndDate,
            );

            return (
              <li
                key={lKey}
                className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-2.5 space-y-1.5 min-w-0"
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[12.5px] font-semibold text-[var(--tx)] truncate">
                        {item.name}
                      </p>
                      <span className="px-1.5 py-0.5 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] text-[10px] font-semibold text-[var(--tx-2)] shrink-0">
                        {item.platform}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--tx-3)] truncate tabular-nums mt-0.5">
                      {[item.lodgingType, item.neighborhood, item.rating]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[12.5px] font-bold text-[var(--tx)] tabular-nums">
                      {formatCad(item.pricePerNightCad)}
                    </p>
                    <p className="text-[10px] text-[var(--tx-3)]">/ nuit</p>
                  </div>
                </div>

                {item.highlight && (
                  <p className="text-[11px] text-[var(--tx-2)] leading-snug">{item.highlight}</p>
                )}

                <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                  {item.cancellation ? (
                    <span className="text-[10.5px] text-[var(--green)] font-medium">
                      {item.cancellation}
                    </span>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-1 shrink-0">
                    {item.lat !== undefined && item.lng !== undefined && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(`${lKey}_map`, {
                            id: `${lKey}_map`,
                            type: 'focus_map',
                            label: item.name,
                            payload: {
                              label: item.name,
                              lat: item.lat!,
                              lng: item.lng!,
                              zoom: 14,
                            },
                          })
                        }
                        className="h-6 px-2 rounded-full text-[10px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center gap-1 g-tap"
                      >
                        <MapPin className="w-3 h-3" />
                        Carte
                      </button>
                    )}
                    <a
                      href={buildGoogleMapsPlaceUrl({
                        name: `${item.name} ${destName}`,
                        lat: item.lat,
                        lng: item.lng,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-6 px-2 rounded-full text-[10px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center gap-1 g-tap"
                    >
                      Maps
                    </a>
                    <a
                      href={resolvedLink.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`lodging-real-link-${idx}`}
                      className="h-6 px-2.5 rounded-full text-[10px] font-semibold bg-[var(--blue-bg)] text-[var(--blue)] inline-flex items-center gap-1 g-tap whitespace-nowrap"
                    >
                      <ExternalLink className="w-2.5 h-2.5" />
                      {resolvedLink.platformLabel}
                    </a>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {/* Progressive disclosure toggle: show curated top 3, click to reveal ALL availabilities + all 5 platforms */}
        {!inWorkbench && (
          <button
            type="button"
            data-testid="lodging-show-all-btn"
            onClick={() => setExpandedLists((prev) => ({...prev, [key]: !prev[key]}))}
            className="w-full h-8 rounded-full text-[11.5px] font-semibold bg-[var(--surface-2)] border border-[var(--border-hi)] text-[var(--tx)] hover:border-[var(--blue)] inline-flex items-center justify-center gap-1.5 g-tap"
          >
            {showAll ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Afficher uniquement le Top {curatedTop.length}
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Voir toutes les disponibilités ({art.listings.length} options · Airbnb, Booking,
                Vrbo, Expedia)
              </>
            )}
          </button>
        )}

        {/* Direct live availability links across Airbnb, Booking, Vrbo, Expedia, Google Hôtels */}
        {showAll && (
          <div className="pt-1.5 border-t border-[var(--border)] space-y-1.5">
            <p className="text-[10.5px] font-medium text-[var(--tx-3)]">
              Comparer en direct ($ CAD) sur :
            </p>
            <div className="flex items-center gap-1.5 flex-wrap">
              {platformLinks.map((pl) => (
                <a
                  key={pl.id}
                  href={pl.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--blue)] text-[11px] font-medium text-[var(--tx-2)] hover:text-[var(--blue)] g-tap"
                >
                  <span>{pl.label}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderEvents = (art: EventsArtifact, artIdx: number, inWorkbench = false) => {
    const key = `${messageId}_events_${artIdx}`;
    const showAll = inWorkbench || Boolean(expandedLists[key]);
    const visibleItems = showAll ? art.items : art.items.slice(0, 3);
    const hiddenCount = art.items.length - visibleItems.length;

    return (
      <div
        key={`${key}_${inWorkbench ? 'wb' : 'inline'}`}
        data-testid="artifact-events"
        className="bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-3 space-y-2.5 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Music className="w-3.5 h-3.5 text-[var(--purple)] shrink-0" />
            <p className="text-[13px] font-semibold text-[var(--tx)] truncate">{art.title}</p>
          </div>
          <span className="text-[10px] font-semibold text-[var(--purple)] bg-[var(--purple-bg)] px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 tabular-nums">
            {art.items.length} événement{art.items.length > 1 ? 's' : ''}
          </span>
        </div>

        <ul className="space-y-2">
          {visibleItems.map((ev, idx) => {
            const evKey = `${key}_${idx}`;
            const ticketHref =
              ev.ticketUrl ||
              `https://www.google.com/search?q=${encodeURIComponent(
                `${ev.title} ${ev.who} ${ev.venue} billets ${ev.ticketSeller}`,
              )}`;
            const mapsHref = buildGoogleMapsPlaceUrl({
              name: ev.address ? `${ev.venue} ${ev.address}` : `${ev.venue} ${tripDestination || ''}`,
              lat: ev.lat,
              lng: ev.lng,
            });
            return (
              <li
                key={evKey}
                className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-2.5 space-y-1.5 min-w-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--purple)]">
                      {ev.category}
                    </span>
                    <p className="text-[13px] font-bold text-[var(--tx)] leading-snug">
                      {ev.title}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-[var(--tx)] tabular-nums whitespace-nowrap shrink-0">
                    {ev.priceCad}
                  </span>
                </div>

                <dl className="grid grid-cols-1 gap-1 text-[11.5px] text-[var(--tx-2)]">
                  <div>
                    <dt className="inline font-semibold text-[var(--tx)]">Qui : </dt>
                    <dd className="inline">{ev.who}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[var(--tx)]">Quand : </dt>
                    <dd className="inline">{ev.when}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[var(--tx)]">Lieu : </dt>
                    <dd className="inline">
                      {ev.venue}
                      {ev.address ? ` — ${ev.address}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[var(--tx)]">Billetterie : </dt>
                    <dd className="inline">{ev.ticketSeller}</dd>
                  </div>
                </dl>

                {ev.bookingTip && (
                  <p className="text-[11px] text-[var(--tx-3)] leading-snug">{ev.bookingTip}</p>
                )}

                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <a
                    href={ticketHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-7 px-2.5 rounded-full bg-[var(--purple-bg)] text-[var(--purple)] text-[11px] font-semibold inline-flex items-center gap-1 g-tap"
                  >
                    <Ticket className="w-3 h-3" />
                    Acheter billets ({ev.ticketSeller.split(' ')[0]})
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                  <a
                    href={mapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-7 px-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--blue)] text-[11px] font-medium inline-flex items-center gap-1 g-tap"
                  >
                    <MapPin className="w-3 h-3" />
                    Google Maps
                  </a>
                </div>
              </li>
            );
          })}
        </ul>

        {!inWorkbench && art.items.length > 3 && (
          <button
            type="button"
            onClick={() => setExpandedLists((prev) => ({...prev, [key]: !prev[key]}))}
            className="w-full h-7 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center gap-1 g-tap"
          >
            {hiddenCount > 0 ? (
              <>
                <ChevronDown className="w-3 h-3" />
                Voir {hiddenCount} autre{hiddenCount > 1 ? 's' : ''} événement
                {hiddenCount > 1 ? 's' : ''}
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3" />
                Réduire
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const renderActionIcon = (act: AgentAppAction) => {
    if (act.type === 'trace_route') return <Navigation className="w-3 h-3 text-[var(--blue)]" />;
    if (act.type === 'focus_map') return <MapPin className="w-3 h-3 text-[var(--green)]" />;
    return <HardDrive className="w-3 h-3 text-[var(--blue)]" />;
  };

  const briefStats = computeArtifactBriefStats(artifacts, tripCurrency);
  const showFinalPackage = Boolean(finalBrief) || artifacts.length >= 2 || stage === 'ready';

  const renderArtifactCard = (art: TravelArtifact, idx: number, inWorkbench = false) => {
    if (art.type === 'day_plan') return renderDayPlan(art, idx, inWorkbench);
    if (art.type === 'places') return renderPlaces(art, idx, inWorkbench);
    if (art.type === 'lodging_compare') return renderLodgingCompare(art, idx, inWorkbench);
    if (art.type === 'events') return renderEvents(art, idx, inWorkbench);
    if (art.type === 'transport') return renderTransport(art, idx, inWorkbench);
    if (art.type === 'budget_estimate') return renderBudget(art, idx, inWorkbench);
    if (art.type === 'checklist') return renderChecklist(art, idx, inWorkbench);
    return null;
  };

  const renderTabIcon = (type: TravelArtifact['type']) => {
    if (type === 'day_plan') return <Calendar className="w-3 h-3 text-[var(--blue)] shrink-0" />;
    if (type === 'places') return <Compass className="w-3 h-3 text-[var(--green)] shrink-0" />;
    if (type === 'lodging_compare')
      return <BedDouble className="w-3 h-3 text-[var(--blue)] shrink-0" />;
    if (type === 'events') return <Music className="w-3 h-3 text-[var(--purple)] shrink-0" />;
    if (type === 'transport') return <Plane className="w-3 h-3 text-[var(--blue)] shrink-0" />;
    if (type === 'budget_estimate')
      return <Wallet className="w-3 h-3 text-[var(--amber)] shrink-0" />;
    return <ListChecks className="w-3 h-3 text-[var(--purple)] shrink-0" />;
  };

  const tabSummaries = artifacts.map((art, idx) => summarizeArtifactTab(art, idx));
  const safeActiveIdx = Math.min(activeArtifactIdx, Math.max(0, artifacts.length - 1));
  const activeArtifact = artifacts[safeActiveIdx];

  const renderHandoffsRow = (closeWorkbenchFirst = false) => (
    <div
      data-testid={closeWorkbenchFirst ? 'workbench-handoffs' : 'final-package-handoffs'}
      className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1.5 border-t border-[var(--border)]"
    >
      {onOpenPlan && (
        <button
          type="button"
          onClick={() => {
            if (closeWorkbenchFirst) setWorkbenchOpen(false);
            onOpenPlan();
          }}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap"
        >
          <Calendar className="w-3 h-3 text-[var(--blue)]" />
          Voir programme
        </button>
      )}
      {onFitTripOnMap && (
        <button
          type="button"
          onClick={() => {
            if (closeWorkbenchFirst) setWorkbenchOpen(false);
            onFitTripOnMap();
          }}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap"
        >
          <MapPin className="w-3 h-3 text-[var(--green)]" />
          Voir carte
        </button>
      )}
      {onOpenBudget && briefStats.budgetTotal > 0 && (
        <button
          type="button"
          onClick={() => {
            if (closeWorkbenchFirst) setWorkbenchOpen(false);
            onOpenBudget();
          }}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap"
        >
          <Wallet className="w-3 h-3 text-[var(--amber)]" />
          Budget
        </button>
      )}
      {onSyncCalendar && (
        <button
          type="button"
          onClick={() => {
            if (closeWorkbenchFirst) setWorkbenchOpen(false);
            onSyncCalendar();
          }}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap"
        >
          <Calendar className="w-3 h-3 text-[var(--purple)]" />
          Google Calendar
        </button>
      )}
    </div>
  );

  const briefKpiLine =
    [
      briefStats.stopsCount > 0
        ? `${briefStats.stopsCount} ét. / ${Math.max(1, briefStats.daysCount)} j`
        : briefStats.placesCount > 0
          ? `${briefStats.placesCount} lieux`
          : '',
      briefStats.budgetTotal > 0 ? `~${briefStats.budgetTotal} ${briefStats.budgetCurrency}` : '',
      briefStats.checklistCount > 0 ? `${briefStats.checklistCount} tâches` : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'Plan géré automatiquement par l’IA';

  const workbenchModal =
    workbenchOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-testid="artifact-workbench-modal"
            role="dialog"
            aria-modal="true"
            aria-label={finalBrief?.headline || 'Dossier voyage généré par Viamap'}
            className="fixed inset-0 z-[1200] bg-black/65 backdrop-blur-sm flex items-end min-[760px]:items-center justify-center min-[760px]:p-6"
            onClick={(e) => {
              if (e.target === e.currentTarget) setWorkbenchOpen(false);
            }}
          >
            <div className="w-full min-[760px]:max-w-[960px] max-h-[88dvh] min-[760px]:max-h-[84dvh] bg-[var(--bg)] border border-[var(--border-hi)] rounded-t-[28px] min-[760px]:rounded-[24px] shadow-[var(--shadow)] flex flex-col overflow-hidden min-w-0">
              {/* Mobile Bottom Sheet drag handle */}
              <div className="min-[760px]:hidden flex justify-center pt-2.5 pb-1 shrink-0">
                <span className="w-9 h-1 rounded-full bg-[var(--border-hi)]" />
              </div>

              {/* Sticky Workbench Header */}
              <div className="px-4 py-3 min-[760px]:px-5 min-[760px]:py-3.5 bg-[var(--surface)] border-b border-[var(--border)] space-y-2.5 shrink-0 min-w-0">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    {autoAppliedSummary ? (
                      <VerifiedCheckIcon tone="green" className="w-4 h-4 shrink-0" />
                    ) : (
                      <SpectralSparkleIcon className="w-4 h-4 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <h3 className="font-head text-[15px] font-bold text-[var(--tx)] truncate">
                        {finalBrief?.headline || 'Dossier & plan de voyage IA'}
                      </h3>
                      <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate">
                        {briefKpiLine}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {autoAppliedSummary && (
                      <span className="hidden sm:inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold rounded-full bg-[var(--green-bg)] text-[var(--green)] whitespace-nowrap">
                        <VerifiedCheckIcon tone="green" className="w-3.5 h-3.5" />
                        Appliqué automatiquement
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setWorkbenchOpen(false)}
                      aria-label="Fermer la vue large"
                      data-testid="workbench-close-btn"
                      className="w-8 h-8 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center g-tap g-focus"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {renderHandoffsRow(true)}

                {tabSummaries.length > 1 && (
                  <div
                    data-testid="workbench-tabs"
                    className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setWorkbenchTab('all')}
                      className={`hidden min-[760px]:inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border whitespace-nowrap shrink-0 tabular-nums g-tap ${
                        workbenchTab === 'all'
                          ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)]'
                          : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                      }`}
                    >
                      <Layers className="w-3 h-3" />
                      <span>Vue globale ({tabSummaries.length})</span>
                    </button>
                    {tabSummaries.map((tab) => {
                      const activeDesktop = workbenchTab === tab.index;
                      const activeMobile = tab.index === safeActiveIdx;
                      return (
                        <button
                          key={`wb_tab_${tab.index}`}
                          type="button"
                          onClick={() => {
                            setWorkbenchTab(tab.index);
                            setActiveArtifactIdx(tab.index);
                          }}
                          className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border whitespace-nowrap shrink-0 tabular-nums g-tap ${
                            activeDesktop
                              ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)]'
                              : activeMobile
                                ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)] min-[760px]:bg-[var(--surface-2)] min-[760px]:border-[var(--border)] min-[760px]:text-[var(--tx-2)] min-[760px]:hover:text-[var(--tx)]'
                                : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                          }`}
                        >
                          {renderTabIcon(tab.type)}
                          <span>{tab.label}</span>
                          <span className="text-[10px] opacity-80">{tab.badge}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Workbench Body */}
              <div className="flex-1 overflow-y-auto p-4 min-[760px]:p-5 space-y-3 min-w-0">
                {finalBrief?.highlights && finalBrief.highlights.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap bg-[var(--surface)] border border-[var(--border)] rounded-[14px] px-3 py-2">
                    {finalBrief.highlights.map((hl, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--tx-2)] bg-[var(--surface-2)] px-2.5 py-1 rounded-full tabular-nums"
                      >
                        <Check className="w-3 h-3 text-[var(--green)] shrink-0" />
                        <span>{hl}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="hidden min-[760px]:block min-w-0">
                  {workbenchTab !== 'all' && artifacts[workbenchTab] ? (
                    renderArtifactCard(artifacts[workbenchTab], workbenchTab, true)
                  ) : (
                    <div className="grid grid-cols-2 gap-3.5 items-start safe-grid">
                      <div className="space-y-3.5 min-w-0">
                        {artifacts.map((art, idx) =>
                          art.type === 'day_plan' || idx === 0
                            ? renderArtifactCard(art, idx, art.type !== 'day_plan')
                            : null,
                        )}
                      </div>
                      <div className="space-y-3.5 min-w-0">
                        {artifacts.map((art, idx) =>
                          art.type !== 'day_plan' && idx !== 0
                            ? renderArtifactCard(art, idx, false)
                            : null,
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="min-[760px]:hidden min-w-0">
                  {activeArtifact && renderArtifactCard(activeArtifact, safeActiveIdx, true)}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="space-y-2 min-w-0" data-testid="agent-artifacts">
      {/* Autonomous AI confirmation badge when actions were auto-applied */}
      {autoAppliedSummary && (
        <div
          data-testid="auto-applied-badge"
          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[12px] bg-[var(--green-bg)] border border-[var(--green)]/30 text-[11px] font-semibold text-[var(--green)] leading-snug"
        >
          <div className="flex items-start gap-1.5 min-w-0">
            <VerifiedCheckIcon tone="green" className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">
              Géré et appliqué par l’IA · {autoAppliedSummary}
            </span>
          </div>
          {canUndo && onUndoLastAiChange && (
            <button
              type="button"
              data-testid="badge-ai-undo-btn"
              onClick={onUndoLastAiChange}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface)]/90 hover:bg-[var(--surface)] border border-[var(--green)]/40 text-[10.5px] font-semibold text-[var(--tx)] transition-colors g-tap"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Annuler
            </button>
          )}
        </div>
      )}

      {/* Compact Top Dossier Card */}
      {showFinalPackage && (
        <div
          data-testid="agent-final-package"
          className="bg-[var(--surface)] border border-[var(--border-hi)] rounded-[16px] p-3 space-y-2 min-w-0"
        >
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              {autoAppliedSummary ? (
                <VerifiedCheckIcon tone="green" className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <SpectralSparkleIcon className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-head text-[13px] font-bold text-[var(--tx)] leading-snug line-clamp-1">
                  {finalBrief?.headline || 'Voyage mis à jour par l’IA'}
                </p>
                <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate mt-0.5">
                  {briefKpiLine}
                </p>
              </div>
            </div>
            {artifacts.length > 0 && (
              <button
                type="button"
                data-testid="artifact-expand-btn"
                onClick={() => {
                  setWorkbenchTab('all');
                  setWorkbenchOpen(true);
                }}
                title="Ouvrir tous les outils en vue large"
                aria-label="Ouvrir en vue large"
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap g-focus"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Vue large</span>
              </button>
            )}
          </div>

          {finalBrief?.nextTip && (
            <p className="text-[11px] text-[var(--tx-2)] leading-snug line-clamp-2">
              <span className="font-semibold text-[var(--tx)]">Prochaine étape :</span>{' '}
              {finalBrief.nextTip}
            </p>
          )}

          {renderHandoffsRow(false)}
        </div>
      )}

      {/* Zero-Scroll Segmented Artifact Deck */}
      {artifacts.length > 0 && (
        <div className="space-y-1.5 min-w-0" data-testid="artifact-deck">
          {(tabSummaries.length > 1 || !showFinalPackage) && (
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <div
                role="tablist"
                aria-label="Outils générés par l'assistant"
                data-testid="artifact-deck-tabs"
                className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1"
              >
                {tabSummaries.map((tab) => {
                  const active = tab.index === safeActiveIdx;
                  return (
                    <button
                      key={`deck_tab_${tab.index}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`artifact-deck-tab-${tab.type}`}
                      onClick={() => setActiveArtifactIdx(tab.index)}
                      className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0 tabular-nums transition-colors g-tap g-focus ${
                        active
                          ? 'bg-[var(--surface)] border-[var(--blue)]/50 text-[var(--tx)]'
                          : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] hover:border-[var(--border-hi)]'
                      }`}
                    >
                      {renderTabIcon(tab.type)}
                      <span>{tab.label}</span>
                      <span className="text-[10px] text-[var(--tx-3)]">{tab.badge}</span>
                    </button>
                  );
                })}
              </div>

              {!showFinalPackage && (
                <button
                  type="button"
                  data-testid="artifact-expand-btn"
                  onClick={() => setWorkbenchOpen(true)}
                  title="Ouvrir en vue large"
                  aria-label="Ouvrir en vue large"
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Vue large</span>
                </button>
              )}
            </div>
          )}

          {activeArtifact && renderArtifactCard(activeArtifact, safeActiveIdx, false)}
        </div>
      )}

      {/* Non-mutating map / route / offline actions only */}
      {viewActions.length > 0 && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5"
          data-testid="agent-actions-bar"
        >
          {viewActions.map((act) => {
            const actKey = `${messageId}_${act.id}`;
            const done = !!doneKeys[actKey];
            return (
              <button
                key={actKey}
                type="button"
                disabled={busyKey === actKey}
                onClick={() => void runAction(actKey, act)}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-semibold rounded-full border g-tap g-focus whitespace-nowrap shrink-0 ${
                  done
                    ? 'bg-[var(--green-bg)] border-[var(--green)]/30 text-[var(--green)]'
                    : 'bg-[var(--surface)] border-[var(--border-hi)] text-[var(--tx)] hover:border-[var(--blue)]'
                }`}
              >
                {done ? <Check className="w-3 h-3" /> : renderActionIcon(act)}
                <span>{done ? `${act.label} ✓` : act.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive 1-Tap Conversational Follow-Up Chips */}
      {followUps.length > 0 && onSendFollowUp && (
        <div
          data-testid="agent-followups"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-[var(--border)]"
        >
          {followUps.map((chip, idx) => (
            <button
              key={`${messageId}_fu_${idx}`}
              type="button"
              onClick={() => onSendFollowUp(chip.prompt)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] g-tap g-focus whitespace-nowrap shrink-0"
            >
              <span>{chip.label}</span>
              <ArrowRight className="w-2.5 h-2.5 text-[var(--tx-3)]" />
            </button>
          ))}
        </div>
      )}

      {workbenchModal}
    </div>
  );
};
