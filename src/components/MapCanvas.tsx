import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Clock,
  Crosshair,
  ExternalLink,
  Globe2,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Mountain,
  Navigation,
  Orbit,
  Plus,
  RefreshCw,
  Route,
  Ruler,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ComputedRouteSummary,
  LatLngPoint,
  RecordedTrack,
  RouteEndpoint,
  RouteOptionDetail,
  TrackPoint,
  TravelMode,
  Trip,
  Waypoint,
} from '../types/travel';
import {estimateFlightMetrics, generateFlightArc, haversineKm} from '../utils/geo';
import {buildGoogleMapsPlaceUrl} from '../utils/tripSchedule';
import {
  arePathsVisuallyDistinct,
  buildModeComparisonStrip,
  buildTravelModeOptions,
  getRouteOptionColor,
  hasSparseStraightJumps,
  normalizeModeDurationMillis,
  type RawAlternativeRouteInput,
} from '../utils/routeOptions';
import {
  buildElevated3DFlightPath,
  detectWebGL2Support,
  offsetCenterForLeftPanel,
  rangeMetersToZoom,
} from '../utils/earthCamera';
import type {CircuitMapPoint, DepartureOrigin} from '../utils/travelAgents';
import {
  buildOutboundAndReturnLegs,
  buildTripDayRouteSpecs,
  getRouteFallbackModes,
  isReasonableStreetDetour,
  shouldUseFlightArc,
} from '../utils/routeSolver';
import {
  getTripDayColor,
  getTripPrimaryColor,
  type TripMapPinItem,
} from '../utils/tripColors';
import {buildSpreadWaypointMarkers} from '../utils/mapMarkers';
import {DoorToDoorCard} from './DoorToDoorCard';
import {Earth3DView} from './Earth3DView';
import {MapErrorBoundary} from './ErrorBoundary';
import {EnrichedPlaceHeader} from './EnrichedPlaceCard';
import {SpectralSparkleIcon} from './GoogleIcons';

interface MapCanvasProps {
  theme: 'dark' | 'light';
  center: LatLngPoint;
  zoom: number;
  activeTripId?: string | null;
  allTrips?: Trip[];
  tripMapPins?: TripMapPinItem[];
  onSelectTripFromMap?: (tripId: string) => void;
  userGpsPos?: LatLngPoint | null;
  waypoints: Waypoint[];
  highlightedWaypointId?: string | null;
  activeDayFilter?: number | 'all';
  selectedPlace: RouteEndpoint | null;
  departureOrigin?: DepartureOrigin | null;
  routeOrigin: RouteEndpoint | null;
  routeDestination: RouteEndpoint | null;
  travelMode: TravelMode;
  routeTriggerId: number;
  routeOptions?: RouteOptionDetail[];
  selectedRouteOptionId?: string | null;
  onSelectRouteOption?: (optionId: string) => void;
  activeTrack: RecordedTrack | null;
  playbackIndex: number | null;
  drawerOpenDesktop: boolean;
  drawerWideDesktop?: boolean;
  desktopLeftDockClass?: string;
  leftInsetPx?: number;
  onSelectWaypoint?: (waypointId: string | null) => void;
  onRouteComputed: (summary: ComputedRouteSummary | null, error?: string | null) => void;
  onRouteLoadingChange: (loading: boolean) => void;
  onPlanTripFromPoint: (place: RouteEndpoint) => void;
  onPlanCircuitFromPoints?: (points: CircuitMapPoint[]) => void;
  onSetDepartureOrigin: (origin: DepartureOrigin) => void;
  onLocateDepartureGps?: () => void;
  onRouteToPlace: (place: RouteEndpoint) => void;
  onAskAiAboutPoint: (point: LatLngPoint, label?: string) => void;
  animateRouteRequest?: {
    id: number;
    dayNumber?: number;
    scope?: 'full' | 'outbound' | 'return' | 'day';
  } | null;
}

type ViewEngineMode = 'earth-hybrid' | 'earth-satellite' | 'maps-2d';

const MODE_COLORS: Record<TravelMode, string> = {
  HIKING: '#81C995',
  WALKING: '#137333',
  BICYCLING: '#FDD663',
  DRIVING: '#8AB4F8',
  TRANSIT: '#D7AEFB',
  FLIGHT: '#0B57D0',
};

const MODE_COLORS_LIGHT: Record<TravelMode, string> = {
  HIKING: '#137333',
  WALKING: '#0B57D0',
  BICYCLING: '#9A6700',
  DRIVING: '#0B57D0',
  TRANSIT: '#7627BB',
  FLIGHT: '#0B57D0',
};

function serializeEndpoint(ep: RouteEndpoint | null): string {
  if (!ep) return '';
  if (typeof ep.lat === 'number' && typeof ep.lng === 'number') {
    return `${ep.lat.toFixed(5)},${ep.lng.toFixed(5)}`;
  }
  return ep.label.trim();
}

const RouteOverlay2D: React.FC<{
  theme: 'dark' | 'light';
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  travelMode: TravelMode;
  triggerId: number;
  routeOptions?: RouteOptionDetail[];
  selectedRouteOptionId?: string | null;
  onSelectRouteOption?: (optionId: string) => void;
  leftInsetPx?: number;
  onComputed: (summary: ComputedRouteSummary | null, error?: string | null) => void;
  onLoading: (loading: boolean) => void;
}> = ({
  theme,
  origin,
  destination,
  travelMode,
  triggerId,
  routeOptions,
  selectedRouteOptionId = null,
  onSelectRouteOption,
  leftInsetPx = 0,
  onComputed,
  onLoading,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const originRef = useRef(origin);
  const destRef = useRef(destination);
  const onComputedRef = useRef(onComputed);
  const onLoadingRef = useRef(onLoading);
  const onSelectOptionRef = useRef(onSelectRouteOption);

  useEffect(() => {
    originRef.current = origin;
    destRef.current = destination;
    onComputedRef.current = onComputed;
    onLoadingRef.current = onLoading;
    onSelectOptionRef.current = onSelectRouteOption;
  });

  const originKey = serializeEndpoint(origin);
  const destKey = serializeEndpoint(destination);
  const palette = theme === 'dark' ? MODE_COLORS : MODE_COLORS_LIGHT;

  useEffect(() => {
    if (!originKey || !destKey || triggerId === 0) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      return;
    }

    if (!map) return;

    const requestKey = `${originKey}->${destKey}:${travelMode}:${triggerId}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const orig = originRef.current!;
    const dest = destRef.current!;

    if (travelMode === 'FLIGHT') {
      if (
        typeof orig.lat !== 'number' ||
        typeof orig.lng !== 'number' ||
        typeof dest.lat !== 'number' ||
        typeof dest.lng !== 'number'
      ) {
        onComputedRef.current(
          null,
          "Sélectionnez un aéroport ou une ville dans l'autocomplétion pour tracer un vol.",
        );
        return;
      }

      const startPt = {lat: orig.lat, lng: orig.lng};
      const endPt = {lat: dest.lat, lng: dest.lng};
      const arc = generateFlightArc(startPt, endPt, 60);
      const metrics = estimateFlightMetrics(startPt, endPt);

      const line = new google.maps.Polyline({
        path: arc,
        geodesic: false,
        strokeColor: palette.FLIGHT,
        strokeOpacity: 0,
        icons: [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 0.92,
              strokeWeight: 3,
              scale: 4,
            },
            offset: '0',
            repeat: '16px',
          },
        ],
        map,
      });
      polylinesRef.current = [line];

      const bounds = new google.maps.LatLngBounds();
      arc.forEach((pt) => bounds.extend(pt));
      map.fitBounds(bounds, {top: 80, right: 60, bottom: 80, left: Math.max(60, leftInsetPx + 24)});

      const flightSteps = [
        `Départ aérien : ${orig.label}`,
        `Route directe (${(metrics.distanceMeters / 1000).toFixed(0)} km)`,
        `Arrivée : ${dest.label}`,
      ];
      const flightOptions = buildTravelModeOptions({
        travelMode: 'FLIGHT',
        primaryDistanceMeters: metrics.distanceMeters,
        primaryDurationMillis: metrics.durationMillis,
        usedSdkMode: 'FLIGHT',
        co2Kg: metrics.co2Kg,
        stepsSummary: flightSteps,
        primaryPath: arc,
      });
      const modeEstimates = buildModeComparisonStrip({
        roadDistanceMeters: Math.round(metrics.distanceMeters * 1.18),
        directDistanceKm: metrics.distanceMeters / 1000,
        activeMode: 'FLIGHT',
        activeDurationMillis: flightOptions[0].durationMillis,
      });

      lastFetchedKeyRef.current = requestKey;
      onLoadingRef.current(false);
      onComputedRef.current(
        {
          distanceMeters: metrics.distanceMeters,
          durationMillis: flightOptions[0].durationMillis,
          travelMode: 'FLIGHT',
          originLabel: orig.label,
          destinationLabel: dest.label,
          co2Kg: metrics.co2Kg,
          flightPath: arc,
          stepsSummary: flightSteps,
          options: flightOptions,
          selectedOptionId: flightOptions[0].id,
          modeEstimates,
        },
        null,
      );
      return;
    }

    if (!routesLib) return;

    onLoadingRef.current(true);
    const sdkTravelMode = (
      travelMode === 'HIKING' ? 'WALKING' : travelMode
    ) as google.maps.TravelModeString;

    const reqOrigin =
      typeof orig.lat === 'number' && typeof orig.lng === 'number'
        ? {lat: orig.lat, lng: orig.lng}
        : orig.label;
    const reqDestination =
      typeof dest.lat === 'number' && typeof dest.lng === 'number'
        ? {lat: dest.lat, lng: dest.lng}
        : dest.label;

    const estDistKm =
      typeof orig.lat === 'number' &&
      typeof orig.lng === 'number' &&
      typeof dest.lat === 'number' &&
      typeof dest.lng === 'number'
        ? haversineKm({lat: orig.lat, lng: orig.lng}, {lat: dest.lat, lng: dest.lng})
        : 20;

    const run2DCompute = async () => {
      const candidateModes: google.maps.TravelModeString[] =
        sdkTravelMode === 'BICYCLING'
          ? (['BICYCLING', 'DRIVING', 'WALKING'] as google.maps.TravelModeString[])
          : sdkTravelMode === 'TRANSIT'
            ? (['TRANSIT', 'DRIVING', 'WALKING'] as google.maps.TravelModeString[])
            : sdkTravelMode === 'WALKING'
              ? (['WALKING', 'BICYCLING', 'DRIVING'] as google.maps.TravelModeString[])
              : (['DRIVING', 'BICYCLING', 'WALKING'] as google.maps.TravelModeString[]);

      for (const candidateMode of candidateModes) {
        try {
          const baseReq: Record<string, unknown> = {
            origin: reqOrigin,
            destination: reqDestination,
            travelMode: candidateMode,
            polylineQuality: 'HIGH_QUALITY',
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
          };
          let routes: any[] | undefined;
          if (candidateMode !== 'TRANSIT') {
            try {
              const res = await routesLib.Route.computeRoutes({
                ...baseReq,
                computeAlternativeRoutes: true,
              } as any);
              routes = res.routes;
            } catch {
              const res = await routesLib.Route.computeRoutes(baseReq as any);
              routes = res.routes;
            }
          } else {
            const res = await routesLib.Route.computeRoutes(baseReq as any);
            routes = res.routes;
          }
          if (routes && routes.length > 0) {
            return {routes, usedSdkMode: candidateMode};
          }
        } catch {
          // Try next fallback mode
        }
      }
      return {routes: [] as any[], usedSdkMode: sdkTravelMode};
    };

    run2DCompute()
      .then(async ({routes, usedSdkMode}) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);

        if (!routes || routes.length === 0) {
          onComputedRef.current(
            null,
            'Aucun itinéraire trouvé pour ce mode entre ces deux points.',
          );
          return;
        }

        const primaryRoute = routes[0];
        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, {
            top: 80,
            right: 60,
            bottom: 80,
            left: Math.max(60, leftInsetPx + 24),
          });
        }

        const extractSteps = (r: any): string[] => {
          const list: string[] = [];
          for (const leg of r?.legs ?? []) {
            for (const st of leg.steps ?? []) {
              const inst = st.instructions || st.navigationInstruction?.instructions;
              if (typeof inst === 'string' && inst.trim()) {
                list.push(inst.trim());
              }
            }
          }
          return list.slice(0, 12);
        };
        const mapPath = (r: any): LatLngPoint[] =>
          (r?.path ?? []).map((pt: any) => ({
            lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
            lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
          }));

        const stepsSummary = extractSteps(primaryRoute);
        let primaryPath = mapPath(primaryRoute);
        const distMeters = Number(primaryRoute.distanceMeters) || Math.round(estDistKm * 1000);
        const rawAlternatives: RawAlternativeRouteInput[] = routes.slice(0, 3).map((r: any) => ({
          distanceMeters: Number(r?.distanceMeters) || 0,
          durationMillis: Number(r?.durationMillis) || 0,
          usedSdkMode,
          stepsSummary: extractSteps(r),
          path: mapPath(r),
        }));

        // Fix Google Transit sparse station-to-station straight chords cutting across fields/rivers:
        // keep real TRANSIT duration/steps/fares, but snap visual corridor to HIGH_QUALITY road geometry.
        if (usedSdkMode === 'TRANSIT' && hasSparseStraightJumps(primaryPath, distMeters)) {
          try {
            const corridorRes = await routesLib.Route.computeRoutes({
              origin: reqOrigin,
              destination: reqDestination,
              travelMode: 'DRIVING' as google.maps.TravelModeString,
              polylineQuality: 'HIGH_QUALITY',
              computeAlternativeRoutes: true,
              fields: ['path', 'distanceMeters', 'durationMillis'],
            } as any);
            const corridorRoutes = corridorRes?.routes ?? [];
            const snappedPrimary = mapPath(corridorRoutes[0]);
            if (snappedPrimary.length >= 2 && !hasSparseStraightJumps(snappedPrimary, distMeters)) {
              primaryPath = snappedPrimary;
              if (rawAlternatives[0]) {
                rawAlternatives[0] = {...rawAlternatives[0], path: snappedPrimary};
              }
              const snappedAlt = mapPath(corridorRoutes[1]);
              if (snappedAlt.length >= 2 && arePathsVisuallyDistinct(snappedPrimary, snappedAlt)) {
                if (rawAlternatives[1]) {
                  rawAlternatives[1] = {...rawAlternatives[1], path: snappedAlt};
                } else {
                  rawAlternatives.push({
                    distanceMeters: Number(corridorRoutes[1]?.distanceMeters) || distMeters,
                    durationMillis: Math.round((Number(primaryRoute.durationMillis) || 0) * 1.14),
                    usedSdkMode: 'TRANSIT',
                    stepsSummary,
                    path: snappedAlt,
                  });
                }
              }
            }
          } catch {
            // Keep original transit path if corridor fallback fails
          }
        }

        // For DRIVING when Google returns only 1 route, also request a no-highway corridor so user sees a real 2nd route
        if (usedSdkMode === 'DRIVING' && rawAlternatives.length < 2) {
          try {
            const secRes = await routesLib.Route.computeRoutes({
              origin: reqOrigin,
              destination: reqDestination,
              travelMode: 'DRIVING' as google.maps.TravelModeString,
              polylineQuality: 'HIGH_QUALITY',
              routeModifiers: {avoidHighways: true},
              fields: ['path', 'distanceMeters', 'durationMillis', 'legs'],
            } as any);
            const secRoute = secRes?.routes?.[0];
            const secPts = mapPath(secRoute);
            if (secRoute && secPts.length >= 2 && arePathsVisuallyDistinct(primaryPath, secPts)) {
              rawAlternatives.push({
                distanceMeters: Number(secRoute.distanceMeters) || 0,
                durationMillis: Number(secRoute.durationMillis) || 0,
                usedSdkMode: 'DRIVING',
                stepsSummary: extractSteps(secRoute),
                path: secPts,
              });
            }
          } catch {
            // Optional secondary corridor
          }
        }

        let elevationGainM: number | undefined;
        if (
          (travelMode === 'WALKING' || travelMode === 'HIKING' || travelMode === 'BICYCLING') &&
          primaryPath.length > 0
        ) {
          try {
            const elevRes = await fetch('/api/maps/elevation', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({points: primaryPath}),
            });
            if (elevRes.ok) {
              const elevData = (await elevRes.json()) as {
                elevations?: Array<{elevation: number}>;
              };
              const list = elevData.elevations ?? [];
              let gain = 0;
              for (let i = 1; i < list.length; i++) {
                const diff = list[i].elevation - list[i - 1].elevation;
                if (diff > 1.5) gain += diff;
              }
              elevationGainM = Math.round(gain);
            }
          } catch {
            // Optional elevation enrichment
          }
        }

        if (!cancelled) {
          const norm = normalizeModeDurationMillis(
            travelMode,
            usedSdkMode,
            distMeters,
            primaryRoute.durationMillis,
            elevationGainM,
          );
          const options = buildTravelModeOptions({
            travelMode,
            primaryDistanceMeters: distMeters,
            primaryDurationMillis: norm.durationMillis,
            usedSdkMode,
            elevationGainM,
            stepsSummary,
            primaryPath,
            rawAlternatives,
          });
          const modeEstimates = buildModeComparisonStrip({
            roadDistanceMeters: distMeters,
            directDistanceKm: estDistKm,
            activeMode: travelMode,
            activeDurationMillis: options[0].durationMillis,
            elevationGainM,
          });

          onComputedRef.current(
            {
              distanceMeters: distMeters,
              durationMillis: options[0].durationMillis,
              travelMode,
              originLabel: orig.label,
              destinationLabel: dest.label,
              elevationGainM,
              co2Kg: options[0].co2Kg,
              stepsSummary: stepsSummary.slice(0, 10),
              options,
              selectedOptionId: options[0].id,
              modeEstimates,
              usedFallbackGeometry: norm.wasRecalculated,
            },
            null,
          );
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);
        console.error('Route computation failed:', err);
        onComputedRef.current(
          null,
          "Impossible de calculer l'itinéraire. Vérifiez les adresses ou la connexion.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, destKey, travelMode, triggerId, palette]);

  // Synchronously render ALL distinct route option trajectories in 2D Maps (unselected underneath, clickable; selected on top)
  useEffect(() => {
    if (!map) return;
    if (!originKey || !destKey || triggerId === 0 || !routeOptions || routeOptions.length === 0) {
      if (!originKey || !destKey || triggerId === 0) {
        polylinesRef.current.forEach((p) => p.setMap(null));
        polylinesRef.current = [];
      }
      return;
    }

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const activeId = selectedRouteOptionId ?? routeOptions[0]?.id;
    const validEntries = routeOptions
      .map((opt, idx) => ({
        opt,
        idx,
        path: opt.path ?? [],
        color: getRouteOptionColor(idx, theme),
        isSelected: opt.id === activeId,
      }))
      .filter((e) => e.path.length >= 2);

    if (validEntries.length === 0) return;

    const selectedEntry = validEntries.find((e) => e.isSelected) ?? validEntries[0];
    const altEntries: typeof validEntries = [];
    for (const entry of validEntries) {
      if (entry.opt.id === selectedEntry.opt.id) continue;
      const dupSelected = !arePathsVisuallyDistinct(entry.path, selectedEntry.path);
      const dupAlt = altEntries.some((a) => !arePathsVisuallyDistinct(entry.path, a.path));
      if (!dupSelected && !dupAlt) {
        altEntries.push(entry);
      }
    }

    const ordered = [...altEntries, selectedEntry];
    const isFlight = travelMode === 'FLIGHT';
    const casingColor = theme === 'dark' ? '#0B0D11' : '#FFFFFF';

    const created: google.maps.Polyline[] = [];
    for (const entry of ordered) {
      if (!isFlight) {
        const casing = new google.maps.Polyline({
          path: entry.path,
          geodesic: false,
          strokeColor: casingColor,
          strokeWeight: entry.isSelected ? 10 : 8,
          strokeOpacity: entry.isSelected ? 0.85 : 0.6,
          zIndex: entry.isSelected ? 21 : 11,
          clickable: false,
          map,
        });
        created.push(casing);
      }

      const polyline = new google.maps.Polyline(
        isFlight
          ? {
              path: entry.path,
              geodesic: false,
              strokeColor: entry.color,
              strokeOpacity: 0,
              zIndex: entry.isSelected ? 22 : 12,
              clickable: true,
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: entry.isSelected ? 0.98 : 0.72,
                    strokeWeight: entry.isSelected ? 3.5 : 2.8,
                    scale: 4,
                  },
                  offset: '0',
                  repeat: '16px',
                },
              ],
              map,
            }
          : {
              path: entry.path,
              geodesic: false,
              strokeColor: entry.color,
              strokeWeight: entry.isSelected ? 6.5 : 5,
              strokeOpacity: entry.isSelected ? 0.98 : 0.82,
              zIndex: entry.isSelected ? 22 : 12,
              clickable: true,
              map,
            },
      );
      polyline.addListener('click', () => {
        onSelectOptionRef.current?.(entry.opt.id);
      });
      created.push(polyline);
    }

    polylinesRef.current = created;

    return () => {
      created.forEach((p) => p.setMap(null));
    };
  }, [map, originKey, destKey, triggerId, routeOptions, selectedRouteOptionId, theme, travelMode]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

const TrackOverlay2D: React.FC<{
  track: RecordedTrack | null;
  playbackIndex: number | null;
  theme: 'dark' | 'light';
}> = ({track, playbackIndex, theme}) => {
  const map = useMap();
  const polylineRef = useRef<google.maps.Polyline | null>(null);

  const points: TrackPoint[] = track?.fullPoints?.length
    ? track.fullPoints
    : track?.sampledPoints ?? [];

  useEffect(() => {
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (!map || points.length < 2) return;

    const line = new google.maps.Polyline({
      path: points.map((p) => ({lat: p.lat, lng: p.lng})),
      strokeColor: theme === 'dark' ? '#F28B82' : '#B3261E',
      strokeOpacity: 0.94,
      strokeWeight: 4,
      map,
    });
    polylineRef.current = line;

    const bounds = new google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend({lat: p.lat, lng: p.lng}));
    map.fitBounds(bounds, {top: 80, right: 60, bottom: 80, left: 420});

    return () => {
      line.setMap(null);
      polylineRef.current = null;
    };
  }, [map, track?.id, points.length, theme]);

  const activePoint =
    playbackIndex !== null && points[playbackIndex] ? points[playbackIndex] : null;

  if (!activePoint) return null;

  return (
    <AdvancedMarker position={{lat: activePoint.lat, lng: activePoint.lng}} title="Position GPS">
      <div className="w-4 h-4 rounded-full bg-[var(--red)] border-2 border-[var(--bg)] shadow-[var(--shadow)]" />
    </AdvancedMarker>
  );
};

const MeasureOverlay2D: React.FC<{points: LatLngPoint[]; theme: 'dark' | 'light'}> = ({
  points,
  theme,
}) => {
  const map = useMap();
  const lineRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (lineRef.current) {
      lineRef.current.setMap(null);
      lineRef.current = null;
    }
    if (!map || points.length < 2) return;

    const line = new google.maps.Polyline({
      path: points,
      geodesic: true,
      strokeColor: theme === 'dark' ? '#A8C7FA' : '#0B57D0',
      strokeOpacity: 0.9,
      strokeWeight: 3,
      map,
    });
    lineRef.current = line;

    return () => {
      line.setMap(null);
      lineRef.current = null;
    };
  }, [map, points, theme]);

  return (
    <>
      {points.map((pt, idx) => (
        <AdvancedMarker key={`m-${idx}`} position={pt} title={`Point ${idx + 1}`}>
          <div className="w-3.5 h-3.5 rounded-full bg-[var(--surface)] border-[3px] border-[var(--blue)] shadow-[var(--shadow)]" />
        </AdvancedMarker>
      ))}
    </>
  );
};

const DAY_ROAD_CACHE_2D = new Map<string, LatLngPoint[]>();

async function solve2DRoadLeg(
  routesLib: google.maps.RoutesLibrary,
  from: LatLngPoint,
  to: LatLngPoint,
  mode: TravelMode,
  distKm: number,
): Promise<LatLngPoint[] | null> {
  const modes = getRouteFallbackModes(mode, distKm);
  let fallbackPts: LatLngPoint[] | null = null;
  for (const sdkMode of modes) {
    try {
      const {routes} = await routesLib.Route.computeRoutes({
        origin: {lat: from.lat, lng: from.lng},
        destination: {lat: to.lat, lng: to.lng},
        travelMode: sdkMode as google.maps.TravelModeString,
        polylineQuality: 'HIGH_QUALITY',
        fields: ['path', 'distanceMeters'],
      } as any);
      const primary = routes?.[0];
      const pts: LatLngPoint[] = (primary?.path ?? []).map((pt: any) => ({
        lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
        lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
      }));
      if (pts.length >= 2) {
        const distM = typeof primary?.distanceMeters === 'number' ? primary.distanceMeters : undefined;
        if (mode === 'WALKING' && sdkMode !== 'WALKING' && !isReasonableStreetDetour(distM, distKm)) {
          if (!fallbackPts) fallbackPts = pts;
          continue;
        }
        return pts;
      }
    } catch {
      // try next mode
    }
  }
  return fallbackPts;
}

const TripDayPolylinesOverlay2D: React.FC<{
  waypoints: Waypoint[];
  departureOrigin?: DepartureOrigin | null;
  activeTripId?: string | null;
  allTrips?: Trip[];
  activeDayFilter: number | 'all';
  theme: 'dark' | 'light';
}> = ({waypoints, departureOrigin = null, activeTripId = null, allTrips = [], activeDayFilter, theme}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const linesRef = useRef<google.maps.Polyline[]>([]);

  const daySpecs = useMemo(
    () => buildTripDayRouteSpecs(waypoints, {departureOrigin}),
    [waypoints, departureOrigin],
  );

  const specsKey = useMemo(
    () => daySpecs.map((d) => `${d.dayNum}:${d.legs.map((l) => l.key).join(',')}`).join('|'),
    [daySpecs],
  );

  useEffect(() => {
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
    if (!map || daySpecs.length === 0) return;

    let cancelled = false;
    const drawAll = async () => {
      const created: google.maps.Polyline[] = [];
      let routeCalls = 0;

      for (const spec of daySpecs) {
        if (cancelled) return;
        if (spec.legs.length === 0) continue;
        const isFocused = activeDayFilter === 'all' || activeDayFilter === spec.dayNum;
        const color = getTripDayColor(activeTripId, allTrips, spec.dayNum, theme);

        const mergedPath: LatLngPoint[] = [];
        for (const leg of spec.legs) {
          if (shouldUseFlightArc(leg.mode, leg.distanceKm)) {
            const arc = DAY_ROAD_CACHE_2D.get(leg.key) ?? generateFlightArc(leg.from, leg.to, 44);
            DAY_ROAD_CACHE_2D.set(leg.key, arc);
            const flightLine = new google.maps.Polyline({
              path: arc,
              geodesic: false,
              strokeColor: theme === 'dark' ? '#D7AEFB' : '#7627BB',
              strokeOpacity: 0,
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: isFocused ? 0.9 : 0.45,
                    strokeWeight: 3,
                    scale: 3.5,
                  },
                  offset: '0',
                  repeat: '14px',
                },
              ],
              zIndex: isFocused ? 6 : 3,
              map,
            });
            created.push(flightLine);
            continue;
          }

          let seg = DAY_ROAD_CACHE_2D.get(leg.key);
          if (!seg) {
            if (routesLib && leg.distanceKm >= 0.06 && routeCalls < 24) {
              routeCalls++;
              const solved = await solve2DRoadLeg(routesLib, leg.from, leg.to, leg.mode, leg.distanceKm);
              if (solved && solved.length >= 2) {
                seg = solved;
                DAY_ROAD_CACHE_2D.set(leg.key, seg);
              }
            }
          }
          if (!seg || seg.length < 2) {
            if (routesLib) continue;
            seg = [{lat: leg.from.lat, lng: leg.from.lng}, {lat: leg.to.lat, lng: leg.to.lng}];
          }
          if (mergedPath.length === 0) mergedPath.push(...seg);
          else mergedPath.push(...seg.slice(1));
        }

        if (cancelled || mergedPath.length < 2) continue;
        const outline = new google.maps.Polyline({
          path: mergedPath,
          geodesic: false,
          strokeColor: '#0F1012',
          strokeOpacity: isFocused ? 0.65 : 0.25,
          strokeWeight: isFocused ? 8 : 5,
          zIndex: isFocused ? 4 : 2,
          map,
        });
        const line = new google.maps.Polyline({
          path: mergedPath,
          geodesic: false,
          strokeColor: color,
          strokeOpacity: isFocused ? 0.95 : 0.45,
          strokeWeight: isFocused ? 5 : 3,
          zIndex: isFocused ? 5 : 3,
          map,
        });
        created.push(outline, line);
      }

      if (cancelled) {
        created.forEach((l) => l.setMap(null));
        return;
      }
      linesRef.current = created;
    };

    void drawAll();
    return () => {
      cancelled = true;
      linesRef.current.forEach((l) => l.setMap(null));
      linesRef.current = [];
    };
  }, [map, routesLib, specsKey, activeDayFilter, theme, activeTripId, allTrips]);

  return null;
};

const DepartureConnectionOverlay2D: React.FC<{
  departureOrigin: DepartureOrigin | null;
  waypoints: Waypoint[];
  hasActiveManualRoute: boolean;
  theme: 'dark' | 'light';
}> = ({departureOrigin, waypoints, hasActiveManualRoute, theme}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const linesRef = useRef<google.maps.Polyline[]>([]);

  const terminalLegs = useMemo(
    () => buildOutboundAndReturnLegs(waypoints, departureOrigin),
    [waypoints, departureOrigin],
  );

  const originLat = departureOrigin?.lat;
  const originLng = departureOrigin?.lng;
  const hasOriginCoords =
    typeof originLat === 'number' &&
    typeof originLng === 'number' &&
    Number.isFinite(originLat) &&
    Number.isFinite(originLng);

  useEffect(() => {
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
    if (!map || !hasOriginCoords) return;

    const terms = [terminalLegs.outbound, terminalLegs.returnLeg].filter(
      (t): t is NonNullable<typeof t> => Boolean(t && (t.isLongFlight || !hasActiveManualRoute)),
    );
    if (terms.length === 0) return;

    let cancelled = false;
    const drawTerminals = async () => {
      const created: google.maps.Polyline[] = [];
      for (const term of terms) {
        if (cancelled) return;
        let path: LatLngPoint[] | undefined = DAY_ROAD_CACHE_2D.get(term.cacheKey);
        if (!path) {
          if (term.isLongFlight) {
            path = buildElevated3DFlightPath(term.from, term.to, 64, {
              lateralOffsetFraction: term.id === 'outbound' ? 0.032 : -0.032,
            }).map((p) => ({lat: p.lat, lng: p.lng}));
            DAY_ROAD_CACHE_2D.set(term.cacheKey, path);
          } else if (routesLib) {
            const solved = await solve2DRoadLeg(routesLib, term.from, term.to, term.travelMode, term.distanceKm);
            if (solved && solved.length >= 2) {
              path = solved;
              DAY_ROAD_CACHE_2D.set(term.cacheKey, path);
            }
          }
        }
        if (cancelled || !path || path.length < 2) continue;

        const strokeColor = term.isLongFlight
          ? term.id === 'outbound'
            ? theme === 'dark'
              ? '#D7AEFB'
              : '#7627BB'
            : theme === 'dark'
              ? '#FDD663'
              : '#9A6700'
          : term.id === 'outbound'
            ? theme === 'dark'
              ? '#81C995'
              : '#137333'
            : theme === 'dark'
              ? '#FDD663'
              : '#B45309';

        const line = new google.maps.Polyline({
          path,
          geodesic: term.isLongFlight,
          strokeColor,
          strokeOpacity: term.isLongFlight ? 0 : 0.9,
          strokeWeight: term.isLongFlight ? 3 : 4.5,
          icons: term.isLongFlight
            ? [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 0.78,
                    strokeWeight: 2.5,
                    scale: 3.2,
                  },
                  offset: '0',
                  repeat: '14px',
                },
              ]
            : undefined,
          zIndex: 3,
          map,
        });
        created.push(line);
      }
      if (cancelled) {
        created.forEach((l) => l.setMap(null));
        return;
      }
      linesRef.current = created;
    };

    void drawTerminals();
    return () => {
      cancelled = true;
      linesRef.current.forEach((l) => l.setMap(null));
      linesRef.current = [];
    };
  }, [map, routesLib, hasOriginCoords, terminalLegs, hasActiveManualRoute, theme]);

  if (!hasOriginCoords || !departureOrigin) return null;

  const shortOrigin = departureOrigin.label.split(',')[0].trim();

  return (
    <AdvancedMarker
      position={{lat: originLat!, lng: originLng!}}
      title={`Point de départ : ${departureOrigin.label}`}
      zIndex={40}
    >
      <div
        data-testid="map-departure-marker"
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#137333] text-white border-2 border-[#0F1012] shadow-lg text-[11px] font-semibold whitespace-nowrap"
      >
        <MapPin className="w-3 h-3 shrink-0" />
        <span>Départ · {shortOrigin}</span>
      </div>
    </AdvancedMarker>
  );
};

const CircuitOverlay2D: React.FC<{
  points: CircuitMapPoint[];
  theme: 'dark' | 'light';
}> = ({points, theme}) => {
  const map = useMap();
  const lineRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (lineRef.current) {
      lineRef.current.setMap(null);
      lineRef.current = null;
    }
    if (!map || points.length < 2) return;

    const line = new google.maps.Polyline({
      path: points.map((p) => ({lat: p.lat, lng: p.lng})),
      geodesic: true,
      strokeColor: theme === 'dark' ? '#D7AEFB' : '#7627BB',
      strokeOpacity: 0,
      icons: [
        {
          icon: {
            path: 'M 0,-1 0,1',
            strokeOpacity: 0.92,
            strokeWeight: 3,
            scale: 3.5,
          },
          offset: '0',
          repeat: '13px',
        },
      ],
      zIndex: 30,
      map,
    });
    lineRef.current = line;

    return () => {
      line.setMap(null);
      lineRef.current = null;
    };
  }, [map, points, theme]);

  return (
    <>
      {points.map((pt, idx) => (
        <AdvancedMarker
          key={pt.id}
          position={{lat: pt.lat, lng: pt.lng}}
          title={`Étape ${idx + 1} : ${pt.label}`}
          zIndex={45}
        >
          <Pin
            background={theme === 'dark' ? '#D7AEFB' : '#7627BB'}
            glyphColor={theme === 'dark' ? '#0F1012' : '#FFFFFF'}
            borderColor={theme === 'dark' ? '#0F1012' : '#FFFFFF'}
            glyphText={String(idx + 1)}
          />
        </AdvancedMarker>
      ))}
    </>
  );
};

const MapCameraSync2D: React.FC<{center: LatLngPoint; zoom: number; leftInsetPx?: number}> = ({
  center,
  zoom,
  leftInsetPx = 0,
}) => {
  const map = useMap();
  const prevRef = useRef('');
  useEffect(() => {
    if (!map) return;
    const key = `${center.lat.toFixed(4)},${center.lng.toFixed(4)}:${zoom}`;
    if (prevRef.current === key) return;
    prevRef.current = key;
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const shifted =
      leftInsetPx > 24
        ? offsetCenterForLeftPanel(center, {
            leftInsetPx,
            viewportWidthPx: viewportW,
            zoom,
            headingDeg: 0,
          })
        : center;
    map.panTo(shifted);
    map.setZoom(zoom);
  }, [map, center.lat, center.lng, zoom, leftInsetPx]);
  return null;
};

export const MapCanvas: React.FC<MapCanvasProps> = ({
  theme,
  center,
  zoom,
  activeTripId = null,
  allTrips = [],
  tripMapPins = [],
  onSelectTripFromMap,
  userGpsPos = null,
  waypoints,
  highlightedWaypointId = null,
  activeDayFilter = 'all',
  selectedPlace,
  departureOrigin = null,
  routeOrigin,
  routeDestination,
  travelMode,
  routeTriggerId,
  routeOptions,
  selectedRouteOptionId = null,
  onSelectRouteOption,
  activeTrack,
  playbackIndex,
  drawerOpenDesktop,
  drawerWideDesktop = false,
  desktopLeftDockClass,
  leftInsetPx = 0,
  onSelectWaypoint,
  onRouteComputed,
  onRouteLoadingChange,
  onPlanTripFromPoint,
  onPlanCircuitFromPoints,
  onSetDepartureOrigin,
  onLocateDepartureGps,
  onRouteToPlace,
  onAskAiAboutPoint,
  animateRouteRequest = null,
}) => {
  const apiStatus = useApiLoadingStatus();
  const [webglSupported] = useState<boolean>(() => detectWebGL2Support());
  const [viewEngine, setViewEngine] = useState<ViewEngineMode>(() =>
    detectWebGL2Support() ? 'earth-hybrid' : 'maps-2d',
  );
  const [earthEverMounted, setEarthEverMounted] = useState<boolean>(() => detectWebGL2Support());
  const [maps2dEverMounted, setMaps2dEverMounted] = useState<boolean>(() => !detectWebGL2Support());
  const [map2dTypeId, setMap2dTypeId] = useState<'roadmap' | 'terrain'>('roadmap');
  const [earthFallbackNotice, setEarthFallbackNotice] = useState(false);

  const tracked3dRef = useRef(false);
  const tracked2dRef = useRef(false);

  useEffect(() => {
    if ((viewEngine === 'earth-hybrid' || viewEngine === 'earth-satellite') && !earthEverMounted) {
      setEarthEverMounted(true);
    }
    if (viewEngine === 'maps-2d' && !maps2dEverMounted) {
      setMaps2dEverMounted(true);
    }
  }, [viewEngine, earthEverMounted, maps2dEverMounted]);

  useEffect(() => {
    if (earthEverMounted && !tracked3dRef.current) {
      tracked3dRef.current = true;
      fetch('/api/budget/track', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({metric: 'maps_3d_load', units: 1}),
      }).catch(() => undefined);
    }
  }, [earthEverMounted]);

  useEffect(() => {
    if (maps2dEverMounted && !tracked2dRef.current) {
      tracked2dRef.current = true;
      fetch('/api/budget/track', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({metric: 'maps_2d_load', units: 1}),
      }).catch(() => undefined);
    }
  }, [maps2dEverMounted]);

  const [openWaypointId, setOpenWaypointId] = useState<string | null>(null);
  const [userPos, setUserPos] = useState<LatLngPoint | null>(null);
  const [cameraOverride, setCameraOverride] = useState<{center: LatLngPoint; zoom: number} | null>(
    null,
  );
  const [orbitTarget, setOrbitTarget] = useState<{lat: number; lng: number; id: number} | null>(null);

  const lastEarthCamRef = useRef<{center: LatLngPoint; range: number} | null>(null);

  const [droppedPin, setDroppedPin] = useState<LatLngPoint | null>(null);
  const [droppedPinPlaceId, setDroppedPinPlaceId] = useState<string | undefined>(undefined);
  const [droppedPinLabel, setDroppedPinLabel] = useState<string>('');
  const [droppedPinResolving, setDroppedPinResolving] = useState(false);

  const [measureMode, setMeasureMode] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<LatLngPoint[]>([]);

  const [circuitMode, setCircuitMode] = useState(false);
  const [circuitPoints, setCircuitPoints] = useState<CircuitMapPoint[]>([]);

  const is3DMode = viewEngine === 'earth-hybrid' || viewEngine === 'earth-satellite';

  // Open rich place card automatically whenever user picks a place from Google Maps Omnibox in 3D
  const prevSelectedKeyRef = useRef<string>('');
  useEffect(() => {
    const key = selectedPlace
      ? `${selectedPlace.placeId || selectedPlace.label}:${selectedPlace.lat ?? ''}`
      : '';
    if (key && key !== prevSelectedKeyRef.current) {
      prevSelectedKeyRef.current = key;
      setDroppedPin(null);
      setOpenWaypointId('__selected__');
    } else if (!key) {
      prevSelectedKeyRef.current = '';
    }
  }, [selectedPlace]);

  const addPointToCircuit = useCallback((pt: LatLngPoint, knownLabel?: string) => {
    const id = `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const provisional =
      knownLabel?.trim() || `Point (${pt.lat.toFixed(3)}, ${pt.lng.toFixed(3)})`;
    setCircuitPoints((prev) => [...prev, {id, label: provisional, lat: pt.lat, lng: pt.lng}]);
    if (!knownLabel?.trim()) {
      void (async () => {
        try {
          const res = await fetch('/api/maps/reverse-geocode', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({lat: pt.lat, lng: pt.lng}),
          });
          const data = (await res.json()) as {label?: string};
          if (data?.label) {
            setCircuitPoints((prev) =>
              prev.map((item) => (item.id === id ? {...item, label: data.label!} : item)),
            );
          }
        } catch {
          // Keep coordinates label
        }
      })();
    }
  }, []);

  const circuitTotalKm = useMemo(() => {
    let sum = 0;
    for (let i = 1; i < circuitPoints.length; i++) {
      sum += haversineKm(circuitPoints[i - 1], circuitPoints[i]);
    }
    return sum;
  }, [circuitPoints]);

  // Reverse-geocode clicked map point so the card always shows a real place name
  useEffect(() => {
    if (!droppedPin) {
      setDroppedPinLabel('');
      setDroppedPinResolving(false);
      return;
    }
    let cancelled = false;
    setDroppedPinResolving(true);
    setDroppedPinLabel('');
    void (async () => {
      try {
        const res = await fetch('/api/maps/reverse-geocode', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({lat: droppedPin.lat, lng: droppedPin.lng}),
        });
        const data = (await res.json()) as {label?: string};
        if (!cancelled) {
          setDroppedPinLabel((prev) =>
            prev
              ? prev
              : data?.label || `Lieu (${droppedPin.lat.toFixed(4)}, ${droppedPin.lng.toFixed(4)})`,
          );
        }
      } catch {
        if (!cancelled) {
          setDroppedPinLabel((prev) =>
            prev ? prev : `Lieu (${droppedPin.lat.toFixed(4)}, ${droppedPin.lng.toFixed(4)})`,
          );
        }
      } finally {
        if (!cancelled) setDroppedPinResolving(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [droppedPin]);

  const measuredKm = useMemo(() => {
    let sum = 0;
    for (let i = 1; i < measurePoints.length; i++) {
      sum += haversineKm(measurePoints[i - 1], measurePoints[i]);
    }
    return sum;
  }, [measurePoints]);

  const handleLocateMe = () => {
    onLocateDepartureGps?.();
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt = {lat: pos.coords.latitude, lng: pos.coords.longitude};
        setUserPos(pt);
        setCameraOverride({center: pt, zoom: 13});
      },
      () => {},
      {enableHighAccuracy: true, timeout: 8000},
    );
  };

  const handleMapPointClick = useCallback(
    (pt: LatLngPoint, placeId?: string) => {
      if (measureMode) {
        setMeasurePoints((prev) => [...prev, pt]);
      } else if (circuitMode) {
        addPointToCircuit(pt);
      } else {
        setOpenWaypointId(null);
        setDroppedPinPlaceId(placeId);
        setDroppedPin(pt);
      }
    },
    [measureMode, circuitMode, addPointToCircuit],
  );

  const handleSwitchEngine = (next: ViewEngineMode) => {
    if (next === 'maps-2d' && lastEarthCamRef.current) {
      setCameraOverride({
        center: lastEarthCamRef.current.center,
        zoom: rangeMetersToZoom(lastEarthCamRef.current.range, lastEarthCamRef.current.center.lat),
      });
    }
    setEarthFallbackNotice(false);
    setViewEngine(next);
  };

  const handleTriggerOrbit = (lat: number, lng: number) => {
    if (!is3DMode && webglSupported) {
      setViewEngine('earth-hybrid');
    }
    setOrbitTarget({lat, lng, id: Date.now()});
  };

  const activeCamera = cameraOverride ?? {center, zoom};
  const openWaypoint = useMemo(
    () => (openWaypointId && openWaypointId !== '__selected__' ? waypoints.find((w) => w.id === openWaypointId) ?? null : null),
    [openWaypointId, waypoints],
  );

  const hasMapsKey = Boolean(
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
  );
  const apiFailed =
    !hasMapsKey ||
    apiStatus === APILoadingStatus.FAILED ||
    apiStatus === APILoadingStatus.AUTH_FAILURE;
  const apiReady = hasMapsKey && apiStatus === APILoadingStatus.LOADED;

  return (
    <div className="relative w-full h-full bg-[var(--bg)]" data-testid="map-canvas">
      {/* Primary Engine: Full Google Earth 3D Photorealistic Globe (kept mounted once loaded to avoid extra 3D map loads) */}
      {earthEverMounted && apiReady && (
        <div className={is3DMode ? 'w-full h-full' : 'hidden'}>
          <MapErrorBoundary
            label="Google Earth 3D indisponible"
            leftInsetPx={leftInsetPx}
            onFallback={() => {
              setEarthFallbackNotice(true);
              setViewEngine('maps-2d');
            }}
          >
          <Earth3DView
            theme={theme}
            earthStyle={viewEngine === 'earth-satellite' ? 'satellite' : 'hybrid'}
            center={activeCamera.center}
            zoom={activeCamera.zoom}
            activeTripId={activeTripId}
            allTrips={allTrips}
            tripMapPins={tripMapPins}
            onSelectTripFromMap={onSelectTripFromMap}
            waypoints={waypoints}
            highlightedWaypointId={highlightedWaypointId}
            openWaypointId={openWaypointId}
            activeDayFilter={activeDayFilter}
            selectedPlace={selectedPlace}
            departureOrigin={departureOrigin}
            routeOrigin={routeOrigin}
            routeDestination={routeDestination}
            travelMode={travelMode}
            routeTriggerId={routeTriggerId}
            routeOptions={routeOptions}
            selectedRouteOptionId={selectedRouteOptionId}
            activeTrack={activeTrack}
            playbackIndex={playbackIndex}
            userPos={userPos ?? userGpsPos}
            droppedPin={droppedPin}
            measureMode={measureMode}
            measurePoints={measurePoints}
            circuitMode={circuitMode}
            circuitPoints={circuitPoints}
            orbitTarget={orbitTarget}
            animateRouteRequest={animateRouteRequest}
            leftInsetPx={leftInsetPx}
            onMapPointClick={handleMapPointClick}
            onSelectWaypointPin={(wpId) => {
              setDroppedPin(null);
              setOpenWaypointId(wpId);
              onSelectWaypoint?.(wpId);
            }}
            onSelectSearchedPlacePin={() => {
              setDroppedPin(null);
              setOpenWaypointId('__selected__');
            }}
            onSelectTripRoute={() => {
              if (activeTripId) onSelectTripFromMap?.(activeTripId);
            }}
            onRouteComputed={onRouteComputed}
            onRouteLoadingChange={onRouteLoadingChange}
            onCameraSnapshot={(snap) => {
              lastEarthCamRef.current = {center: snap.center, range: snap.range};
            }}
            onErrorFallback={() => {
              setEarthFallbackNotice(true);
              setViewEngine('maps-2d');
            }}
          />
          </MapErrorBoundary>
        </div>
      )}

      {/* Optional 2D Google Maps Engine (mounted lazily only if user switches to 2D or WebGL2 fallback) */}
      {!is3DMode && apiReady && (
        <MapErrorBoundary label="Google Maps 2D indisponible" leftInsetPx={leftInsetPx}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
          defaultCenter={activeCamera.center}
          defaultZoom={activeCamera.zoom}
          mapTypeId={map2dTypeId}
          gestureHandling="greedy"
          disableDefaultUI={false}
          mapTypeControl={false}
          streetViewControl={true}
          fullscreenControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          className="w-full h-full"
          onClick={(e) => {
            const latLng = e.detail?.latLng;
            if (!latLng) return;
            handleMapPointClick(
              {lat: latLng.lat, lng: latLng.lng},
              typeof e.detail?.placeId === 'string' ? e.detail.placeId : undefined,
            );
          }}
        >
          <MapCameraSync2D
            center={activeCamera.center}
            zoom={activeCamera.zoom}
            leftInsetPx={leftInsetPx}
          />

          <RouteOverlay2D
            theme={theme}
            origin={routeOrigin}
            destination={routeDestination}
            travelMode={travelMode}
            triggerId={routeTriggerId}
            routeOptions={routeOptions}
            selectedRouteOptionId={selectedRouteOptionId}
            onSelectRouteOption={onSelectRouteOption}
            leftInsetPx={leftInsetPx}
            onComputed={onRouteComputed}
            onLoading={onRouteLoadingChange}
          />

          <DepartureConnectionOverlay2D
            departureOrigin={departureOrigin}
            waypoints={waypoints}
            hasActiveManualRoute={Boolean(routeOrigin && routeDestination && routeTriggerId > 0)}
            theme={theme}
          />

          <TripDayPolylinesOverlay2D
            waypoints={waypoints}
            departureOrigin={departureOrigin}
            activeTripId={activeTripId}
            allTrips={allTrips}
            activeDayFilter={activeDayFilter}
            theme={theme}
          />

          <TrackOverlay2D track={activeTrack} playbackIndex={playbackIndex} theme={theme} />
          <MeasureOverlay2D points={measurePoints} theme={theme} />
          <CircuitOverlay2D points={circuitPoints} theme={theme} />

          {(userPos ?? userGpsPos) && (
            <AdvancedMarker position={(userPos ?? userGpsPos)!} title="Votre position">
              <div className="w-4 h-4 rounded-full bg-[var(--blue-solid)] border-2 border-[var(--bg)] shadow-[var(--shadow)]" />
            </AdvancedMarker>
          )}

          {/* Clickable Trip Pins for ALL user trips (click opens that trip's page) */}
          {tripMapPins.map((pin) => {
            if (pin.isActive && waypoints.length > 0) return null;
            return (
              <AdvancedMarker
                key={`trip-pin-2d-${pin.trip.id}`}
                position={pin.position}
                title={`Ouvrir le voyage : ${pin.trip.title}`}
                zIndex={35}
                onClick={() => onSelectTripFromMap?.(pin.trip.id)}
              >
                <button
                  type="button"
                  data-testid={`map-trip-pin-${pin.trip.id}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold text-[#0F1012] border-2 border-white shadow-lg whitespace-nowrap g-tap"
                  style={{backgroundColor: pin.color}}
                >
                  <span className="truncate max-w-[140px]">{pin.trip.title}</span>
                </button>
              </AdvancedMarker>
            );
          })}

          {droppedPin && !measureMode && (
            <AdvancedMarker position={droppedPin} title="Repère posé">
              <Pin
                background={theme === 'dark' ? '#F28B82' : '#B3261E'}
                glyphColor={theme === 'dark' ? '#0F1012' : '#FFFFFF'}
                borderColor={theme === 'dark' ? '#0F1012' : '#FFFFFF'}
              />
            </AdvancedMarker>
          )}

          {selectedPlace &&
            typeof selectedPlace.lat === 'number' &&
            typeof selectedPlace.lng === 'number' && (
              <AdvancedMarker
                position={{lat: selectedPlace.lat, lng: selectedPlace.lng}}
                title={selectedPlace.label}
                onClick={() => setOpenWaypointId('__selected__')}
              >
                <Pin
                  background={theme === 'dark' ? '#8AB4F8' : '#0B57D0'}
                  glyphColor={theme === 'dark' ? '#0F1012' : '#FFFFFF'}
                  borderColor={theme === 'dark' ? '#0F1012' : '#FFFFFF'}
                />
              </AdvancedMarker>
            )}

          {openWaypointId === '__selected__' &&
            selectedPlace &&
            typeof selectedPlace.lat === 'number' &&
            typeof selectedPlace.lng === 'number' && (
              <InfoWindow
                position={{lat: selectedPlace.lat, lng: selectedPlace.lng}}
                onCloseClick={() => setOpenWaypointId(null)}
              >
                <div className="p-1 w-[252px] space-y-2 text-[var(--tx)]">
                  <p className="text-[13px] font-semibold line-clamp-2">{selectedPlace.label}</p>
                  <EnrichedPlaceHeader
                    cacheKey={`sel:${selectedPlace.placeId || selectedPlace.label}:${selectedPlace.lat.toFixed(4)}`}
                    label={selectedPlace.label}
                    lat={selectedPlace.lat}
                    lng={selectedPlace.lng}
                    placeId={selectedPlace.placeId}
                  />
                  {departureOrigin?.label && (
                    <p className="text-[10px] text-[var(--tx-3)] truncate">
                      Départ : {departureOrigin.label}
                    </p>
                  )}
                  <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                    <button
                      type="button"
                      data-testid="selected-place-plan-trip-btn"
                      onClick={() => {
                        onPlanTripFromPoint(selectedPlace);
                        setOpenWaypointId(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap whitespace-nowrap"
                    >
                      <SpectralSparkleIcon className="w-3.5 h-3.5" />
                      Planifier un voyage ici
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSetDepartureOrigin({
                          label: selectedPlace.label,
                          lat: selectedPlace.lat,
                          lng: selectedPlace.lng,
                          source: 'map',
                        });
                        setOpenWaypointId(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[var(--tx)] bg-[var(--surface-2)] rounded-full g-tap whitespace-nowrap"
                    >
                      <MapPin className="w-3 h-3 text-[var(--green)]" />
                      Départ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onRouteToPlace(selectedPlace);
                        setOpenWaypointId(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[var(--tx)] bg-[var(--surface-2)] rounded-full g-tap whitespace-nowrap"
                    >
                      <Navigation className="w-3 h-3" />
                      Itinéraire
                    </button>
                  </div>
                </div>
              </InfoWindow>
            )}

          {buildSpreadWaypointMarkers(waypoints).map((item) => {
            const wp = item.waypoint;
            const isHighlighted = highlightedWaypointId === wp.id || openWaypointId === wp.id;
            const isDayDimmed =
              activeDayFilter !== 'all' && wp.dayNumber !== activeDayFilter && !isHighlighted;
            const pinBg = item.isFlight
              ? theme === 'dark'
                ? '#D7AEFB'
                : '#7627BB'
              : getTripDayColor(activeTripId, allTrips, wp.dayNumber, theme);
            const tripBorder = getTripPrimaryColor(activeTripId, allTrips, theme);

            return (
              <React.Fragment key={wp.id}>
                <AdvancedMarker
                  position={{lat: item.lat, lng: item.lng}}
                  title={`J${wp.dayNumber}.${item.stepNumberInDay}${wp.startTime ? ` · ${wp.startTime}` : ''} — ${wp.name}`}
                  zIndex={isHighlighted ? 50 : item.isLodging || item.isFlight ? 25 : isDayDimmed ? 1 : 10 + item.stepNumberInDay}
                  onClick={() => {
                    setOpenWaypointId(wp.id);
                    onSelectWaypoint?.(wp.id);
                  }}
                >
                  <Pin
                    scale={
                      isHighlighted
                        ? 1.24
                        : isDayDimmed
                          ? 0.8
                          : item.isLodging || item.isFlight
                            ? 1.12
                            : 1
                    }
                    background={pinBg}
                    glyphColor={theme === 'dark' ? '#0F1012' : '#FFFFFF'}
                    borderColor={isHighlighted ? '#FFFFFF' : tripBorder}
                    glyphText={item.glyphText}
                  />
                </AdvancedMarker>
                {openWaypointId === wp.id && (
                  <InfoWindow
                    position={{lat: item.lat, lng: item.lng}}
                    onCloseClick={() => {
                      setOpenWaypointId(null);
                      onSelectWaypoint?.(null);
                    }}
                  >
                    <div className="p-1 w-[248px] space-y-2 text-[var(--tx)]">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[13px] font-semibold line-clamp-2 leading-snug">
                          {wp.name}
                        </p>
                        {wp.startTime && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[10px] font-semibold tabular-nums shrink-0">
                            <Clock className="w-2.5 h-2.5" />
                            {wp.startTime}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--tx-3)] tabular-nums">
                        Jour {wp.dayNumber} · {wp.travelMode}
                      </p>
                      <EnrichedPlaceHeader
                        cacheKey={`wp:${wp.id}:${wp.placeId || wp.name}`}
                        label={wp.name}
                        lat={wp.lat}
                        lng={wp.lng}
                        placeId={wp.placeId}
                      />
                      {wp.notes && (
                        <p className="text-[11px] text-[var(--tx-2)] line-clamp-2">{wp.notes}</p>
                      )}
                      <div className="flex items-center gap-2 pt-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            onRouteToPlace({label: wp.name, lat: wp.lat, lng: wp.lng});
                            setOpenWaypointId(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap"
                        >
                          <Navigation className="w-3 h-3" />
                          Y aller
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onAskAiAboutPoint({lat: wp.lat, lng: wp.lng}, wp.name);
                            setOpenWaypointId(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[var(--purple-bg)] text-[var(--purple)] rounded-full g-tap"
                        >
                          <SpectralSparkleIcon className="w-3 h-3" />
                          Explorer IA
                        </button>
                      </div>
                    </div>
                  </InfoWindow>
                )}
              </React.Fragment>
            );
          })}
        </GoogleMap>
        </MapErrorBoundary>
      )}

      {/* API Error Recovery Overlay (never leaves user with a silent blank canvas) */}
      {apiFailed && (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-[var(--bg)]"
          style={{paddingLeft: leftInsetPx > 0 ? `${leftInsetPx + 24}px` : undefined}}
        >
          <div className="max-w-sm w-full hp-card shadow-[var(--shadow)] p-5 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-[var(--red-bg)] text-[var(--red)] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="font-head text-[16px] font-bold text-[var(--tx)]">
              Chargement de la carte interrompu
            </h3>
            <p className="text-[13px] text-[var(--tx-2)] leading-relaxed">
              Vérifiez votre connexion ou l’accès Google Maps Platform puis relancez l’affichage 3D.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[13px] font-semibold g-tap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recharger la carte
            </button>
          </div>
        </div>
      )}

      {/* Subtle WebGL fallback toast notice when 3D had to switch to 2D */}
      {earthFallbackNotice && !apiFailed && (
        <div className="absolute top-[64px] left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border-hi)] shadow-[var(--shadow)] text-[12px] text-[var(--tx-2)]">
          <span>Affichage basculé en Google Maps 2D (WebGL 3D indisponible).</span>
          <button
            type="button"
            onClick={() => setEarthFallbackNotice(false)}
            aria-label="Fermer"
            className="text-[var(--tx-3)] hover:text-[var(--tx)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 3D Mode Rich Google Maps Waypoint Card */}
      {is3DMode && openWaypoint && !measureMode && !circuitMode && (
        <div
          data-testid="earth-3d-waypoint-card"
          className="absolute bottom-[136px] min-[760px]:bottom-20 left-1/2 -translate-x-1/2 z-30 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-hi)] rounded-[20px] shadow-[var(--shadow)] px-4 py-3 space-y-2.5 w-[92vw] max-w-[400px] max-h-[56vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-[13.5px] font-semibold text-[var(--tx)] line-clamp-2 leading-snug">
                  {openWaypoint.name}
                </p>
                {openWaypoint.startTime && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[10px] font-semibold tabular-nums shrink-0">
                    <Clock className="w-2.5 h-2.5" />
                    {openWaypoint.startTime}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--tx-3)] tabular-nums mt-0.5">
                Jour {openWaypoint.dayNumber} · {openWaypoint.travelMode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpenWaypointId(null);
                onSelectWaypoint?.(null);
              }}
              aria-label="Fermer la fiche étape"
              className="p-1 text-[var(--tx-3)] hover:text-[var(--tx)] g-tap shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <EnrichedPlaceHeader
            cacheKey={`wp:${openWaypoint.id}:${openWaypoint.placeId || openWaypoint.name}`}
            label={openWaypoint.name}
            lat={openWaypoint.lat}
            lng={openWaypoint.lng}
            placeId={openWaypoint.placeId}
          />

          {openWaypoint.notes && (
            <p className="text-[11.5px] text-[var(--tx-2)] leading-snug">{openWaypoint.notes}</p>
          )}

          <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                onRouteToPlace({
                  label: openWaypoint.name,
                  lat: openWaypoint.lat,
                  lng: openWaypoint.lng,
                });
                setOpenWaypointId(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap"
            >
              <Navigation className="w-3 h-3" />
              Y aller
            </button>
            <button
              type="button"
              onClick={() => handleTriggerOrbit(openWaypoint.lat, openWaypoint.lng)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium bg-[var(--surface-2)] text-[var(--tx)] border border-[var(--border)] hover:border-[var(--border-hi)] rounded-full g-tap"
            >
              <Orbit className="w-3 h-3 text-[var(--blue)]" />
              Survol 360°
            </button>
            <button
              type="button"
              onClick={() => {
                onAskAiAboutPoint({lat: openWaypoint.lat, lng: openWaypoint.lng}, openWaypoint.name);
                setOpenWaypointId(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold bg-[var(--purple-bg)] text-[var(--purple)] rounded-full g-tap"
            >
              <SpectralSparkleIcon className="w-3 h-3" />
              Explorer IA
            </button>
            <a
              href={buildGoogleMapsPlaceUrl({
                name: openWaypoint.name,
                lat: openWaypoint.lat,
                lng: openWaypoint.lng,
                placeId: openWaypoint.placeId,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium bg-[var(--surface-2)] text-[var(--tx)] border border-[var(--border)] hover:border-[var(--border-hi)] rounded-full g-tap"
            >
              <ExternalLink className="w-3 h-3 text-[var(--blue)]" />
              Google Maps
            </a>
          </div>
        </div>
      )}

      {/* 3D Mode Rich Google Maps Selected Search Place Card */}
      {is3DMode &&
        openWaypointId === '__selected__' &&
        selectedPlace &&
        typeof selectedPlace.lat === 'number' &&
        typeof selectedPlace.lng === 'number' &&
        !measureMode &&
        !circuitMode && (
          <div
            data-testid="earth-3d-selected-card"
            className={`absolute bottom-[136px] min-[760px]:bottom-20 z-30 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-hi)] rounded-[20px] shadow-[var(--shadow)] px-4 py-3 space-y-2.5 w-[92vw] max-w-[420px] max-h-[58vh] overflow-y-auto ${
              drawerOpenDesktop
                ? 'left-1/2 -translate-x-1/2 min-[760px]:left-auto min-[760px]:translate-x-0 min-[760px]:right-16'
                : 'left-1/2 -translate-x-1/2'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-[var(--tx)] line-clamp-2">
                  {selectedPlace.label}
                </p>
                {departureOrigin?.label && (
                  <p className="text-[10.5px] text-[var(--tx-3)] truncate mt-0.5">
                    Départ : {departureOrigin.label}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpenWaypointId(null)}
                aria-label="Fermer la fiche lieu"
                className="p-1 text-[var(--tx-3)] hover:text-[var(--tx)] g-tap shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <EnrichedPlaceHeader
              cacheKey={`sel:${selectedPlace.placeId || selectedPlace.label}:${selectedPlace.lat.toFixed(4)}`}
              label={selectedPlace.label}
              lat={selectedPlace.lat}
              lng={selectedPlace.lng}
              placeId={selectedPlace.placeId}
            />

            {departureOrigin &&
              typeof departureOrigin.lat === 'number' &&
              typeof departureOrigin.lng === 'number' && (
                <DoorToDoorCard
                  originLabel={departureOrigin.label}
                  originLat={departureOrigin.lat}
                  originLng={departureOrigin.lng}
                  destinationLabel={selectedPlace.label}
                  destinationLat={selectedPlace.lat}
                  destinationLng={selectedPlace.lng}
                  compact
                />
              )}

            <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
              <button
                type="button"
                data-testid="selected-place-plan-trip-btn"
                onClick={() => {
                  onPlanTripFromPoint(selectedPlace);
                  setOpenWaypointId(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap whitespace-nowrap"
              >
                <SpectralSparkleIcon className="w-3.5 h-3.5" />
                Planifier un voyage ici
              </button>
              <button
                type="button"
                onClick={() => handleTriggerOrbit(selectedPlace.lat!, selectedPlace.lng!)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--tx)] bg-[var(--surface-2)] border border-[var(--border)] rounded-full g-tap whitespace-nowrap"
              >
                <Orbit className="w-3 h-3 text-[var(--blue)]" />
                Survol 360°
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetDepartureOrigin({
                    label: selectedPlace.label,
                    lat: selectedPlace.lat,
                    lng: selectedPlace.lng,
                    source: 'map',
                  });
                  setOpenWaypointId(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--tx)] bg-[var(--surface-2)] border border-[var(--border)] rounded-full g-tap whitespace-nowrap"
              >
                <MapPin className="w-3 h-3 text-[var(--green)]" />
                Départ
              </button>
              <button
                type="button"
                onClick={() => {
                  onRouteToPlace(selectedPlace);
                  setOpenWaypointId(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--tx)] bg-[var(--surface-2)] border border-[var(--border)] rounded-full g-tap whitespace-nowrap"
              >
                <Navigation className="w-3 h-3" />
                Itinéraire
              </button>
            </div>
          </div>
        )}

      {/* Floating Bottom-Left Google Earth 3D / Satellite / Maps 2D Switcher + Circuit + Ruler + Locate Dock */}
      <div
        className={`absolute bottom-[82px] min-[760px]:bottom-7 right-3 min-[760px]:right-16 z-20 flex items-center gap-1.5 sm:gap-2 flex-wrap transition-all pointer-events-auto ${
          desktopLeftDockClass
            ? desktopLeftDockClass
            : !drawerOpenDesktop
              ? 'left-3 min-[760px]:left-[76px]'
              : drawerWideDesktop
                ? 'left-3 min-[760px]:left-[476px]'
                : 'left-3 min-[760px]:left-[412px]'
        }`}
      >
        <div
          className="bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border)] rounded-[20px] shadow-[var(--shadow)] p-1 flex items-center gap-0.5 shrink-0"
          role="group"
          aria-label="Mode de carte"
        >
          <button
            type="button"
            data-testid="map-mode-earth-3d"
            disabled={!webglSupported}
            onClick={() => handleSwitchEngine('earth-hybrid')}
            aria-pressed={viewEngine === 'earth-hybrid'}
            title={
              webglSupported
                ? 'Google Earth 3D photoréaliste avec lieux et routes Google Maps'
                : 'WebGL2 requis pour la vue 3D'
            }
            className={`px-2 sm:px-3 py-1.5 text-[12px] font-semibold rounded-[12px] whitespace-nowrap flex items-center gap-1.5 g-tap g-focus disabled:opacity-45 ${
              viewEngine === 'earth-hybrid'
                ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                : 'text-[var(--tx-2)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
            }`}
          >
            <Globe2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Earth 3D</span>
            <span className="sm:hidden">3D</span>
          </button>

          <button
            type="button"
            data-testid="map-mode-satellite-3d"
            disabled={!webglSupported}
            onClick={() => handleSwitchEngine('earth-satellite')}
            aria-pressed={viewEngine === 'earth-satellite'}
            title="Vue 3D satellite pure sans étiquettes"
            className={`px-2 sm:px-3 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap flex items-center gap-1.5 g-tap g-focus disabled:opacity-45 ${
              viewEngine === 'earth-satellite'
                ? 'bg-[var(--green-bg)] text-[var(--green)]'
                : 'text-[var(--tx-2)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Satellite 3D</span>
            <span className="sm:hidden">Sat</span>
          </button>

          <button
            type="button"
            data-testid="map-mode-2d"
            onClick={() => handleSwitchEngine('maps-2d')}
            aria-pressed={viewEngine === 'maps-2d'}
            title="Google Maps 2D classique avec Street View"
            className={`px-2 sm:px-3 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap flex items-center gap-1.5 g-tap g-focus ${
              viewEngine === 'maps-2d'
                ? 'bg-[var(--surface-3)] text-[var(--tx)]'
                : 'text-[var(--tx-2)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Maps 2D</span>
            <span className="sm:hidden">2D</span>
          </button>
        </div>

        {/* Contextual 2D Relief toggle only when in 2D mode */}
        {viewEngine === 'maps-2d' && (
          <button
            type="button"
            onClick={() => setMap2dTypeId((v) => (v === 'roadmap' ? 'terrain' : 'roadmap'))}
            aria-pressed={map2dTypeId === 'terrain'}
            title="Basculer Plan / Relief topographique 2D"
            className={`h-9 px-2.5 rounded-[20px] border shadow-[var(--shadow)] text-[12px] font-medium inline-flex items-center gap-1 whitespace-nowrap g-tap g-focus ${
              map2dTypeId === 'terrain'
                ? 'bg-[var(--green-bg)] text-[var(--green)] border-[var(--green)]/35'
                : 'bg-[var(--surface)] text-[var(--tx-2)] border-[var(--border)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
            }`}
          >
            <Mountain className="w-3.5 h-3.5" />
            <span>Relief</span>
          </button>
        )}

        <button
          type="button"
          data-testid="map-circuit-mode-btn"
          onClick={() => {
            setCircuitMode((v) => {
              if (v) setCircuitPoints([]);
              return !v;
            });
            setMeasureMode(false);
            setMeasurePoints([]);
            setDroppedPin(null);
            setOpenWaypointId(null);
          }}
          aria-pressed={circuitMode}
          title="Sélectionner plusieurs points sur la carte pour un circuit IA"
          className={`h-9 px-2.5 sm:px-3 rounded-[20px] border shadow-[var(--shadow)] text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap g-tap g-focus ${
            circuitMode
              ? 'bg-[var(--purple)] text-[#0F1012] border-transparent font-semibold'
              : 'bg-[var(--surface)]/92 backdrop-blur-md text-[var(--tx-2)] border-[var(--border)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
          }`}
        >
          <Route className="w-3.5 h-3.5" />
          <span>Circuit</span>
          {circuitPoints.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-black/20 text-[10px] font-bold tabular-nums">
              {circuitPoints.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setMeasureMode((v) => {
              if (v) setMeasurePoints([]);
              return !v;
            });
            setCircuitMode(false);
            setCircuitPoints([]);
            setDroppedPin(null);
            setOpenWaypointId(null);
          }}
          aria-pressed={measureMode}
          title="Mesurer une distance directe"
          className={`h-9 px-2.5 sm:px-3 rounded-[20px] border shadow-[var(--shadow)] text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap g-tap g-focus ${
            measureMode
              ? 'bg-[var(--blue-solid)] text-[var(--on-blue)] border-transparent'
              : 'bg-[var(--surface)]/92 backdrop-blur-md text-[var(--tx-2)] border-[var(--border)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
          }`}
        >
          <Ruler className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Mesurer</span>
        </button>

        <button
          type="button"
          onClick={handleLocateMe}
          aria-label="Centrer sur ma position GPS"
          title="Ma position GPS"
          className="w-9 h-9 bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border)] rounded-[20px] shadow-[var(--shadow)] flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--blue)] hover:bg-[var(--surface-2)] g-tap g-focus shrink-0"
        >
          <Crosshair className="w-4 h-4" />
        </button>
      </div>

      {/* Multi-Point Circuit Queue Card */}
      {circuitMode && (
        <div
          data-testid="map-circuit-card"
          className="absolute bottom-[136px] min-[760px]:bottom-20 left-1/2 -translate-x-1/2 z-30 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--purple)]/45 rounded-[20px] shadow-[var(--shadow)] px-4 py-3 space-y-2.5 w-[92vw] max-w-[520px]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--tx)] flex items-center gap-1.5">
                <Route className="w-4 h-4 text-[var(--purple)] shrink-0" />
                <span>Circuit multi-points sur la carte</span>
              </p>
              <p className="text-[11px] text-[var(--tx-3)] tabular-nums mt-0.5">
                {circuitPoints.length === 0
                  ? 'Cliquez sur plusieurs endroits de la carte dans l’ordre souhaité'
                  : `${circuitPoints.length} étape${circuitPoints.length > 1 ? 's' : ''}${
                      circuitTotalKm > 0.5 ? ` · ~${Math.round(circuitTotalKm)} km` : ''
                    }${departureOrigin?.label ? ` · Départ : ${departureOrigin.label.split(',')[0]}` : ''}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCircuitMode(false);
                setCircuitPoints([]);
              }}
              aria-label="Fermer le mode circuit"
              className="p-1 text-[var(--tx-3)] hover:text-[var(--tx)] g-tap shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {circuitPoints.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap max-h-24 overflow-y-auto">
              {circuitPoints.map((pt, idx) => (
                <span
                  key={pt.id}
                  data-testid={`circuit-point-chip-${idx + 1}`}
                  className="inline-flex items-center gap-1 pl-1.5 pr-1 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[11px] text-[var(--tx)] max-w-[200px]"
                >
                  <span className="w-4 h-4 rounded-full bg-[var(--purple)] text-[#0F1012] text-[10px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="truncate">{pt.label.split(',')[0]}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setCircuitPoints((prev) => prev.filter((item) => item.id !== pt.id))
                    }
                    aria-label={`Retirer ${pt.label}`}
                    className="p-0.5 text-[var(--tx-3)] hover:text-[var(--red)] shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
            {circuitPoints.length > 0 ? (
              <button
                type="button"
                onClick={() => setCircuitPoints([])}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--tx-3)] hover:text-[var(--tx)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Effacer
              </button>
            ) : (
              <span className="text-[11px] text-[var(--tx-3)]">Minimum 2 points recommandés</span>
            )}
            <button
              type="button"
              data-testid="map-plan-circuit-btn"
              disabled={circuitPoints.length < 2}
              onClick={() => {
                if (circuitPoints.length >= 2) {
                  onPlanCircuitFromPoints?.(circuitPoints);
                  setCircuitMode(false);
                  setCircuitPoints([]);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[var(--blue-solid)] text-[var(--on-blue)] disabled:opacity-45 disabled:cursor-not-allowed text-[12px] font-semibold rounded-full g-tap g-focus whitespace-nowrap"
            >
              <SpectralSparkleIcon className="w-3.5 h-3.5" />
              Planifier ce circuit avec l’IA
            </button>
          </div>
        </div>
      )}

      {/* Live Distance Measurement Card */}
      {measureMode && (
        <div className="absolute bottom-[134px] md:bottom-20 left-1/2 -translate-x-1/2 z-30 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] rounded-[20px] shadow-[var(--shadow)] px-4 py-2.5 flex items-center gap-3 text-[13px] max-w-[92vw]">
          <Ruler className="w-4 h-4 text-[var(--blue)] shrink-0" />
          <div className="min-w-0">
            <p className="font-semibold text-[var(--tx)] tabular-nums">
              {measurePoints.length < 2
                ? 'Cliquez sur la carte pour mesurer'
                : `Distance : ${
                    measuredKm < 1
                      ? `${Math.round(measuredKm * 1000)} m`
                      : `${measuredKm.toFixed(2)} km`
                  }`}
            </p>
            <p className="text-[11px] text-[var(--tx-3)] tabular-nums">
              {measurePoints.length} point(s)
            </p>
          </div>
          {measurePoints.length > 0 && (
            <button
              type="button"
              onClick={() => setMeasurePoints([])}
              className="text-[12px] font-medium text-[var(--blue)] hover:underline shrink-0"
            >
              Effacer
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMeasureMode(false);
              setMeasurePoints([]);
            }}
            aria-label="Fermer l'outil de mesure"
            className="p-1 text-[var(--tx-3)] hover:text-[var(--tx)] g-tap"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Dropped Pin Card (works identically on 3D Google Earth landmarks AND 2D Maps!) */}
      {droppedPin && !measureMode && !circuitMode && (
        <div
          data-testid="map-dropped-pin-card"
          className="absolute bottom-[136px] min-[760px]:bottom-20 left-1/2 -translate-x-1/2 z-30 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-hi)] rounded-[20px] shadow-[var(--shadow)] px-4 py-3 space-y-2.5 w-[92vw] max-w-[460px] max-h-[58vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--tx)] flex items-center gap-1.5 truncate">
                {droppedPinResolving && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--blue)] shrink-0" />
                )}
                <span className="truncate">
                  {droppedPinLabel || 'Identification du lieu...'}
                </span>
              </p>
              <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate">
                {droppedPin.lat.toFixed(4)}, {droppedPin.lng.toFixed(4)}
                {departureOrigin?.label ? ` · Départ : ${departureOrigin.label}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDroppedPin(null);
                setDroppedPinPlaceId(undefined);
              }}
              aria-label="Fermer le repère"
              className="p-1 text-[var(--tx-3)] hover:text-[var(--tx)] g-tap shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {(droppedPinPlaceId ||
            (droppedPinLabel && !droppedPinResolving && !droppedPinLabel.startsWith('Lieu ('))) && (
            <EnrichedPlaceHeader
              cacheKey={`pin:${droppedPinPlaceId || droppedPinLabel}:${droppedPin.lat.toFixed(3)},${droppedPin.lng.toFixed(3)}`}
              label={droppedPinLabel || 'Lieu'}
              lat={droppedPin.lat}
              lng={droppedPin.lng}
              placeId={droppedPinPlaceId}
              compact
              onResolvedName={(resolved) => {
                if (resolved) setDroppedPinLabel(resolved);
              }}
            />
          )}

          {departureOrigin &&
            typeof departureOrigin.lat === 'number' &&
            typeof departureOrigin.lng === 'number' && (
              <DoorToDoorCard
                originLabel={departureOrigin.label}
                originLat={departureOrigin.lat}
                originLng={departureOrigin.lng}
                destinationLabel={droppedPinLabel || 'Destination'}
                destinationLat={droppedPin.lat}
                destinationLng={droppedPin.lng}
                compact
              />
            )}

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              data-testid="map-plan-trip-btn"
              onClick={() => {
                const resolvedLabel =
                  droppedPinLabel ||
                  `Lieu (${droppedPin.lat.toFixed(4)}, ${droppedPin.lng.toFixed(4)})`;
                onPlanTripFromPoint({
                  label: resolvedLabel,
                  lat: droppedPin.lat,
                  lng: droppedPin.lng,
                  placeId: droppedPinPlaceId,
                });
                setDroppedPin(null);
                setDroppedPinPlaceId(undefined);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold rounded-full g-tap g-focus whitespace-nowrap"
            >
              <SpectralSparkleIcon className="w-3.5 h-3.5" />
              Planifier un voyage ici
            </button>
            {is3DMode && (
              <button
                type="button"
                onClick={() => handleTriggerOrbit(droppedPin.lat, droppedPin.lng)}
                className="inline-flex items-center gap-1 px-2.5 py-2 bg-[var(--surface-2)] text-[var(--tx)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium rounded-full g-tap whitespace-nowrap"
              >
                <Orbit className="w-3.5 h-3.5 text-[var(--blue)]" />
                360°
              </button>
            )}
            <button
              type="button"
              data-testid="map-add-to-circuit-btn"
              onClick={() => {
                const resolvedLabel =
                  droppedPinLabel ||
                  `Lieu (${droppedPin.lat.toFixed(4)}, ${droppedPin.lng.toFixed(4)})`;
                addPointToCircuit(droppedPin, resolvedLabel);
                setCircuitMode(true);
                setDroppedPin(null);
                setDroppedPinPlaceId(undefined);
              }}
              className="inline-flex items-center gap-1 px-3 py-2 bg-[var(--purple-bg)] text-[var(--purple)] border border-[var(--purple)]/35 hover:border-[var(--purple)]/60 text-[12px] font-semibold rounded-full g-tap whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Circuit
            </button>
            <button
              type="button"
              data-testid="map-set-origin-btn"
              onClick={() => {
                const resolvedLabel =
                  droppedPinLabel ||
                  `Départ (${droppedPin.lat.toFixed(4)}, ${droppedPin.lng.toFixed(4)})`;
                onSetDepartureOrigin({
                  label: resolvedLabel,
                  lat: droppedPin.lat,
                  lng: droppedPin.lng,
                  source: 'map',
                });
                setDroppedPin(null);
                setDroppedPinPlaceId(undefined);
              }}
              className="inline-flex items-center gap-1 px-3 py-2 bg-[var(--surface-2)] text-[var(--tx)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium rounded-full g-tap whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5 text-[var(--green)]" />
              Définir comme départ
            </button>
            <button
              type="button"
              onClick={() => {
                onRouteToPlace({
                  label:
                    droppedPinLabel ||
                    `Point (${droppedPin.lat.toFixed(4)}, ${droppedPin.lng.toFixed(4)})`,
                  lat: droppedPin.lat,
                  lng: droppedPin.lng,
                  placeId: droppedPinPlaceId,
                });
                setDroppedPin(null);
                setDroppedPinPlaceId(undefined);
              }}
              className="inline-flex items-center gap-1 px-3 py-2 bg-[var(--surface-2)] text-[var(--tx-2)] hover:text-[var(--tx)] border border-[var(--border)] text-[12px] font-medium rounded-full g-tap whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5" />
              Itinéraire
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
