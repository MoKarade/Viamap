import React, {useMemo} from 'react';
import {
  ArrowLeftRight,
  Bed,
  Bike,
  Car,
  CloudSun,
  Crosshair,
  ExternalLink,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  Plane,
  Play,
  Plus,
  Route,
  Sparkles,
  TrainFront,
} from 'lucide-react';
import type {
  ComputedRouteSummary,
  LatLngPoint,
  RouteEndpoint,
  TravelMode,
  Trip,
  Waypoint,
} from '../types/travel';
import type {DepartureOrigin} from '../utils/travelAgents';
import type {TripWeatherPayload} from '../utils/weather';
import {buildOutboundAndReturnLegs, buildTripDayRouteSpecs} from '../utils/routeSolver';
import {formatTripDisplayTitle} from '../utils/tripPlanner';
import {buildGoogleMapsDayUrl, buildGoogleMapsLegDirectionsUrl} from '../utils/tripSchedule';
import {
  formatCadCompact,
  formatDurationShort,
  getRouteOptionColor,
} from '../utils/routeOptions';
import {getTripDayColor, getTripPrimaryColor} from '../utils/tripColors';
import {ECOSYSTEM_NOTES} from '../utils/ecosystemNotes';
import type {FlightFinderContext} from './FlightTransportFinderModal';
import {PlaceAutocompleteInput} from './PlaceAutocompleteInput';

interface RoutePanelProps {
  theme?: 'dark' | 'light';
  travelMode: TravelMode;
  onChangeMode: (mode: TravelMode) => void;
  originText: string;
  destinationText: string;
  onChangeOriginText: (text: string) => void;
  onChangeDestinationText: (text: string) => void;
  onSelectOrigin: (ep: RouteEndpoint) => void;
  onSelectDestination: (ep: RouteEndpoint) => void;
  onSwap: () => void;
  onCalculate: () => void;
  onUseCurrentLocation: () => void;
  isLoading: boolean;
  routeSummary: ComputedRouteSummary | null;
  routeError: string | null;
  onSelectRouteOption?: (optionId: string) => void;
  onSaveDestinationToTrip?: () => void;
  onAnimateRoute?: () => void;
  routeOriginEndpoint?: RouteEndpoint | null;
  routeDestinationEndpoint?: RouteEndpoint | null;
  // Synchronized active trip & multi-trip context
  trips?: Trip[];
  activeTrip?: Trip | null;
  waypoints?: Waypoint[];
  departureOrigin?: DepartureOrigin | null;
  weather?: TripWeatherPayload | null;
  activeDayFilter?: number | 'all';
  onSelectTrip?: (tripId: string) => void;
  onOpenTripPage?: (tripId?: string) => void;
  onOpenStudioAi?: () => void;
  onFitTripOnMap?: () => void;
  onFocusDayFilter?: (day: number | 'all') => void;
  onFocusLocation?: (pt: LatLngPoint, zoom?: number) => void;
  onRouteDay?: (dayWaypoints: Waypoint[]) => void;
  onRouteOutbound?: () => void;
  onRouteReturn?: () => void;
  onAnimateDay?: (dayNumber: number) => void;
  onAnimateOutbound?: () => void;
  onAnimateReturn?: () => void;
  onOpenFlightFinder?: (ctx: FlightFinderContext) => void;
  onLocateDepartureGps?: () => void;
}

const MODES: Array<{
  id: TravelMode;
  label: string;
  icon: React.ComponentType<{className?: string}>;
  colSpanClass: string;
}> = [
  {id: 'DRIVING', label: 'Voiture', icon: Car, colSpanClass: 'col-span-2'},
  {id: 'TRANSIT', label: 'Transports', icon: TrainFront, colSpanClass: 'col-span-2'},
  {id: 'BICYCLING', label: 'Vélo', icon: Bike, colSpanClass: 'col-span-2'},
  {id: 'WALKING', label: 'À pied · Rando', icon: Footprints, colSpanClass: 'col-span-3'},
  {id: 'FLIGHT', label: 'Avion', icon: Plane, colSpanClass: 'col-span-3'},
];

function formatDuration(ms: number): string {
  const totalMin = Math.max(1, Math.round(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return km >= 100 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
}

function formatKmCompact(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return km >= 100 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
}

export const RoutePanel: React.FC<RoutePanelProps> = ({
  theme = 'dark',
  travelMode,
  onChangeMode,
  originText,
  destinationText,
  onChangeOriginText,
  onChangeDestinationText,
  onSelectOrigin,
  onSelectDestination,
  onSwap,
  onCalculate,
  onUseCurrentLocation,
  isLoading,
  routeSummary,
  routeError,
  onSelectRouteOption,
  onSaveDestinationToTrip,
  onAnimateRoute,
  routeOriginEndpoint = null,
  routeDestinationEndpoint = null,
  trips = [],
  activeTrip = null,
  waypoints = [],
  departureOrigin = null,
  weather = null,
  activeDayFilter = 'all',
  onSelectTrip,
  onOpenTripPage,
  onOpenStudioAi,
  onFitTripOnMap,
  onFocusDayFilter,
  onFocusLocation,
  onRouteDay,
  onRouteOutbound,
  onRouteReturn,
  onAnimateDay,
  onAnimateOutbound,
  onAnimateReturn,
  onOpenFlightFinder,
  onLocateDepartureGps,
}) => {
  const daySpecs = useMemo(
    () => buildTripDayRouteSpecs(waypoints, {departureOrigin}),
    [waypoints, departureOrigin],
  );

  const terminalLegs = useMemo(
    () => buildOutboundAndReturnLegs(waypoints, departureOrigin),
    [waypoints, departureOrigin],
  );

  const activeTripColor = useMemo(
    () => getTripPrimaryColor(activeTrip?.id ?? null, trips, theme),
    [activeTrip?.id, trips, theme],
  );

  const totalTripRoadKm = useMemo(() => {
    const daysSum = daySpecs.reduce(
      (sum, d) => sum + d.legs.reduce((ls, l) => ls + l.distanceKm, 0),
      0,
    );
    const outKm = terminalLegs.outbound?.distanceKm ?? 0;
    const retKm = terminalLegs.returnLeg?.distanceKm ?? 0;
    return daysSum + outKm + retKm;
  }, [daySpecs, terminalLegs]);

  return (
    <div className="space-y-4 min-w-0" data-testid="route-panel">
      {/* 1. Custom A -> B Multimodal Calculator */}
      <div className="space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-head text-[14.5px] font-bold text-[var(--tx)]">
            Calculateur d’itinéraire
          </h2>
          <button
            type="button"
            onClick={onUseCurrentLocation}
            data-testid="route-use-gps-btn"
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--blue)] hover:underline whitespace-nowrap g-tap g-focus rounded"
          >
            <Crosshair className="w-3.5 h-3.5 shrink-0" />
            <span>Ma position</span>
          </button>
        </div>

        {/* Mode Grid — 5 unified modes (À pied & Rando combined) with compact time & $ CAD comparison */}
        <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Mode de déplacement">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active =
              travelMode === m.id || (m.id === 'WALKING' && travelMode === 'HIKING');
            const est =
              routeSummary?.modeEstimates?.[m.id] ??
              (m.id === 'WALKING' ? routeSummary?.modeEstimates?.HIKING : undefined);
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`route-mode-${m.id.toLowerCase()}`}
                onClick={() => onChangeMode(m.id)}
                className={`${m.colSpanClass} flex flex-col items-center justify-center gap-0.5 ${
                  est ? 'py-1.5 px-1.5 min-h-[46px]' : 'h-8 px-1.5'
                } rounded-[12px] transition-colors whitespace-nowrap g-tap g-focus ${
                  active
                    ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface)] text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium leading-none min-w-0 max-w-full">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{m.label}</span>
                </span>
                {est && (
                  <span
                    data-testid={`route-mode-est-${m.id.toLowerCase()}`}
                    className={`text-[10px] tabular-nums leading-tight truncate max-w-full ${
                      active
                        ? 'text-[var(--accent)] opacity-90'
                        : est.feasible
                          ? 'text-[var(--tx-3)]'
                          : 'text-[var(--tx-3)] opacity-55'
                    }`}
                  >
                    {est.feasible
                      ? `${formatDurationShort(est.durationMillis)} · ${est.costLabel}`
                      : 'Long'}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Origin / Destination inputs */}
        <div className="hp-card p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="flex flex-col items-center gap-1 shrink-0 py-1">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-[var(--accent)]" />
              <span className="w-[1px] h-4 bg-[var(--border-hi)]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--alert)]" />
            </div>

            <div className="flex-1 min-w-0 space-y-1.5">
              <PlaceAutocompleteInput
                id="route-origin"
                label="Point de départ"
                placeholder="Départ (adresse, ville ou gare)"
                value={originText}
                onChangeText={onChangeOriginText}
                onSelectPlace={onSelectOrigin}
              />
              <PlaceAutocompleteInput
                id="route-destination"
                label="Destination"
                placeholder="Destination (lieu, hôtel, sentier...)"
                value={destinationText}
                onChangeText={onChangeDestinationText}
                onSelectPlace={onSelectDestination}
              />
            </div>

            <button
              type="button"
              onClick={onSwap}
              aria-label="Inverser départ et destination"
              title="Inverser"
              className="w-8 h-8 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-3)] text-[var(--tx-2)] hover:text-[var(--tx)] flex items-center justify-center shrink-0 g-tap g-focus g-swap-btn"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 rotate-90" />
            </button>
          </div>

          <button
            type="button"
            onClick={onCalculate}
            disabled={isLoading || !originText.trim() || !destinationText.trim()}
            data-testid="calculate-route-btn"
            className="w-full h-9 text-[12.5px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] hover:opacity-95 disabled:opacity-45 rounded-full flex items-center justify-center gap-2 whitespace-nowrap g-float-btn g-focus"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Navigation className="w-3.5 h-3.5" />
            )}
            <span>{isLoading ? 'Calcul en cours...' : 'Tracer sur la carte'}</span>
          </button>
        </div>

        {routeError && (
          <div className="p-3 bg-[var(--alert-tint)] rounded-[12px] text-[12px] text-[var(--alert)]">
            {routeError}
          </div>
        )}

        {/* Active Calculated Route Summary — clean, minimalist, detailed multi-option card */}
        {routeSummary && (() => {
          const options = routeSummary.options ?? [];
          const selectedOpt =
            options.find((o) => o.id === routeSummary.selectedOptionId) ?? options[0] ?? null;
          const displayDurationMs = selectedOpt?.durationMillis ?? routeSummary.durationMillis;
          const displayDistanceM = selectedOpt?.distanceMeters ?? routeSummary.distanceMeters;
          const displayCostLabel = selectedOpt?.costLabel ?? null;
          const displayCostCad = selectedOpt?.estimatedCostCad ?? 0;
          const displaySteps = selectedOpt?.stepsSummary ?? routeSummary.stepsSummary ?? [];
          const displayCo2 = selectedOpt?.co2Kg ?? routeSummary.co2Kg;
          const displayElev = selectedOpt?.elevationGainM ?? routeSummary.elevationGainM;

          return (
            <div
              key={`${routeSummary.travelMode}-${routeSummary.originLabel}-${routeSummary.destinationLabel}`}
              data-testid="route-summary-card"
              className="hp-card p-3.5 space-y-3 g-view-enter"
            >
              {/* Primary KPI Strip: Duration + Price + Distance */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <p
                      data-testid="route-summary-duration"
                      className="font-head text-[18px] font-bold text-[var(--tx)] tabular-nums leading-tight"
                    >
                      {formatDuration(displayDurationMs)}
                    </p>
                    {displayCostLabel && (
                      <span
                        data-testid="route-summary-price"
                        className={`text-[13px] font-bold tabular-nums ${
                          displayCostCad === 0 ? 'text-[var(--positive)]' : 'text-[var(--accent)]'
                        }`}
                      >
                        {displayCostLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-[11.5px] text-[var(--tx-2)] tabular-nums mt-0.5 leading-snug">
                    {formatDistance(displayDistanceM)}
                    {typeof displayElev === 'number' && displayElev > 0 && ` · +${displayElev} m D+`}
                    {typeof displayCo2 === 'number' && displayCo2 > 0 && ` · ${displayCo2} kg CO₂`}
                    {selectedOpt?.calories ? ` · ${selectedOpt.calories} kcal` : ''}
                  </p>
                  {selectedOpt?.doorToDoorMillis && (
                    <p className="text-[11px] text-[var(--tx-3)] tabular-nums mt-0.5">
                      Porte-à-porte avec enregistrement : {formatDuration(selectedOpt.doorToDoorMillis)}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {onAnimateRoute && (
                    <button
                      type="button"
                      data-testid="route-animate-btn"
                      onClick={onAnimateRoute}
                      className="inline-flex items-center gap-1 h-7 px-3 text-[11.5px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full whitespace-nowrap g-tap"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Animer</span>
                    </button>
                  )}
                  {onSaveDestinationToTrip && (
                    <button
                      type="button"
                      onClick={onSaveDestinationToTrip}
                      className="inline-flex items-center gap-1 h-7 px-2.5 text-[11.5px] font-medium bg-[var(--surface-elevated)] text-[var(--tx)] hover:text-[var(--accent)] rounded-full whitespace-nowrap g-tap"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Étape</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Selectable Multi-Options for the Active Mode */}
              {options.length > 1 && (
                <div
                  data-testid="route-options-list"
                  className="space-y-1.5 pt-2.5 border-t border-[var(--divider)] g-stagger"
                >
                  {options.map((opt, idx) => {
                    const isSelected = selectedOpt?.id === opt.id;
                    const optColor = getRouteOptionColor(idx, theme);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`route-option-${opt.id}`}
                        onClick={() => onSelectRouteOption?.(opt.id)}
                        className={`w-full text-left px-2.5 py-2 rounded-[12px] g-route-opt g-focus ${
                          isSelected
                            ? 'bg-[var(--accent-tint)]'
                            : 'bg-[var(--surface-elevated)]/65 hover:bg-[var(--surface-elevated)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              data-testid={`route-option-dot-${opt.id}`}
                              className={`w-2 h-2 rounded-full shrink-0 transition-transform duration-200 ${
                                isSelected ? 'scale-125' : 'scale-100'
                              }`}
                              style={{
                                backgroundColor: optColor,
                                opacity: isSelected ? 1 : 0.7,
                              }}
                              aria-hidden="true"
                            />
                            <span
                              className={`text-[12px] font-semibold truncate ${
                                isSelected ? 'text-[var(--accent)]' : 'text-[var(--tx)]'
                              }`}
                            >
                              {opt.title}
                            </span>
                            {opt.badge && (
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
                                  isSelected
                                    ? 'bg-[var(--surface)] text-[var(--accent)]'
                                    : 'bg-[var(--surface)] text-[var(--tx-3)]'
                                }`}
                              >
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                            <span className="text-[12px] font-bold text-[var(--tx)]">
                              {formatDurationShort(opt.durationMillis)}
                            </span>
                            <span
                              className={`text-[11.5px] font-semibold ${
                                opt.estimatedCostCad === 0
                                  ? 'text-[var(--positive)]'
                                  : isSelected
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--tx-2)]'
                              }`}
                            >
                              {opt.costLabel}
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-[var(--tx-3)] truncate mt-0.5">
                          {opt.subtitle} · {formatDistance(opt.distanceMeters)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Concise Cost Breakdown Strip for Selected Option */}
              {selectedOpt && selectedOpt.costBreakdown.length > 0 && (
                <div
                  data-testid="route-cost-breakdown"
                  className="pt-2 border-t border-[var(--divider)] space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--tx-2)] tabular-nums">
                    {selectedOpt.costBreakdown.map((item, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1">
                        <span className="text-[var(--tx-3)]">{item.label}</span>
                        <span className="font-semibold text-[var(--tx)]">
                          {formatCadCompact(item.amountCad)}
                        </span>
                      </span>
                    ))}
                  </div>
                  {selectedOpt.costRangeCad && selectedOpt.estimatedCostCad > 0 && (
                    <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums">
                      Fourchette estimée : {selectedOpt.costRangeCad[0]} – {selectedOpt.costRangeCad[1]} $ CAD
                    </p>
                  )}
                </div>
              )}

              {/* External Official Links + AI Flight/Transit Comparator */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1.5 border-t border-[var(--divider)]">
                {routeOriginEndpoint && routeDestinationEndpoint && (
                  <a
                    href={buildGoogleMapsLegDirectionsUrl(
                      {
                        name: routeOriginEndpoint.label,
                        lat: routeOriginEndpoint.lat,
                        lng: routeOriginEndpoint.lng,
                      },
                      {
                        name: routeDestinationEndpoint.label,
                        lat: routeDestinationEndpoint.lat,
                        lng: routeDestinationEndpoint.lng,
                      },
                      routeSummary.travelMode,
                      {departDate: activeTrip?.startDate, returnDate: activeTrip?.endDate},
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="route-summary-gmaps-link"
                    className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--blue)] hover:underline whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span>
                      {routeSummary.travelMode === 'FLIGHT'
                        ? 'Ouvrir dans Google Vols'
                        : 'Ouvrir dans Google Maps'}
                    </span>
                  </a>
                )}

                {onOpenFlightFinder &&
                  (routeSummary.travelMode === 'FLIGHT' ||
                    routeSummary.travelMode === 'TRANSIT') && (
                    <button
                      type="button"
                      data-testid="route-summary-ai-finder-btn"
                      onClick={() =>
                        onOpenFlightFinder({
                          origin: routeOriginEndpoint?.label || routeSummary.originLabel,
                          destination:
                            routeDestinationEndpoint?.label || routeSummary.destinationLabel,
                          departDate: activeTrip?.startDate || '',
                          returnDate: activeTrip?.endDate || '',
                          mode: routeSummary.travelMode === 'FLIGHT' ? 'FLIGHT' : 'TRANSIT',
                          legScope: 'roundtrip',
                          stopLabel: `${routeSummary.originLabel} → ${routeSummary.destinationLabel}`,
                        })
                      }
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent)] text-[11px] font-semibold hover:opacity-90 whitespace-nowrap g-tap"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span>Comparer options IA</span>
                    </button>
                  )}
              </div>

              {displaySteps.length > 0 && (
                <details className="pt-2 border-t border-[var(--divider)]">
                  <summary className="text-[11.5px] font-medium text-[var(--tx-2)] cursor-pointer select-none">
                    Instructions détaillées ({displaySteps.length})
                  </summary>
                  <ol className="space-y-1.5 max-h-40 overflow-y-auto panel-scroll pt-2">
                    {displaySteps.map((st, idx) => (
                      <li
                        key={idx}
                        className="text-[11.5px] text-[var(--tx-2)] flex items-start gap-2 leading-snug"
                      >
                        <span className="text-[10.5px] font-semibold text-[var(--tx-3)] tabular-nums shrink-0 mt-0.5">
                          {idx + 1}.
                        </span>
                        <span>{st}</span>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          );
        })()}
      </div>

      {/* 2. Synchronized Trip Routes (replaces obsolete "Raccourcis rapides") */}
      <div className="pt-3 border-t border-[var(--divider)] space-y-3 min-w-0" data-testid="trip-routes-section">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Route className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h3 className="font-head text-[14px] font-bold text-[var(--tx)] truncate">
              Trajets du voyage
            </h3>
          </div>
          {activeTrip && onFitTripOnMap && waypoints.length > 0 && (
            <button
              type="button"
              onClick={onFitTripOnMap}
              className="text-[11.5px] font-medium text-[var(--accent)] hover:underline whitespace-nowrap g-tap"
            >
              Tout cadrer
            </button>
          )}
        </div>

        {/* Multi-trip color legend & instant switcher */}
        {trips.length > 1 && onSelectTrip && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {trips.map((t) => {
              const tColor = getTripPrimaryColor(t.id, trips, theme);
              const isSelected = activeTrip?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`route-trip-chip-${t.id}`}
                  onClick={() => onSelectTrip(t.id)}
                  className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[11.5px] font-medium whitespace-nowrap shrink-0 g-tap ${
                    isSelected
                      ? 'bg-[var(--accent-tint)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--surface)] text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{backgroundColor: tColor}}
                  />
                  <span className="truncate max-w-[155px]">
                    {formatTripDisplayTitle(t.destination, t.startDate, t.endDate)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!activeTrip ? (
          <div
            data-testid="route-no-trip-card"
            className="hp-card p-5 text-center space-y-2.5"
          >
            <p className="text-[13px] font-semibold text-[var(--tx)]">
              Aucun voyage sélectionné
            </p>
            <p className="text-[12px] text-[var(--tx-3)]">
              Créez un voyage dans le Studio IA pour voir ses trajets.
            </p>
            {onOpenStudioAi && (
              <button
                type="button"
                onClick={onOpenStudioAi}
                className="inline-flex items-center justify-center gap-1.5 h-8 px-4 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold whitespace-nowrap g-tap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Ouvrir le Studio IA</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5 min-w-0">
            {/* Active Trip Header with Trip Color Identity + Weather Strip */}
            <div className="hp-card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{backgroundColor: activeTripColor}}
                    title="Couleur de ce voyage sur la carte"
                  />
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-[var(--tx)] truncate">
                      {formatTripDisplayTitle(
                        activeTrip.destination,
                        activeTrip.startDate,
                        activeTrip.endDate,
                      )}
                    </p>
                    <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate">
                      {activeTrip.destination.split(',')[0]} · {daySpecs.length} j ·{' '}
                      {formatKmCompact(totalTripRoadKm)}
                    </p>
                  </div>
                </div>
                {onOpenTripPage && (
                  <button
                    type="button"
                    data-testid="route-open-trip-page-btn"
                    onClick={() => onOpenTripPage(activeTrip.id)}
                    className="text-[11px] font-semibold text-[var(--blue)] hover:underline whitespace-nowrap shrink-0 g-tap"
                  >
                    Fiche voyage
                  </button>
                )}
              </div>

              {/* Departure origin & Meteoscope weather summary line */}
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)] text-[11px] text-[var(--tx-2)]">
                <span className="inline-flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 text-[var(--green)] shrink-0" />
                  <span className="truncate">
                    {departureOrigin?.label
                      ? `Départ : ${departureOrigin.label.split(',')[0]}`
                      : 'Point de départ non défini'}
                  </span>
                </span>
                {onLocateDepartureGps && (
                  <button
                    type="button"
                    onClick={onLocateDepartureGps}
                    className="text-[10.5px] font-medium text-[var(--blue)] hover:underline whitespace-nowrap shrink-0 g-tap"
                  >
                    GPS
                  </button>
                )}
              </div>

              {weather && weather.days.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--tx-2)] bg-[var(--surface-elevated)] rounded-[12px] px-3 py-1.5">
                  <span className="inline-flex items-center gap-1.5 truncate tabular-nums">
                    <CloudSun className="w-3.5 h-3.5 text-[var(--warning)] shrink-0" />
                    <span className="truncate">
                      {Math.round(weather.days[0].tempMax)}° / {Math.round(weather.days[0].tempMin)}° ·{' '}
                      {weather.days[0].conditionLabel}
                    </span>
                  </span>
                  <span className="text-[10.5px] text-[var(--tx-3)] shrink-0">
                    {ECOSYSTEM_NOTES.meteoscope.appName}
                  </span>
                </div>
              )}
            </div>

            {/* Outbound (Aller) Card — click card body to trace on map */}
            {terminalLegs.outbound && (
              <div
                data-testid="route-outbound-leg"
                className="hp-card-interactive p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="route-outbound-select-btn"
                    onClick={() => onRouteOutbound?.()}
                    title="Afficher et tracer le trajet aller sur la carte"
                    className="flex-1 min-w-0 text-left rounded-[8px] g-focus"
                  >
                    <p className="text-[12px] font-semibold text-[var(--tx)] truncate">
                      {terminalLegs.outbound.label}
                    </p>
                    <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums truncate">
                      {formatKmCompact(terminalLegs.outbound.distanceKm)} ·{' '}
                      {terminalLegs.outbound.isLongFlight
                        ? 'Vol aller · Enreg. -2h30'
                        : 'Route réelle'}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {onOpenFlightFinder && (
                      <button
                        type="button"
                        data-testid="route-outbound-flight-finder"
                        onClick={() =>
                          onOpenFlightFinder({
                            origin: terminalLegs.outbound!.fromLabel,
                            destination: activeTrip?.destination || terminalLegs.outbound!.toLabel,
                            departDate: activeTrip?.startDate || '',
                            returnDate: activeTrip?.endDate || '',
                            mode:
                              terminalLegs.outbound!.isLongFlight ||
                              terminalLegs.outbound!.travelMode === 'FLIGHT'
                                ? 'FLIGHT'
                                : terminalLegs.outbound!.travelMode === 'TRANSIT'
                                  ? 'TRANSIT'
                                  : 'DRIVING',
                            legScope: 'roundtrip',
                            stopLabel: terminalLegs.outbound!.label,
                          })
                        }
                        title="Comparer vols & transports avec l'IA ($ CAD)"
                        aria-label="Comparer vols et transports aller avec l'IA"
                        className="w-7 h-7 rounded-[8px] bg-[var(--blue-bg)] text-[var(--blue)] inline-flex items-center justify-center hover:opacity-90 g-tap"
                      >
                        {terminalLegs.outbound.isLongFlight ||
                        terminalLegs.outbound.travelMode === 'FLIGHT' ? (
                          <Plane className="w-3.5 h-3.5" />
                        ) : (
                          <TrainFront className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    {onAnimateOutbound && (
                      <button
                        type="button"
                        data-testid="route-animate-outbound"
                        onClick={onAnimateOutbound}
                        title="Animer le trajet aller en 3D"
                        aria-label="Animer le trajet aller en 3D"
                        className="w-7 h-7 rounded-full bg-[var(--surface-elevated)] text-[var(--tx)] hover:text-[var(--blue)] inline-flex items-center justify-center g-tap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                      </button>
                    )}
                    <a
                      href={buildGoogleMapsLegDirectionsUrl(
                        {
                          name: terminalLegs.outbound.fromLabel,
                          lat: terminalLegs.outbound.from.lat,
                          lng: terminalLegs.outbound.from.lng,
                        },
                        {
                          name: terminalLegs.outbound.toLabel,
                          lat: terminalLegs.outbound.to.lat,
                          lng: terminalLegs.outbound.to.lng,
                        },
                        terminalLegs.outbound.travelMode,
                        {departDate: activeTrip?.startDate, returnDate: activeTrip?.endDate},
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="route-outbound-external-link"
                      title={
                        terminalLegs.outbound.isLongFlight ||
                        terminalLegs.outbound.travelMode === 'FLIGHT'
                          ? 'Ouvrir le vol aller dans Google Vols'
                          : 'Ouvrir l’aller dans Google Maps'
                      }
                      className="h-7 px-2 rounded-full bg-[var(--surface-elevated)] text-[11px] font-medium text-[var(--blue)] inline-flex items-center gap-1 whitespace-nowrap g-tap"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span>
                        {terminalLegs.outbound.isLongFlight ||
                        terminalLegs.outbound.travelMode === 'FLIGHT'
                          ? 'Vols'
                          : 'Maps'}
                      </span>
                    </a>
                  </div>
                </div>
              </div>
            )}

            {/* Day-by-Day Route Breakdown — click any day to display & trace its route on the map, with clear numbered stops */}
            {daySpecs.length > 0 ? (
              <div className="space-y-2 g-stagger" data-testid="route-days-list">
                {daySpecs.map((spec) => {
                  const dayColor = getTripDayColor(activeTrip.id, trips, spec.dayNum, theme);
                  const dayKm = spec.legs.reduce((s, l) => s + l.distanceKm, 0);
                  const isFocused = activeDayFilter === spec.dayNum;
                  const gmapsStops =
                    spec.lodgingEnd && spec.stops[spec.stops.length - 1]?.id !== spec.lodgingEnd.id
                      ? [...spec.stops, spec.lodgingEnd]
                      : spec.stops;

                  const handleSelectDayRoute = () => {
                    onFocusDayFilter?.(spec.dayNum);
                    if (onRouteDay && gmapsStops.length >= 2) {
                      onRouteDay(gmapsStops);
                    } else if (spec.stops[0] && onFocusLocation) {
                      onFocusLocation({lat: spec.stops[0].lat, lng: spec.stops[0].lng}, 13);
                    }
                  };

                  return (
                    <div
                      key={spec.dayNum}
                      data-testid={`route-day-card-${spec.dayNum}`}
                      className={`hp-card p-3 space-y-2 ${
                        isFocused ? 'ring-1 ring-[var(--accent)]/60' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          data-testid={`route-day-select-${spec.dayNum}`}
                          onClick={handleSelectDayRoute}
                          title={`Afficher et tracer le trajet du Jour ${spec.dayNum} sur la carte`}
                          className="flex-1 flex items-center gap-2 min-w-0 text-left g-tap g-focus rounded-[8px]"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{backgroundColor: dayColor}}
                          />
                          <div className="min-w-0">
                            <p className="text-[12.5px] font-bold text-[var(--tx)] tabular-nums truncate">
                              Jour {spec.dayNum}
                              <span className="font-normal text-[var(--tx-3)]">
                                {' '}
                                · {spec.stops.length} arrêt{spec.stops.length > 1 ? 's' : ''}
                                {dayKm > 0.1 ? ` · ${formatKmCompact(dayKm)}` : ''}
                              </span>
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {onAnimateDay && spec.legs.length > 0 && (
                            <button
                              type="button"
                              data-testid={`route-animate-day-${spec.dayNum}`}
                              onClick={() => onAnimateDay(spec.dayNum)}
                              title={`Animer le Jour ${spec.dayNum} en 3D`}
                              aria-label={`Animer le Jour ${spec.dayNum} en 3D`}
                              className="w-7 h-7 rounded-full bg-[var(--surface-elevated)] text-[var(--tx)] hover:text-[var(--blue)] inline-flex items-center justify-center g-tap"
                            >
                              <Play className="w-3 h-3 fill-current" />
                            </button>
                          )}
                          {gmapsStops.length >= 2 && (
                            <a
                              href={
                                buildGoogleMapsDayUrl(gmapsStops, {
                                  departDate: activeTrip?.startDate,
                                }) ?? '#'
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Ouvrir le Jour ${spec.dayNum} dans Google Maps`}
                              aria-label={`Ouvrir le Jour ${spec.dayNum} dans Google Maps`}
                              className="w-7 h-7 rounded-full bg-[var(--surface-elevated)] text-[var(--blue)] inline-flex items-center justify-center g-tap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Clear numbered vertical stop list so every stop is unmistakable */}
                      <ol
                        data-testid={`route-day-${spec.dayNum}-stops`}
                        className="pl-1 space-y-1 border-t border-[var(--border)]/70 pt-1.5"
                      >
                        {spec.stops.map((stop, stopIdx) => {
                          const legAfter = spec.legs[stopIdx];
                          const shortName = stop.name.split('—')[0].trim();
                          return (
                            <li key={stop.id} className="space-y-0.5 min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onFocusLocation?.({lat: stop.lat, lng: stop.lng}, 15)
                                }
                                title={`Centrer sur ${shortName}`}
                                className="w-full flex items-center gap-2 text-left py-0.5 px-1 rounded-[12px] hover:bg-[var(--surface-elevated)] transition-colors g-tap min-w-0"
                              >
                                <span
                                  className="w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 text-[#0B1220] tabular-nums"
                                  style={{backgroundColor: dayColor}}
                                >
                                  {stopIdx + 1}
                                </span>
                                {stop.startTime && (
                                  <span className="text-[10.5px] font-semibold text-[var(--tx-3)] tabular-nums shrink-0">
                                    {stop.startTime}
                                  </span>
                                )}
                                <span className="text-[11.5px] font-medium text-[var(--tx)] truncate flex-1">
                                  {shortName}
                                </span>
                              </button>
                              {legAfter?.multimodalTransfer && (
                                <p
                                  data-testid={`route-day-${spec.dayNum}-multimodal-${stopIdx}`}
                                  className="pl-6 text-[10px] font-medium text-[var(--amber)] truncate"
                                >
                                  ↳ {legAfter.multimodalTransfer.label}
                                </p>
                              )}
                            </li>
                          );
                        })}
                        {spec.lodgingEnd &&
                          spec.stops[spec.stops.length - 1]?.id !== spec.lodgingEnd.id && (
                            <li key={`lodging-end-${spec.dayNum}`} className="min-w-0 pt-0.5">
                              <button
                                type="button"
                                data-testid={`route-day-${spec.dayNum}-lodging-end`}
                                onClick={() =>
                                  onFocusLocation?.(
                                    {lat: spec.lodgingEnd!.lat, lng: spec.lodgingEnd!.lng},
                                    15,
                                  )
                                }
                                className="w-full flex items-center gap-2 text-left py-0.5 px-1 rounded-[12px] hover:bg-[var(--surface-elevated)] transition-colors g-tap min-w-0"
                              >
                                <span
                                  className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                                  style={{backgroundColor: `${dayColor}28`, color: dayColor}}
                                >
                                  <Bed className="w-2.5 h-2.5" />
                                </span>
                                <span className="text-[11px] font-medium text-[var(--tx-2)] truncate">
                                  Retour logement : {spec.lodgingEnd.name.split('—')[0].trim()}
                                </span>
                              </button>
                            </li>
                          )}
                      </ol>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[12px] text-[var(--tx-3)] px-1">
                Ajoutez des étapes dans votre voyage pour voir chaque trajet journalier.
              </p>
            )}

            {/* Return (Retour) Card — click card body to trace on map */}
            {terminalLegs.returnLeg && (
              <div
                data-testid="route-return-leg"
                className="hp-card-interactive p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="route-panel-trace-return-btn"
                    onClick={() => onRouteReturn?.()}
                    title="Afficher et tracer le trajet retour sur la carte"
                    className="flex-1 min-w-0 text-left rounded-[8px] g-focus"
                  >
                    <p className="text-[12px] font-semibold text-[var(--tx)] truncate">
                      {terminalLegs.returnLeg.label}
                    </p>
                    <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums truncate">
                      {formatKmCompact(terminalLegs.returnLeg.distanceKm)} ·{' '}
                      {terminalLegs.returnLeg.isLongFlight
                        ? 'Vol retour · Enreg. -2h30'
                        : 'Route réelle (autoroute)'}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {onOpenFlightFinder && (
                      <button
                        type="button"
                        data-testid="route-return-flight-finder"
                        onClick={() =>
                          onOpenFlightFinder({
                            origin: departureOrigin?.label || terminalLegs.returnLeg!.toLabel,
                            destination: activeTrip?.destination || terminalLegs.returnLeg!.fromLabel,
                            departDate: activeTrip?.startDate || '',
                            returnDate: activeTrip?.endDate || '',
                            mode:
                              terminalLegs.returnLeg!.isLongFlight ||
                              terminalLegs.returnLeg!.travelMode === 'FLIGHT'
                                ? 'FLIGHT'
                                : terminalLegs.returnLeg!.travelMode === 'TRANSIT'
                                  ? 'TRANSIT'
                                  : 'DRIVING',
                            legScope: 'return',
                            stopLabel: terminalLegs.returnLeg!.label,
                          })
                        }
                        title="Comparer vols & transports retour avec l'IA ($ CAD)"
                        aria-label="Comparer vols et transports retour avec l'IA"
                        className="w-7 h-7 rounded-[8px] bg-[var(--blue-bg)] text-[var(--blue)] inline-flex items-center justify-center hover:opacity-90 g-tap"
                      >
                        {terminalLegs.returnLeg.isLongFlight ||
                        terminalLegs.returnLeg.travelMode === 'FLIGHT' ? (
                          <Plane className="w-3.5 h-3.5" />
                        ) : (
                          <TrainFront className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    {onAnimateReturn && (
                      <button
                        type="button"
                        data-testid="route-animate-return"
                        onClick={onAnimateReturn}
                        title="Animer le trajet retour en 3D"
                        aria-label="Animer le trajet retour en 3D"
                        className="w-7 h-7 rounded-full bg-[var(--surface-elevated)] text-[var(--tx)] hover:text-[var(--blue)] inline-flex items-center justify-center g-tap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                      </button>
                    )}
                    <a
                      href={buildGoogleMapsLegDirectionsUrl(
                        {
                          name: terminalLegs.returnLeg.fromLabel,
                          lat: terminalLegs.returnLeg.from.lat,
                          lng: terminalLegs.returnLeg.from.lng,
                        },
                        {
                          name: terminalLegs.returnLeg.toLabel,
                          lat: terminalLegs.returnLeg.to.lat,
                          lng: terminalLegs.returnLeg.to.lng,
                        },
                        terminalLegs.returnLeg.travelMode,
                        {departDate: activeTrip?.endDate || activeTrip?.startDate},
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="route-return-external-link"
                      title={
                        terminalLegs.returnLeg.isLongFlight ||
                        terminalLegs.returnLeg.travelMode === 'FLIGHT'
                          ? 'Ouvrir le vol retour dans Google Vols'
                          : 'Ouvrir le retour dans Google Maps'
                      }
                      className="h-7 px-2 rounded-full bg-[var(--surface-elevated)] text-[11px] font-medium text-[var(--blue)] inline-flex items-center gap-1 whitespace-nowrap g-tap"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span>
                        {terminalLegs.returnLeg.isLongFlight ||
                        terminalLegs.returnLeg.travelMode === 'FLIGHT'
                          ? 'Vols'
                          : 'Maps'}
                      </span>
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
