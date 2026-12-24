import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Pin, useMapsLibrary} from '@vis.gl/react-google-maps';
import {
  GestureHandling,
  Map3D,
  MapMode,
  Marker3D,
  Polyline3D,
  type Map3DCameraChangedEvent,
  type Map3DClickEvent,
  type Map3DRef,
} from '@vis.gl/react-google-maps/3d';
import {
  Compass,
  Globe2,
  Loader2,
  Maximize2,
  Minus,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Video,
  VideoOff,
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
import type {CircuitMapPoint, DepartureOrigin} from '../utils/travelAgents';
import {
  buildElevated3DFlightPath,
  clampRangeMeters,
  clampTilt,
  computeBounds3DCamera,
  EARTH_DEFAULT_HEADING,
  EARTH_DEFAULT_TILT,
  normalizeHeading,
  offsetCenterForLeftPanel,
  zoomToRangeMeters,
  type LatLngAltitudePoint,
} from '../utils/earthCamera';
import {
  buildAnimatedRouteTimeline,
  getAnimatedModeVehicleGlyph,
  interpolateHeadingDeg,
  sampleRouteAtProgress,
  sliceTrailToProgress,
} from '../utils/routeAnimation';
import {
  buildOutboundAndReturnLegs,
  buildTripDayRouteSpecs,
  getRouteFallbackModes,
  isReasonableStreetDetour,
  shouldUseFlightArc,
} from '../utils/routeSolver';
import {buildSpreadWaypointMarkers} from '../utils/mapMarkers';
import {estimateLegTravelMinutes, formatDurationMin} from '../utils/tripSchedule';
import {
  getTripDayColor,
  getTripPrimaryColor,
  type TripMapPinItem,
} from '../utils/tripColors';
import {
  arePathsVisuallyDistinct,
  buildModeComparisonStrip,
  buildTravelModeOptions,
  getRouteOptionColor,
  hasSparseStraightJumps,
  normalizeModeDurationMillis,
  type RawAlternativeRouteInput,
} from '../utils/routeOptions';

// Shared in-memory cache for solved road legs so Routes API calls stay minimal (<= $5/month budget)
const TRIP_LEG_ROAD_CACHE = new Map<string, LatLngPoint[]>();

function extractStepsFromRoute(route: any): string[] {
  const stepsSummary: string[] = [];
  for (const leg of route?.legs ?? []) {
    for (const st of leg.steps ?? []) {
      const inst = st.instructions || st.navigationInstruction?.instructions;
      if (typeof inst === 'string' && inst.trim()) {
        stepsSummary.push(inst.trim());
      }
    }
  }
  return stepsSummary.slice(0, 12);
}

async function computeHighQualityRoadPath(
  routesLib: google.maps.RoutesLibrary,
  origin: google.maps.LatLngLiteral | string,
  destination: google.maps.LatLngLiteral | string,
  requestedMode: TravelMode,
  distanceKm: number,
  extraFields: string[] = [],
  includeAlternatives = false,
): Promise<{
  route: any;
  pts: LatLngPoint[];
  usedSdkMode: string;
  alternatives: RawAlternativeRouteInput[];
} | null> {
  const modesToTry = getRouteFallbackModes(requestedMode, distanceKm);
  const fields = Array.from(new Set(['path', 'distanceMeters', ...extraFields]));
  let fallbackCandidate: {
    route: any;
    pts: LatLngPoint[];
    usedSdkMode: string;
    alternatives: RawAlternativeRouteInput[];
  } | null = null;

  for (const sdkMode of modesToTry) {
    try {
      const baseReq: Record<string, unknown> = {
        origin,
        destination,
        travelMode: sdkMode as google.maps.TravelModeString,
        polylineQuality: 'HIGH_QUALITY',
        fields,
      };
      let routes: any[] | undefined;
      if (includeAlternatives && sdkMode !== 'TRANSIT') {
        try {
          const altRes = await routesLib.Route.computeRoutes({
            ...baseReq,
            computeAlternativeRoutes: true,
          } as any);
          routes = altRes.routes;
        } catch {
          const plainRes = await routesLib.Route.computeRoutes(baseReq as any);
          routes = plainRes.routes;
        }
      } else {
        const plainRes = await routesLib.Route.computeRoutes(baseReq as any);
        routes = plainRes.routes;
      }

      const primary = routes?.[0];
      const mapPts = (r: any): LatLngPoint[] =>
        (r?.path ?? []).map((pt: any) => ({
          lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
          lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
        }));
      let pts = mapPts(primary);
      if (primary && pts.length >= 2) {
        const distMeters = typeof primary.distanceMeters === 'number' ? primary.distanceMeters : undefined;
        const alternatives: RawAlternativeRouteInput[] = (routes ?? []).slice(0, 3).map((r: any) => ({
          distanceMeters: Number(r?.distanceMeters) || 0,
          durationMillis: Number(r?.durationMillis) || 0,
          usedSdkMode: sdkMode,
          stepsSummary: extractStepsFromRoute(r),
          path: mapPts(r),
        }));

        // Fix Google Transit station-to-station straight chords cutting across fields/rivers/forests:
        // keep real TRANSIT duration, distance & instructions, but snap visual corridor to HIGH_QUALITY roads!
        if (sdkMode === 'TRANSIT' && hasSparseStraightJumps(pts, distMeters)) {
          try {
            const corridorRes = await routesLib.Route.computeRoutes({
              origin,
              destination,
              travelMode: 'DRIVING' as google.maps.TravelModeString,
              polylineQuality: 'HIGH_QUALITY',
              computeAlternativeRoutes: includeAlternatives,
              fields: ['path', 'distanceMeters', 'durationMillis'],
            } as any);
            const corridorRoutes = corridorRes?.routes ?? [];
            const corridorPrimaryPts = mapPts(corridorRoutes[0]);
            if (corridorPrimaryPts.length >= 2 && !hasSparseStraightJumps(corridorPrimaryPts, distMeters)) {
              pts = corridorPrimaryPts;
              if (alternatives[0]) {
                alternatives[0] = {...alternatives[0], path: corridorPrimaryPts};
              }
              const altCorridorPts = mapPts(corridorRoutes[1]);
              if (altCorridorPts.length >= 2 && arePathsVisuallyDistinct(corridorPrimaryPts, altCorridorPts)) {
                if (alternatives[1]) {
                  alternatives[1] = {...alternatives[1], path: altCorridorPts};
                } else {
                  alternatives.push({
                    distanceMeters: Number(corridorRoutes[1]?.distanceMeters) || Number(primary.distanceMeters) || 0,
                    durationMillis: Math.round((Number(primary.durationMillis) || 0) * 1.14),
                    usedSdkMode: 'TRANSIT',
                    stepsSummary: extractStepsFromRoute(primary),
                    path: altCorridorPts,
                  });
                }
              }
            }
          } catch {
            // Keep original transit path if road corridor fallback fails
          }
        }

        // For DRIVING when Google returns only 1 route, also request a no-highway corridor so user sees a real 2nd route on the map
        if (includeAlternatives && sdkMode === 'DRIVING' && alternatives.length < 2) {
          try {
            const secondaryRes = await routesLib.Route.computeRoutes({
              ...baseReq,
              routeModifiers: {avoidHighways: true},
            } as any);
            const secRoute = secondaryRes?.routes?.[0];
            const secPts = mapPts(secRoute);
            if (secRoute && secPts.length >= 2 && arePathsVisuallyDistinct(pts, secPts)) {
              alternatives.push({
                distanceMeters: Number(secRoute.distanceMeters) || 0,
                durationMillis: Number(secRoute.durationMillis) || 0,
                usedSdkMode: sdkMode,
                stepsSummary: extractStepsFromRoute(secRoute),
                path: secPts,
              });
            }
          } catch {
            // Optional secondary corridor
          }
        }

        // For urban WALKING legs redirected to BICYCLING/DRIVING to stay off building roofs,
        // ensure we don't accept an absurd one-way detour when a cleaner mode exists.
        if (
          requestedMode === 'WALKING' &&
          sdkMode !== 'WALKING' &&
          !isReasonableStreetDetour(distMeters, distanceKm)
        ) {
          if (!fallbackCandidate) {
            fallbackCandidate = {route: primary, pts, usedSdkMode: sdkMode, alternatives};
          }
          continue;
        }
        return {route: primary, pts, usedSdkMode: sdkMode, alternatives};
      }
    } catch {
      // Try next fallback road mode
    }
  }
  return fallbackCandidate;
}

export type Earth3DStyle = 'hybrid' | 'satellite';

const MODE_COLORS_3D: Record<TravelMode, string> = {
  HIKING: '#81C995',
  WALKING: '#34A853',
  BICYCLING: '#FDD663',
  DRIVING: '#8AB4F8',
  TRANSIT: '#D7AEFB',
  FLIGHT: '#669DF6',
};

function serializeEndpoint(ep: RouteEndpoint | null): string {
  if (!ep) return '';
  if (typeof ep.lat === 'number' && typeof ep.lng === 'number') {
    return `${ep.lat.toFixed(5)},${ep.lng.toFixed(5)}`;
  }
  return ep.label.trim();
}

export interface Earth3DViewProps {
  theme: 'dark' | 'light';
  earthStyle: Earth3DStyle;
  center: LatLngPoint;
  zoom: number;
  activeTripId?: string | null;
  allTrips?: Trip[];
  tripMapPins?: TripMapPinItem[];
  onSelectTripFromMap?: (tripId: string) => void;
  waypoints: Waypoint[];
  highlightedWaypointId?: string | null;
  openWaypointId: string | null;
  activeDayFilter?: number | 'all';
  selectedPlace: RouteEndpoint | null;
  departureOrigin: DepartureOrigin | null;
  routeOrigin: RouteEndpoint | null;
  routeDestination: RouteEndpoint | null;
  travelMode: TravelMode;
  routeTriggerId: number;
  routeOptions?: RouteOptionDetail[];
  selectedRouteOptionId?: string | null;
  activeTrack: RecordedTrack | null;
  playbackIndex: number | null;
  userPos: LatLngPoint | null;
  droppedPin: LatLngPoint | null;
  measureMode: boolean;
  measurePoints: LatLngPoint[];
  circuitMode: boolean;
  circuitPoints: CircuitMapPoint[];
  orbitTarget?: {lat: number; lng: number; id: number} | null;
  animateRouteRequest?: {
    id: number;
    dayNumber?: number;
    scope?: 'full' | 'outbound' | 'return' | 'day';
  } | null;
  leftInsetPx?: number;
  onMapPointClick: (pt: LatLngPoint, placeId?: string) => void;
  onSelectWaypointPin: (waypointId: string) => void;
  onSelectSearchedPlacePin: () => void;
  onSelectTripRoute?: () => void;
  onRouteComputed: (summary: ComputedRouteSummary | null, error?: string | null) => void;
  onRouteLoadingChange: (loading: boolean) => void;
  onCameraSnapshot?: (snap: {center: LatLngPoint; range: number; tilt: number; heading: number}) => void;
  onErrorFallback?: () => void;
}

export const Earth3DView: React.FC<Earth3DViewProps> = ({
  earthStyle,
  center,
  zoom,
  activeTripId = null,
  allTrips = [],
  tripMapPins = [],
  onSelectTripFromMap,
  waypoints,
  highlightedWaypointId = null,
  openWaypointId,
  activeDayFilter = 'all',
  selectedPlace,
  departureOrigin,
  routeOrigin,
  routeDestination,
  travelMode,
  routeTriggerId,
  routeOptions,
  selectedRouteOptionId = null,
  activeTrack,
  playbackIndex,
  userPos,
  droppedPin,
  measureMode,
  measurePoints,
  circuitMode,
  circuitPoints,
  orbitTarget = null,
  animateRouteRequest = null,
  leftInsetPx = 0,
  onMapPointClick,
  onSelectWaypointPin,
  onSelectSearchedPlacePin,
  onSelectTripRoute,
  onRouteComputed,
  onRouteLoadingChange,
  onCameraSnapshot,
  onErrorFallback,
}) => {
  const routesLib = useMapsLibrary('routes');
  const map3dRef = useRef<Map3DRef>(null);

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isOrbiting, setIsOrbiting] = useState(false);
  const [hudHeading, setHudHeading] = useState(EARTH_DEFAULT_HEADING);
  const [hudTilt, setHudTilt] = useState(EARTH_DEFAULT_TILT);

  const cameraRef = useRef<{
    center: {lat: number; lng: number; altitude: number};
    range: number;
    tilt: number;
    heading: number;
  }>({
    center: {lat: center.lat, lng: center.lng, altitude: 0},
    range: zoomToRangeMeters(zoom, center.lat),
    tilt: EARTH_DEFAULT_TILT,
    heading: EARTH_DEFAULT_HEADING,
  });

  // Auto-dismiss loading pill after 2.6s max so UI never feels stuck while tiles stream in
  useEffect(() => {
    const timer = window.setTimeout(() => setIsInitialLoading(false), 2600);
    return () => window.clearTimeout(timer);
  }, []);

  // Computed 3D route polyline path (clamped ground OR stratospheric 3D arc for flights)
  const [computedRoutePath, setComputedRoutePath] = useState<
    Array<LatLngPoint | LatLngAltitudePoint>
  >([]);
  const [computedRouteIsFlight, setComputedRouteIsFlight] = useState(false);

  const lastFetchedRouteRef = useRef<string | null>(null);
  const originRef = useRef(routeOrigin);
  const destRef = useRef(routeDestination);
  const onRouteComputedRef = useRef(onRouteComputed);
  const onRouteLoadingRef = useRef(onRouteLoadingChange);

  useEffect(() => {
    originRef.current = routeOrigin;
    destRef.current = routeDestination;
    onRouteComputedRef.current = onRouteComputed;
    onRouteLoadingRef.current = onRouteLoadingChange;
  });

  const leftInsetRef = useRef<number>(leftInsetPx);
  useEffect(() => {
    leftInsetRef.current = leftInsetPx;
  }, [leftInsetPx]);

  const flyToCamera = useCallback(
    (
      endCamera: {
        center: {lat: number; lng: number; altitude: number};
        range: number;
        tilt: number;
        heading: number;
        roll?: number;
      },
      durationMillis = 1200,
      applyVisibleOffset = true,
    ) => {
      const ctrl = map3dRef.current;
      if (!ctrl?.map3d) return;
      setIsOrbiting(false);
      ctrl.stopCameraAnimation();

      const clampedRange = clampRangeMeters(endCamera.range);
      const normHeading = normalizeHeading(endCamera.heading);
      const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440;
      const offsetPt =
        applyVisibleOffset && leftInsetRef.current > 24
          ? offsetCenterForLeftPanel(endCamera.center, {
              leftInsetPx: leftInsetRef.current,
              viewportWidthPx: viewportW,
              rangeMeters: clampedRange,
              headingDeg: normHeading,
            })
          : {lat: endCamera.center.lat, lng: endCamera.center.lng};

      const targetCenter = {
        lat: offsetPt.lat,
        lng: offsetPt.lng,
        altitude: endCamera.center.altitude,
      };

      try {
        ctrl.flyCameraTo({
          endCamera: {
            center: targetCenter,
            range: clampedRange,
            tilt: clampTilt(endCamera.tilt),
            heading: normHeading,
            roll: endCamera.roll ?? 0,
          },
          durationMillis,
        });
      } catch {
        // Fallback to direct property update if animation is interrupted
        ctrl.map3d.center = targetCenter;
        ctrl.map3d.range = clampedRange;
        ctrl.map3d.tilt = clampTilt(endCamera.tilt);
        ctrl.map3d.heading = normHeading;
      }
    },
    [],
  );

  // Sync external center/zoom changes (Omnibox search, Plan waypoint click, Locate Me) via smooth 3D flight
  // centered inside the VISIBLE right map area when Studio IA or Trajets is open
  const lastSyncedTargetRef = useRef<string>(
    `${center.lat.toFixed(4)},${center.lng.toFixed(4)}:${zoom}`,
  );
  useEffect(() => {
    const key = `${center.lat.toFixed(4)},${center.lng.toFixed(4)}:${zoom}`;
    if (lastSyncedTargetRef.current === key) return;
    lastSyncedTargetRef.current = key;
    const targetRange = zoomToRangeMeters(zoom, center.lat);
    const targetTilt =
      targetRange > 1_200_000
        ? 20
        : targetRange > 250_000
          ? 42
          : Math.max(48, cameraRef.current.tilt || EARTH_DEFAULT_TILT);
    flyToCamera(
      {
        center: {lat: center.lat, lng: center.lng, altitude: 0},
        range: targetRange,
        tilt: targetTilt,
        heading: cameraRef.current.heading,
      },
      1250,
      true,
    );
  }, [center.lat, center.lng, zoom, flyToCamera]);

  // External 360° orbit request (e.g., "Survoler 360°" button in a place card)
  const lastOrbitIdRef = useRef<number>(0);
  useEffect(() => {
    if (!orbitTarget || orbitTarget.id === lastOrbitIdRef.current) return;
    lastOrbitIdRef.current = orbitTarget.id;
    const ctrl = map3dRef.current;
    if (!ctrl?.map3d) return;
    const orbitCam = {
      center: {lat: orbitTarget.lat, lng: orbitTarget.lng, altitude: 30},
      range: 1450,
      tilt: 67,
      heading: cameraRef.current.heading,
      roll: 0,
    };
    setIsOrbiting(true);
    ctrl.stopCameraAnimation();
    try {
      ctrl.flyCameraTo({endCamera: orbitCam, durationMillis: 1400});
      const onEnd = () => {
        ctrl.flyCameraAround({
          camera: orbitCam,
          durationMillis: 26000,
          repeatCount: Number.POSITIVE_INFINITY,
        });
      };
      ctrl.map3d.addEventListener('gmp-animationend', onEnd, {once: true});
    } catch {
      setIsOrbiting(false);
    }
  }, [orbitTarget]);

  // Compute Routes API / 3D Flight Arc
  const originKey = serializeEndpoint(routeOrigin);
  const destKey = serializeEndpoint(routeDestination);

  useEffect(() => {
    if (!originKey || !destKey || routeTriggerId === 0) {
      setComputedRoutePath([]);
      setComputedRouteIsFlight(false);
      lastFetchedRouteRef.current = null;
      return;
    }

    const requestKey = `${originKey}->${destKey}:${travelMode}:${routeTriggerId}`;
    if (lastFetchedRouteRef.current === requestKey) return;

    let cancelled = false;
    const orig = originRef.current!;
    const dest = destRef.current!;

    if (travelMode === 'FLIGHT') {
      if (
        typeof orig.lat !== 'number' ||
        typeof orig.lng !== 'number' ||
        typeof dest.lat !== 'number' ||
        typeof dest.lng !== 'number'
      ) {
        onRouteComputedRef.current(
          null,
          "Sélectionnez un aéroport ou une ville dans l'autocomplétion pour tracer un vol.",
        );
        return;
      }

      const startPt = {lat: orig.lat, lng: orig.lng};
      const endPt = {lat: dest.lat, lng: dest.lng};
      const arc2d = generateFlightArc(startPt, endPt, 60);
      const arc3d = buildElevated3DFlightPath(startPt, endPt, 64);
      const metrics = estimateFlightMetrics(startPt, endPt);

      setComputedRoutePath(arc3d);
      setComputedRouteIsFlight(true);
      lastFetchedRouteRef.current = requestKey;
      onRouteLoadingRef.current(false);

      const cam = computeBounds3DCamera([startPt, endPt], {tilt: 46, minRange: 6_000});
      if (cam) flyToCamera(cam, 1500);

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
        primaryPath: arc2d,
      });
      const modeEstimates = buildModeComparisonStrip({
        roadDistanceMeters: Math.round(metrics.distanceMeters * 1.18),
        directDistanceKm: metrics.distanceMeters / 1000,
        activeMode: 'FLIGHT',
        activeDurationMillis: flightOptions[0].durationMillis,
      });

      onRouteComputedRef.current(
        {
          distanceMeters: metrics.distanceMeters,
          durationMillis: flightOptions[0].durationMillis,
          travelMode: 'FLIGHT',
          originLabel: orig.label,
          destinationLabel: dest.label,
          co2Kg: metrics.co2Kg,
          flightPath: arc2d,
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

    onRouteLoadingRef.current(true);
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

    fetch('/api/budget/track', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({metric: 'maps_routes'}),
    }).catch(() => {});

    const estDistKm =
      typeof orig.lat === 'number' &&
      typeof orig.lng === 'number' &&
      typeof dest.lat === 'number' &&
      typeof dest.lng === 'number'
        ? haversineKm({lat: orig.lat, lng: orig.lng}, {lat: dest.lat, lng: dest.lng})
        : 20;

    computeHighQualityRoadPath(
      routesLib,
      reqOrigin,
      reqDestination,
      travelMode,
      estDistKm,
      ['distanceMeters', 'durationMillis', 'viewport', 'legs'],
      true,
    )
      .then(async (solved) => {
        if (cancelled) return;
        lastFetchedRouteRef.current = requestKey;
        onRouteLoadingRef.current(false);

        if (!solved) {
          setComputedRoutePath([]);
          onRouteComputedRef.current(
            null,
            'Aucun itinéraire routier trouvé entre ces deux points.',
          );
          return;
        }

        const primaryRoute = solved.route;
        const pathPts = solved.pts;

        setComputedRoutePath(pathPts);
        setComputedRouteIsFlight(false);

        if (pathPts.length > 0) {
          const cam = computeBounds3DCamera(pathPts, {tilt: 56, minRange: 1_800});
          if (cam) flyToCamera(cam, 1400);
        }

        const stepsSummary = extractStepsFromRoute(primaryRoute);

        let elevationGainM: number | undefined;
        if (
          (travelMode === 'WALKING' || travelMode === 'HIKING' || travelMode === 'BICYCLING') &&
          pathPts.length > 0
        ) {
          try {
            const elevRes = await fetch('/api/maps/elevation', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({points: pathPts}),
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
          const distMeters = Number(primaryRoute.distanceMeters) || Math.round(estDistKm * 1000);
          const norm = normalizeModeDurationMillis(
            travelMode,
            solved.usedSdkMode,
            distMeters,
            primaryRoute.durationMillis,
            elevationGainM,
          );
          const options = buildTravelModeOptions({
            travelMode,
            primaryDistanceMeters: distMeters,
            primaryDurationMillis: norm.durationMillis,
            usedSdkMode: solved.usedSdkMode,
            elevationGainM,
            stepsSummary,
            primaryPath: pathPts,
            rawAlternatives: solved.alternatives,
          });
          const modeEstimates = buildModeComparisonStrip({
            roadDistanceMeters: distMeters,
            directDistanceKm: estDistKm,
            activeMode: travelMode,
            activeDurationMillis: options[0].durationMillis,
            elevationGainM,
          });

          onRouteComputedRef.current(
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
        lastFetchedRouteRef.current = requestKey;
        onRouteLoadingRef.current(false);
        setComputedRoutePath([]);
        console.error('3D Route computation failed:', err);
        onRouteComputedRef.current(
          null,
          "Impossible de calculer l'itinéraire. Vérifiez les adresses ou la connexion.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, originKey, destKey, travelMode, routeTriggerId, flyToCamera]);

  // Solve real road/rail/walking geometry for consecutive trip day stops (including lodging return + inter-day return legs!)
  const [solvedLegPaths, setSolvedLegPaths] = useState<Record<string, LatLngPoint[]>>({});

  const dayLegsSpec = useMemo(
    () => buildTripDayRouteSpecs(waypoints, {departureOrigin}),
    [waypoints, departureOrigin],
  );

  // Compute outbound (Départ -> Étape 1) and return (Dernière étape -> Départ) legs
  const terminalLegs = useMemo(
    () => buildOutboundAndReturnLegs(waypoints, departureOrigin),
    [waypoints, departureOrigin],
  );

  useEffect(() => {
    if (!routesLib) return;
    let cancelled = false;
    const allDayLegs = dayLegsSpec.flatMap((d) => d.legs).slice(0, 42);
    const groundTerminals = [terminalLegs.outbound, terminalLegs.returnLeg].filter(
      (t): t is NonNullable<typeof t> => Boolean(t && !t.isLongFlight),
    );

    if (allDayLegs.length === 0 && groundTerminals.length === 0) return;

    const resolveMissing = async () => {
      const updates: Record<string, LatLngPoint[]> = {};

      for (const leg of allDayLegs) {
        if (cancelled) return;
        if (TRIP_LEG_ROAD_CACHE.has(leg.key)) {
          updates[leg.key] = TRIP_LEG_ROAD_CACHE.get(leg.key)!;
          continue;
        }
        const distKm = leg.distanceKm;
        if (distKm < 0.06) continue;
        if (shouldUseFlightArc(leg.mode, distKm)) {
          const arc = generateFlightArc(leg.from, leg.to, 44);
          TRIP_LEG_ROAD_CACHE.set(leg.key, arc);
          updates[leg.key] = arc;
          continue;
        }
        const solved = await computeHighQualityRoadPath(
          routesLib,
          {lat: leg.from.lat, lng: leg.from.lng},
          {lat: leg.to.lat, lng: leg.to.lng},
          leg.mode,
          distKm,
        );
        if (cancelled) return;
        if (solved && solved.pts.length >= 2) {
          TRIP_LEG_ROAD_CACHE.set(leg.key, solved.pts);
          updates[leg.key] = solved.pts;
        }
      }

      // Solve exact HIGH_QUALITY road geometry for BOTH outbound & return legs (< 1 500 km!)
      for (const term of groundTerminals) {
        if (cancelled) return;
        if (TRIP_LEG_ROAD_CACHE.has(term.cacheKey)) {
          updates[term.cacheKey] = TRIP_LEG_ROAD_CACHE.get(term.cacheKey)!;
          continue;
        }
        const solved = await computeHighQualityRoadPath(
          routesLib,
          term.from,
          term.to,
          term.travelMode,
          term.distanceKm,
        );
        if (cancelled) return;
        if (solved && solved.pts.length >= 2) {
          TRIP_LEG_ROAD_CACHE.set(term.cacheKey, solved.pts);
          updates[term.cacheKey] = solved.pts;
        }
      }

      if (!cancelled && Object.keys(updates).length > 0) {
        setSolvedLegPaths((prev) => ({...prev, ...updates}));
      }
    };

    void resolveMissing();
    return () => {
      cancelled = true;
    };
  }, [routesLib, dayLegsSpec, terminalLegs]);

  const activeTripColor = useMemo(
    () => getTripPrimaryColor(activeTripId, allTrips, 'dark'),
    [activeTripId, allTrips],
  );

  // Day polylines grouped chronologically with real road geometry & distinct per-trip + per-day colors,
  // plus separate elevated 3D flight arcs and multimodal car -> P+R/parking -> walking/transit final segments
  const {dayLines, dayFlightArcs, multimodalSegments} = useMemo(() => {
    const result: Array<{
      dayNum: number;
      color: string;
      isFocused: boolean;
      mode: TravelMode;
      path: LatLngPoint[];
    }> = [];
    const flights: Array<{
      key: string;
      dayNum: number;
      color: string;
      isFocused: boolean;
      distKm: number;
      path: LatLngAltitudePoint[];
      midPoint: LatLngAltitudePoint;
    }> = [];
    const multimodal: Array<{
      key: string;
      dayNum: number;
      finalMode: 'WALKING' | 'TRANSIT';
      label: string;
      color: string;
      isFocused: boolean;
      transferPoint: LatLngPoint;
      finalPath: LatLngPoint[];
    }> = [];

    for (const spec of dayLegsSpec) {
      const mergedPath: LatLngPoint[] = [];
      const dayColor = getTripDayColor(activeTripId, allTrips, spec.dayNum, 'dark');
      const isFocused = activeDayFilter === 'all' || activeDayFilter === spec.dayNum;

      for (const leg of spec.legs) {
        if (shouldUseFlightArc(leg.mode, leg.distanceKm)) {
          const arc3d = buildElevated3DFlightPath(leg.from, leg.to, 64, {
            lateralOffsetFraction: 0.022,
          });
          if (arc3d.length >= 2) {
            flights.push({
              key: leg.key,
              dayNum: spec.dayNum,
              color: '#D7AEFB',
              isFocused,
              distKm: leg.distanceKm,
              path: arc3d,
              midPoint: arc3d[Math.floor(arc3d.length * 0.45)],
            });
          }
          continue;
        }
        const solved = solvedLegPaths[leg.key] ?? TRIP_LEG_ROAD_CACHE.get(leg.key);
        if (!solved || solved.length < 2) {
          if (routesLib) continue;
          const fallback = [
            {lat: leg.from.lat, lng: leg.from.lng},
            {lat: leg.to.lat, lng: leg.to.lng},
          ];
          if (mergedPath.length === 0) mergedPath.push(...fallback);
          else mergedPath.push(...fallback.slice(1));
          continue;
        }

        // Split multimodal car -> parking/P+R -> walking/transit legs so the user clearly sees
        // where the car parks and where walking or public transit takes over!
        if (leg.multimodalTransfer && solved.length >= 5) {
          const splitIdx = Math.max(
            1,
            Math.min(solved.length - 2, Math.floor(solved.length * leg.multimodalTransfer.splitRatio)),
          );
          const carPart = solved.slice(0, splitIdx + 1);
          const finalPart = solved.slice(splitIdx);
          if (mergedPath.length === 0) mergedPath.push(...carPart);
          else mergedPath.push(...carPart.slice(1));

          multimodal.push({
            key: `mm-${leg.key}`,
            dayNum: spec.dayNum,
            finalMode: leg.multimodalTransfer.finalMode,
            label: leg.multimodalTransfer.label,
            color: leg.multimodalTransfer.finalMode === 'TRANSIT' ? '#D7AEFB' : '#81C995',
            isFocused,
            transferPoint: solved[splitIdx],
            finalPath: finalPart,
          });
          continue;
        }

        if (mergedPath.length === 0) {
          mergedPath.push(...solved);
        } else {
          mergedPath.push(...solved.slice(1));
        }
      }
      if (mergedPath.length >= 2) {
        const firstGroundMode =
          spec.legs.find((l) => !shouldUseFlightArc(l.mode, l.distanceKm))?.mode ?? 'DRIVING';
        result.push({
          dayNum: spec.dayNum,
          color: dayColor,
          isFocused,
          mode: firstGroundMode,
          path: mergedPath,
        });
      }
    }
    return {dayLines: result, dayFlightArcs: flights, multimodalSegments: multimodal};
  }, [dayLegsSpec, solvedLegPaths, activeDayFilter, routesLib, activeTripId, allTrips]);

  // Outbound (Aller) & Return (Retour) 3D connections:
  // True spherical great-circle arcs separated laterally (+North outbound / -South return)
  // with separated label anchors (t=0.35 vs t=0.65) so paths and labels NEVER overlap or kink!
  const terminalConnections = useMemo(() => {
    const hasManual = Boolean(routeOrigin && routeDestination && routeTriggerId > 0);

    const out: Array<{
      id: 'outbound' | 'return';
      isLongFlight: boolean;
      travelMode: TravelMode;
      label: string;
      color: string;
      path: LatLngPoint[] | LatLngAltitudePoint[];
      midPoint?: LatLngAltitudePoint;
      distKm: number;
      durationLabel: string;
    }> = [];

    const items = [terminalLegs.outbound, terminalLegs.returnLeg].filter(
      (t): t is NonNullable<typeof t> => Boolean(t),
    );

    for (const term of items) {
      if (term.isLongFlight) {
        const lateralOffsetFraction = term.id === 'outbound' ? 0.034 : -0.034;
        const arc = buildElevated3DFlightPath(term.from, term.to, 68, {
          lateralOffsetFraction,
        });
        const labelIdx = Math.floor(arc.length * (term.id === 'outbound' ? 0.35 : 0.65));
        out.push({
          id: term.id,
          isLongFlight: true,
          travelMode: 'FLIGHT',
          label: term.label,
          color: term.id === 'outbound' ? '#D7AEFB' : '#FDD663',
          path: arc,
          midPoint: arc[labelIdx],
          distKm: term.distanceKm,
          durationLabel: formatDurationMin(estimateLegTravelMinutes(term.distanceKm, 'FLIGHT')),
        });
      } else if (!hasManual) {
        const solved = solvedLegPaths[term.cacheKey] ?? TRIP_LEG_ROAD_CACHE.get(term.cacheKey);
        if (solved && solved.length >= 2) {
          out.push({
            id: term.id,
            isLongFlight: false,
            travelMode: term.travelMode,
            label: term.label,
            color: term.id === 'outbound' ? '#81C995' : '#FDD663',
            path: solved,
            distKm: term.distanceKm,
            durationLabel: formatDurationMin(estimateLegTravelMinutes(term.distanceKm, term.travelMode)),
          });
        }
      }
    }
    return out;
  }, [terminalLegs, solvedLegPaths, routeOrigin, routeDestination, routeTriggerId]);

  const spreadWaypointMarkers = useMemo(
    () => buildSpreadWaypointMarkers(waypoints),
    [waypoints],
  );

  // Silky 60fps TravelBoast-style 3D Route Animation Engine (supports Aller, Jours, Retour & Tout!)
  const [animDockOpen, setAnimDockOpen] = useState(false);
  const [animPlaying, setAnimPlaying] = useState(false);
  const [animProgress, setAnimProgress] = useState(0);
  const [animSpeed, setAnimSpeed] = useState<1 | 2 | 4>(1);
  const [animFollowCamera, setAnimFollowCamera] = useState(true);
  const [animScope, setAnimScope] = useState<'auto' | 'full' | 'outbound' | 'return' | 'day'>('auto');
  const [animDayOverride, setAnimDayOverride] = useState<number | null>(null);

  const animProgressRef = useRef<number>(0);
  const animFollowRef = useRef<boolean>(true);
  const animCamStateRef = useRef<{
    lat: number;
    lng: number;
    altitude: number;
    range: number;
    tilt: number;
    heading: number;
    initialized: boolean;
  }>({
    lat: center.lat,
    lng: center.lng,
    altitude: 0,
    range: 8000,
    tilt: 58,
    heading: EARTH_DEFAULT_HEADING,
    initialized: false,
  });

  useEffect(() => {
    animFollowRef.current = animFollowCamera;
  }, [animFollowCamera]);

  const outboundConn = useMemo(
    () => terminalConnections.find((c) => c.id === 'outbound') ?? null,
    [terminalConnections],
  );
  const returnConn = useMemo(
    () => terminalConnections.find((c) => c.id === 'return') ?? null,
    [terminalConnections],
  );

  const animationTarget = useMemo(() => {
    const toAnimPts = (pts: Array<LatLngPoint | LatLngAltitudePoint>) =>
      pts.map((p) => ({
        lat: p.lat,
        lng: p.lng,
        altitude: 'altitude' in p && typeof p.altitude === 'number' ? p.altitude : 0,
      }));

    // Explicit Outbound (Aller)
    if (animScope === 'outbound' && outboundConn && outboundConn.path.length >= 2) {
      return {
        label: outboundConn.isLongFlight ? 'Vol aller' : 'Trajet aller',
        mode: outboundConn.travelMode,
        color: outboundConn.color,
        isFlight: outboundConn.isLongFlight,
        points: toAnimPts(outboundConn.path),
      };
    }

    // Explicit Return (Retour)
    if (animScope === 'return' && returnConn && returnConn.path.length >= 2) {
      return {
        label: returnConn.isLongFlight ? 'Vol retour' : 'Trajet retour',
        mode: returnConn.travelMode,
        color: returnConn.color,
        isFlight: returnConn.isLongFlight,
        points: toAnimPts(returnConn.path),
      };
    }

    // Explicit Full Trip (Aller -> Jours -> Retour)
    if (animScope === 'full') {
      const combined: Array<{lat: number; lng: number; altitude: number}> = [];
      let hasFlight = false;
      if (outboundConn && outboundConn.path.length >= 2) {
        combined.push(...toAnimPts(outboundConn.path));
        if (outboundConn.isLongFlight) hasFlight = true;
      }
      for (const dl of dayLines) {
        if (dl.path.length >= 2) combined.push(...toAnimPts(dl.path));
      }
      if (returnConn && returnConn.path.length >= 2) {
        combined.push(...toAnimPts(returnConn.path));
        if (returnConn.isLongFlight) hasFlight = true;
      }
      if (combined.length >= 2) {
        return {
          label: 'Voyage complet (Aller + Jours + Retour)',
          mode: (hasFlight ? 'FLIGHT' : dayLines[0]?.mode ?? 'DRIVING') as TravelMode,
          color: activeTripColor,
          isFlight: hasFlight,
          points: combined,
        };
      }
    }

    // Explicit Day
    if (animScope === 'day' && animDayOverride !== null) {
      const matchingDay = dayLines.find((d) => d.dayNum === animDayOverride);
      if (matchingDay && matchingDay.path.length >= 2) {
        return {
          label: `Jour ${matchingDay.dayNum}`,
          mode: matchingDay.mode,
          color: matchingDay.color,
          isFlight: matchingDay.mode === 'FLIGHT',
          points: toAnimPts(matchingDay.path),
        };
      }
    }

    // Auto priority 1: Manual computed route (uses active selected option path when available)
    if (computedRoutePath.length >= 2) {
      const selectedOpt =
        routeOptions?.find((o) => o.id === selectedRouteOptionId) ?? routeOptions?.[0] ?? null;
      const selectedIdx = selectedOpt && routeOptions
        ? Math.max(0, routeOptions.findIndex((o) => o.id === selectedOpt.id))
        : 0;
      const activePts =
        selectedOpt?.path && selectedOpt.path.length >= 2
          ? computedRouteIsFlight
            ? selectedOpt.path.map((pt, i, arr) => {
                const t = arr.length > 1 ? i / (arr.length - 1) : 0;
                const peakM = Math.min(280_000, Math.max(18_000, haversineKm(arr[0], arr[arr.length - 1]) * 55));
                return {lat: pt.lat, lng: pt.lng, altitude: Math.sin(Math.PI * t) * peakM};
              })
            : selectedOpt.path
          : computedRoutePath;
      return {
        label:
          routeOrigin && routeDestination
            ? `${routeOrigin.label.split(',')[0]} → ${routeDestination.label.split(',')[0]}`
            : 'Itinéraire actif',
        mode: travelMode,
        color:
          routeOptions && routeOptions.length > 1
            ? getRouteOptionColor(selectedIdx, 'dark')
            : MODE_COLORS_3D[travelMode],
        isFlight: computedRouteIsFlight,
        points: toAnimPts(activePts),
      };
    }

    // Auto priority 2: Focused day
    const focused = dayLines.find((d) => d.isFocused) ?? dayLines[0];
    if (focused && focused.path.length >= 2) {
      return {
        label: `Jour ${focused.dayNum}`,
        mode: focused.mode,
        color: focused.color,
        isFlight: focused.mode === 'FLIGHT',
        points: toAnimPts(focused.path),
      };
    }

    // Auto priority 3: Outbound flight/road if no ground day path yet
    if (outboundConn && outboundConn.path.length >= 2) {
      return {
        label: outboundConn.isLongFlight ? 'Vol aller' : 'Trajet aller',
        mode: outboundConn.travelMode,
        color: outboundConn.color,
        isFlight: outboundConn.isLongFlight,
        points: toAnimPts(outboundConn.path),
      };
    }

    return null;
  }, [
    animScope,
    animDayOverride,
    outboundConn,
    returnConn,
    dayLines,
    activeTripColor,
    computedRoutePath,
    computedRouteIsFlight,
    routeOptions,
    selectedRouteOptionId,
    routeOrigin,
    routeDestination,
    travelMode,
  ]);

  // Build simultaneously rendered 3D polylines for every distinct route option (unselected underneath, selected on top)
  const renderedRouteOptionLines = useMemo(() => {
    if (computedRoutePath.length < 2) return [];
    const opts = routeOptions ?? [];
    if (opts.length <= 1) {
      return [
        {
          id: opts[0]?.id ?? 'primary',
          path: computedRoutePath,
          color: opts.length === 1 ? getRouteOptionColor(0, 'dark') : MODE_COLORS_3D[travelMode],
          isSelected: true,
          isFlight: computedRouteIsFlight,
        },
      ];
    }

    const activeId = selectedRouteOptionId ?? opts[0]?.id;
    const rawEntries = opts
      .map((opt, idx) => {
        const rawPath = opt.path && opt.path.length >= 2 ? opt.path : computedRoutePath;
        const path3d: Array<{lat: number; lng: number; altitude?: number}> = computedRouteIsFlight
          ? rawPath.map((pt, i, arr) => {
              const t = arr.length > 1 ? i / (arr.length - 1) : 0;
              const peakM = Math.min(
                280_000,
                Math.max(18_000, haversineKm(arr[0], arr[arr.length - 1]) * 55),
              );
              const altOffset = idx === 0 ? 1 : idx === 1 ? 0.84 : 1.12;
              return {lat: pt.lat, lng: pt.lng, altitude: Math.sin(Math.PI * t) * peakM * altOffset};
            })
          : rawPath;
        return {
          id: opt.id,
          rawPath,
          path: path3d,
          color: getRouteOptionColor(idx, 'dark'),
          isSelected: opt.id === activeId,
          isFlight: computedRouteIsFlight,
        };
      });

    // Deduplicate visually identical option paths while ALWAYS preserving the selected option
    const selectedEntry = rawEntries.find((e) => e.isSelected) ?? rawEntries[0];
    const kept: typeof rawEntries = [];
    for (const entry of rawEntries) {
      if (entry.id === selectedEntry.id) continue;
      const duplicatesSelected = !arePathsVisuallyDistinct(entry.rawPath, selectedEntry.rawPath);
      const duplicatesKept = kept.some((k) => !arePathsVisuallyDistinct(entry.rawPath, k.rawPath));
      if (!duplicatesSelected && !duplicatesKept) {
        kept.push(entry);
      }
    }
    // Render unselected alternatives underneath first, then selected option prominently on top
    return [...kept, selectedEntry];
  }, [computedRoutePath, computedRouteIsFlight, routeOptions, selectedRouteOptionId, travelMode]);

  const animTimeline = useMemo(() => {
    if (!animationTarget) return null;
    return buildAnimatedRouteTimeline(animationTarget.points, animationTarget.mode);
  }, [animationTarget]);

  // Trigger animation from external buttons (TripsPanel / RoutePanel Aller, Jour, Retour)
  const lastAnimateReqIdRef = useRef<number>(0);
  useEffect(() => {
    if (!animateRouteRequest || animateRouteRequest.id === lastAnimateReqIdRef.current) return;
    lastAnimateReqIdRef.current = animateRouteRequest.id;
    if (animateRouteRequest.scope === 'outbound') {
      setAnimScope('outbound');
      setAnimDayOverride(null);
    } else if (animateRouteRequest.scope === 'return') {
      setAnimScope('return');
      setAnimDayOverride(null);
    } else if (animateRouteRequest.scope === 'full') {
      setAnimScope('full');
      setAnimDayOverride(null);
    } else if (typeof animateRouteRequest.dayNumber === 'number') {
      setAnimScope('day');
      setAnimDayOverride(animateRouteRequest.dayNumber);
    } else {
      setAnimScope('auto');
      setAnimDayOverride(null);
    }
    animProgressRef.current = 0;
    animCamStateRef.current.initialized = false;
    setAnimDockOpen(true);
    setAnimProgress(0);
    setAnimPlaying(true);
    setAnimFollowCamera(true);
  }, [animateRouteRequest]);

  // Stop animation cleanly if route disappears
  useEffect(() => {
    if (!animTimeline) {
      setAnimPlaying(false);
      setAnimDockOpen(false);
      animProgressRef.current = 0;
      setAnimProgress(0);
    }
  }, [animTimeline]);

  // Silky 60fps requestAnimationFrame loop:
  // - Drives damped 3D camera directly on ctrl.map3d every frame (zero flyCameraTo interrupt stutter!)
  // - Throttles React state (trail & HUD) cleanly to ~20fps so React reconciliation stays effortless
  useEffect(() => {
    if (!animPlaying || !animTimeline || !animationTarget) return;
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSyncMs = 0;

    // Stop any competing flyCameraTo animation before continuous 60fps chase begins
    map3dRef.current?.stopCameraAnimation();

    const baseDurationSec = Math.min(22, Math.max(9, 8 + Math.log10(1 + animTimeline.totalKm) * 4.2));

    const tick = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const next = Math.min(1, animProgressRef.current + (dtSec * animSpeed) / baseDurationSec);
      animProgressRef.current = next;

      // Direct damped 60fps 3D chase camera inside RAF
      const ctrl = map3dRef.current;
      if (animFollowRef.current && ctrl?.map3d) {
        const sample = sampleRouteAtProgress(animTimeline, next);
        if (sample) {
          const sampleAlt = sample.position.altitude ?? 0;
          const isAirPoint = animationTarget.isFlight && sampleAlt > 500;
          const targetRange = isAirPoint
            ? Math.max(120_000, Math.min(2_600_000, sampleAlt * 6.5))
            : animTimeline.totalKm > 120
              ? 28_000
              : animTimeline.totalKm > 15
                ? 5_200
                : 1_800;
          const targetTilt = isAirPoint ? 46 : 60;
          const targetAlt = isAirPoint ? sampleAlt * 0.45 : 20;

          const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440;
          const shiftedTarget =
            leftInsetRef.current > 24
              ? offsetCenterForLeftPanel(sample.position, {
                  leftInsetPx: leftInsetRef.current,
                  viewportWidthPx: viewportW,
                  rangeMeters: targetRange,
                  headingDeg: animCamStateRef.current.initialized
                    ? animCamStateRef.current.heading
                    : sample.bearingDeg,
                })
              : sample.position;

          const st = animCamStateRef.current;
          if (!st.initialized) {
            st.lat = shiftedTarget.lat;
            st.lng = shiftedTarget.lng;
            st.altitude = targetAlt;
            st.range = targetRange;
            st.tilt = targetTilt;
            st.heading = sample.bearingDeg;
            st.initialized = true;
          } else {
            // Frame-rate independent exponential smoothing (silky 60fps glide)
            const posAlpha = 1 - Math.exp(-dtSec * 6.0);
            const hdgAlpha = 1 - Math.exp(-dtSec * 3.0);
            st.lat += (shiftedTarget.lat - st.lat) * posAlpha;
            st.lng += (shiftedTarget.lng - st.lng) * posAlpha;
            st.altitude += (targetAlt - st.altitude) * posAlpha;
            st.range += (targetRange - st.range) * (1 - Math.exp(-dtSec * 3.5));
            st.tilt += (targetTilt - st.tilt) * (1 - Math.exp(-dtSec * 3.5));
            st.heading = interpolateHeadingDeg(st.heading, sample.bearingDeg, hdgAlpha);
          }

          try {
            ctrl.map3d.center = {lat: st.lat, lng: st.lng, altitude: st.altitude};
            ctrl.map3d.range = clampRangeMeters(st.range);
            ctrl.map3d.tilt = clampTilt(st.tilt);
            ctrl.map3d.heading = normalizeHeading(st.heading);
          } catch {
            // ignore transient frame error
          }
        }
      }

      if (now - lastUiSyncMs >= 48 || next >= 1) {
        lastUiSyncMs = now;
        setAnimProgress(next);
      }

      if (next >= 1) {
        setAnimPlaying(false);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [animPlaying, animTimeline, animationTarget, animSpeed]);

  const animSample = useMemo(() => {
    if (!animTimeline || !animDockOpen) return null;
    return sampleRouteAtProgress(animTimeline, animProgress);
  }, [animTimeline, animDockOpen, animProgress]);

  const animTrailPath = useMemo(() => {
    if (!animTimeline || !animDockOpen || animProgress <= 0.002) return [];
    return sliceTrailToProgress(animTimeline, animProgress);
  }, [animTimeline, animDockOpen, animProgress]);

  // Active Takeout/GPX track 3D polyline
  const trackPoints: TrackPoint[] = useMemo(() => {
    if (!activeTrack) return [];
    return activeTrack.fullPoints?.length
      ? activeTrack.fullPoints
      : (activeTrack.sampledPoints ?? []);
  }, [activeTrack]);

  const lastTrackIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeTrack?.id || trackPoints.length < 2) {
      lastTrackIdRef.current = null;
      return;
    }
    if (lastTrackIdRef.current === activeTrack.id) return;
    lastTrackIdRef.current = activeTrack.id;
    const cam = computeBounds3DCamera(trackPoints, {tilt: 60, minRange: 1_500});
    if (cam) flyToCamera(cam, 1400);
  }, [activeTrack?.id, trackPoints, flyToCamera]);

  const activePlaybackPt =
    playbackIndex !== null && trackPoints[playbackIndex] ? trackPoints[playbackIndex] : null;

  // Camera changed listener
  const handleCameraChanged = useCallback(
    (ev: Map3DCameraChangedEvent) => {
      const {center: c, range, heading, tilt} = ev.detail;
      cameraRef.current = {
        center: {
          lat: typeof c.lat === 'number' ? c.lat : cameraRef.current.center.lat,
          lng: typeof c.lng === 'number' ? c.lng : cameraRef.current.center.lng,
          altitude: typeof c.altitude === 'number' ? c.altitude : 0,
        },
        range: Number.isFinite(range) ? range : cameraRef.current.range,
        tilt: Number.isFinite(tilt) ? tilt : cameraRef.current.tilt,
        heading: Number.isFinite(heading) ? heading : cameraRef.current.heading,
      };
      setHudHeading(normalizeHeading(cameraRef.current.heading));
      setHudTilt(Math.round(clampTilt(cameraRef.current.tilt)));
      onCameraSnapshot?.({
        center: {lat: cameraRef.current.center.lat, lng: cameraRef.current.center.lng},
        range: cameraRef.current.range,
        tilt: cameraRef.current.tilt,
        heading: cameraRef.current.heading,
      });
    },
    [onCameraSnapshot],
  );

  // Map click handler — reads exact 3D Earth surface coordinates AND native Google Maps placeId!
  const handleMapClick = useCallback(
    (ev: Map3DClickEvent) => {
      if (isOrbiting) {
        map3dRef.current?.stopCameraAnimation();
        setIsOrbiting(false);
      }
      if (animFollowCamera) {
        setAnimFollowCamera(false);
      }
      const pos = ev.detail?.position;
      if (!pos) return;
      const lat = typeof (pos as any).lat === 'function' ? (pos as any).lat() : Number(pos.lat);
      const lng = typeof (pos as any).lng === 'function' ? (pos as any).lng() : Number(pos.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      onMapPointClick({lat, lng}, ev.detail?.placeId);
    },
    [isOrbiting, onMapPointClick],
  );

  // HUD Actions
  const handleZoomStep = (factor: number) => {
    const c = cameraRef.current;
    flyToCamera(
      {
        center: c.center,
        range: clampRangeMeters(c.range * factor),
        tilt: c.tilt,
        heading: c.heading,
      },
      480,
      false,
    );
  };

  const handleResetNorth = () => {
    const c = cameraRef.current;
    flyToCamera(
      {
        center: c.center,
        range: c.range,
        tilt: c.tilt,
        heading: 0,
      },
      600,
      false,
    );
  };

  const handleCycleTilt = () => {
    const c = cameraRef.current;
    const nextTilt = c.tilt < 25 ? 62 : c.tilt < 70 ? 75 : 0;
    flyToCamera(
      {
        center: c.center,
        range: c.range,
        tilt: nextTilt,
        heading: c.heading,
      },
      650,
      false,
    );
  };

  const handleToggleOrbit = () => {
    const ctrl = map3dRef.current;
    if (!ctrl?.map3d) return;
    if (isOrbiting) {
      ctrl.stopCameraAnimation();
      setIsOrbiting(false);
      return;
    }
    const c = cameraRef.current;
    const orbitCam = {
      center: c.center,
      range: clampRangeMeters(Math.min(c.range, 6500)),
      tilt: Math.max(58, clampTilt(c.tilt)),
      heading: c.heading,
      roll: 0,
    };
    setIsOrbiting(true);
    try {
      ctrl.flyCameraAround({
        camera: orbitCam,
        durationMillis: 28000,
        repeatCount: Number.POSITIVE_INFINITY,
      });
    } catch {
      setIsOrbiting(false);
    }
  };

  const handleFrameTrip = () => {
    const filtered =
      activeDayFilter === 'all'
        ? waypoints
        : waypoints.filter((w) => w.dayNumber === activeDayFilter);
    const pts = (filtered.length > 0 ? filtered : waypoints).map((w) => ({
      lat: w.lat,
      lng: w.lng,
    }));
    const cam = computeBounds3DCamera(pts.length > 0 ? pts : [center], {
      tilt: EARTH_DEFAULT_TILT,
      heading: EARTH_DEFAULT_HEADING,
      minRange: 2_800,
    });
    if (cam) flyToCamera(cam, 1200, true);
  };

  const handleGlobeOverview = () => {
    const c = cameraRef.current;
    flyToCamera(
      {
        center: {lat: c.center.lat, lng: c.center.lng, altitude: 0},
        range: 9_500_000,
        tilt: 12,
        heading: 0,
      },
      1500,
      false,
    );
  };

  const initialCenter = useMemo(
    () => ({lat: center.lat, lng: center.lng, altitude: 0}),
    // Only capture initial center for defaultCenter
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialRange = useMemo(
    () => zoomToRangeMeters(zoom, center.lat),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <div className="relative w-full h-full" data-testid="earth-3d-container">
      <Map3D
        ref={map3dRef}
        id="viamap-earth-3d"
        className="w-full h-full"
        mode={earthStyle === 'satellite' ? MapMode.SATELLITE : MapMode.HYBRID}
        defaultCenter={initialCenter}
        defaultRange={initialRange}
        defaultTilt={EARTH_DEFAULT_TILT}
        defaultHeading={EARTH_DEFAULT_HEADING}
        defaultRoll={0}
        gestureHandling={GestureHandling.GREEDY}
        defaultUIHidden={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onCameraChanged={handleCameraChanged}
        onClick={handleMapClick}
        onSteadyChange={(ev) => {
          if (ev.detail.isSteady) setIsInitialLoading(false);
        }}
        onError={() => {
          setIsInitialLoading(false);
          onErrorFallback?.();
        }}
      >
        {/* Active Computed Route + Distinct Alternative Options (unselected underneath, selected on top) */}
        {renderedRouteOptionLines.map((line) => (
          <Polyline3D
            key={`route-opt-3d-${line.id}-${line.isSelected ? 'active' : 'alt'}`}
            path={line.path}
            strokeColor={line.isSelected ? line.color : `${line.color}CC`}
            outerColor="#0F1012"
            strokeWidth={
              line.isSelected
                ? line.isFlight
                  ? 6.5
                  : 8
                : line.isFlight
                  ? 4.2
                  : 5.5
            }
            outerWidth={line.isFlight ? 0 : line.isSelected ? 0.3 : 0.22}
            altitudeMode={line.isFlight ? 'ABSOLUTE' : 'CLAMP_TO_GROUND'}
            geodesic={false}
            drawsOccludedSegments={true}
          />
        ))}

        {/* Outbound (Aller) & Return (Retour) Solved Road Polylines & Kink-Free Laterally Separated 3D Flight Arcs */}
        {terminalConnections.map((conn) => (
          <React.Fragment key={`terminal-3d-${conn.id}`}>
            <Polyline3D
              path={conn.path}
              strokeColor={conn.color}
              outerColor="#0F1012"
              strokeWidth={conn.isLongFlight ? 5.5 : 6}
              outerWidth={conn.isLongFlight ? 0 : 0.28}
              altitudeMode={conn.isLongFlight ? 'ABSOLUTE' : 'CLAMP_TO_GROUND'}
              geodesic={false}
              drawsOccludedSegments={true}
            />
            {conn.isLongFlight && conn.midPoint && (
              <Marker3D
                position={{
                  lat: conn.midPoint.lat,
                  lng: conn.midPoint.lng,
                  altitude: (conn.midPoint.altitude ?? 0) + 1200,
                }}
                altitudeMode="ABSOLUTE"
                label={`✈ ${conn.id === 'outbound' ? 'Aller' : 'Retour'} · ${Math.round(conn.distKm).toLocaleString('fr-CA')} km (${conn.durationLabel})`}
                title={`${conn.label} — Cliquer pour ouvrir le voyage`}
                collisionBehavior="OPTIONAL_AND_HIDES_LOWER_PRIORITY"
                onClick={() => onSelectTripRoute?.()}
              >
                <Pin
                  background={conn.color}
                  borderColor="#FFFFFF"
                  glyphColor="#0F1012"
                  glyphText="✈"
                  scale={1.04}
                />
              </Marker3D>
            )}
          </React.Fragment>
        ))}

        {/* Intra-trip 3D Elevated Flight Arcs */}
        {dayFlightArcs.map((arc) => (
          <React.Fragment key={`day-flight-3d-${arc.key}`}>
            <Polyline3D
              path={arc.path}
              strokeColor={arc.color}
              outerColor="#0F1012"
              strokeWidth={arc.isFocused ? 5.5 : 3.5}
              outerWidth={0}
              altitudeMode="ABSOLUTE"
              geodesic={false}
              drawsOccludedSegments={true}
            />
            <Marker3D
              position={{
                lat: arc.midPoint.lat,
                lng: arc.midPoint.lng,
                altitude: (arc.midPoint.altitude ?? 0) + 800,
              }}
              altitudeMode="ABSOLUTE"
              label={`✈ J${arc.dayNum} · ${Math.round(arc.distKm)} km`}
              title={`Vol Jour ${arc.dayNum} (${Math.round(arc.distKm)} km)`}
              collisionBehavior="OPTIONAL_AND_HIDES_LOWER_PRIORITY"
              onClick={() => onSelectTripRoute?.()}
            >
              <Pin
                background={arc.color}
                borderColor="#FFFFFF"
                glyphColor="#0F1012"
                glyphText="✈"
                scale={0.96}
              />
            </Marker3D>
          </React.Fragment>
        ))}

        {/* Trip Day Polylines following HIGH_QUALITY road geometry */}
        {dayLines.map((dl) => (
          <Polyline3D
            key={`day-3d-${dl.dayNum}`}
            path={dl.path}
            strokeColor={dl.color}
            outerColor="#0F1012"
            strokeWidth={dl.isFocused ? 7 : 4}
            outerWidth={dl.isFocused ? 0.28 : 0.18}
            altitudeMode="CLAMP_TO_GROUND"
            geodesic={false}
            drawsOccludedSegments={true}
          />
        ))}

        {/* Multimodal Car -> P+R / Stationnement -> Walking/Transit final approach segments */}
        {multimodalSegments.map((mm) => (
          <React.Fragment key={mm.key}>
            <Polyline3D
              path={mm.finalPath}
              strokeColor={mm.color}
              outerColor="#0F1012"
              strokeWidth={mm.isFocused ? 6.5 : 3.5}
              outerWidth={0.28}
              altitudeMode="CLAMP_TO_GROUND"
              geodesic={false}
              drawsOccludedSegments={true}
            />
            <Marker3D
              position={{
                lat: mm.transferPoint.lat,
                lng: mm.transferPoint.lng,
                altitude: 35,
              }}
              altitudeMode="RELATIVE_TO_GROUND"
              extruded={true}
              label={mm.finalMode === 'TRANSIT' ? 'P+R → Transit' : 'Parking → À pied'}
              title={mm.label}
              collisionBehavior="OPTIONAL_AND_HIDES_LOWER_PRIORITY"
              onClick={() => onSelectTripRoute?.()}
            >
              <Pin
                background={mm.color}
                borderColor="#0F1012"
                glyphColor="#0F1012"
                glyphText="P"
                scale={0.88}
              />
            </Marker3D>
          </React.Fragment>
        ))}

        {/* Silky TravelBoast-style Glowing Progressive Animated Trail & Moving 3D Vehicle */}
        {animDockOpen && animTrailPath.length >= 2 && animationTarget && (
          <Polyline3D
            path={animTrailPath}
            strokeColor="#FFFFFF"
            outerColor={animationTarget.color}
            strokeWidth={animationTarget.isFlight ? 6.5 : 8}
            outerWidth={animationTarget.isFlight ? 0 : 0.42}
            altitudeMode={animationTarget.isFlight ? 'ABSOLUTE' : 'CLAMP_TO_GROUND'}
            geodesic={false}
            drawsOccludedSegments={true}
          />
        )}
        {animDockOpen && animSample && animationTarget && (
          <Marker3D
            position={{
              lat: animSample.position.lat,
              lng: animSample.position.lng,
              altitude: animationTarget.isFlight ? (animSample.position.altitude ?? 0) + 250 : 62,
            }}
            altitudeMode={animationTarget.isFlight ? 'ABSOLUTE' : 'RELATIVE_TO_GROUND'}
            extruded={!animationTarget.isFlight}
            label={`${animSample.coveredKm.toFixed(1)} km`}
            title={`Animation · ${animationTarget.label}`}
            collisionBehavior="REQUIRED"
          >
            <Pin
              background={animationTarget.color}
              borderColor="#FFFFFF"
              glyphColor="#0F1012"
              glyphText={getAnimatedModeVehicleGlyph(animationTarget.mode)}
              scale={1.3}
            />
          </Marker3D>
        )}

        {/* Recorded Takeout/GPX Track in 3D */}
        {trackPoints.length >= 2 && (
          <Polyline3D
            path={trackPoints.map((p) => ({lat: p.lat, lng: p.lng}))}
            strokeColor="#F28B82"
            outerColor="#0F1012"
            strokeWidth={6}
            outerWidth={0.28}
            altitudeMode="CLAMP_TO_GROUND"
            drawsOccludedSegments={false}
          />
        )}

        {activePlaybackPt && (
          <Marker3D
            position={{lat: activePlaybackPt.lat, lng: activePlaybackPt.lng, altitude: 45}}
            altitudeMode="RELATIVE_TO_GROUND"
            extruded={true}
            title="Position GPS"
          >
            <Pin background="#F28B82" borderColor="#0F1012" glyphColor="#0F1012" scale={0.95} />
          </Marker3D>
        )}

        {/* Measure 3D Line & Markers */}
        {measurePoints.length >= 2 && (
          <Polyline3D
            path={measurePoints}
            strokeColor="#A8C7FA"
            outerColor="#0F1012"
            strokeWidth={5}
            outerWidth={0.25}
            altitudeMode="CLAMP_TO_GROUND"
            geodesic={true}
            drawsOccludedSegments={false}
          />
        )}
        {measurePoints.map((pt, idx) => (
          <Marker3D
            key={`m3d-${idx}`}
            position={{lat: pt.lat, lng: pt.lng, altitude: 25}}
            altitudeMode="RELATIVE_TO_GROUND"
            extruded={true}
            title={`Mesure ${idx + 1}`}
          >
            <Pin
              background="#8AB4F8"
              borderColor="#0F1012"
              glyphColor="#0F1012"
              glyphText={String(idx + 1)}
              scale={0.85}
            />
          </Marker3D>
        ))}

        {/* Multi-Point Circuit 3D Line & Numbered Pins */}
        {circuitPoints.length >= 2 && (
          <Polyline3D
            path={circuitPoints.map((p) => ({lat: p.lat, lng: p.lng}))}
            strokeColor="#D7AEFB"
            outerColor="#0F1012"
            strokeWidth={6}
            outerWidth={0.25}
            altitudeMode="CLAMP_TO_GROUND"
            geodesic={true}
            drawsOccludedSegments={false}
          />
        )}
        {circuitPoints.map((pt, idx) => (
          <Marker3D
            key={`c3d-${pt.id}`}
            position={{lat: pt.lat, lng: pt.lng, altitude: 45}}
            altitudeMode="RELATIVE_TO_GROUND"
            extruded={true}
            title={`Étape ${idx + 1} : ${pt.label}`}
          >
            <Pin
              background="#D7AEFB"
              borderColor="#0F1012"
              glyphColor="#0F1012"
              glyphText={String(idx + 1)}
              scale={1.05}
            />
          </Marker3D>
        ))}

        {/* Departure Origin 3D Pin */}
        {departureOrigin &&
          typeof departureOrigin.lat === 'number' &&
          typeof departureOrigin.lng === 'number' && (
            <Marker3D
              position={{lat: departureOrigin.lat, lng: departureOrigin.lng, altitude: 55}}
              altitudeMode="RELATIVE_TO_GROUND"
              extruded={true}
              label={`Départ · ${departureOrigin.label.split(',')[0].trim()}`}
              title={`Point de départ : ${departureOrigin.label}`}
            >
              <Pin
                background="#137333"
                borderColor="#FFFFFF"
                glyphColor="#FFFFFF"
                glyphText="D"
                scale={1.1}
              />
            </Marker3D>
          )}

        {/* User GPS Position 3D Marker */}
        {userPos && (
          <Marker3D
            position={{lat: userPos.lat, lng: userPos.lng, altitude: 30}}
            altitudeMode="RELATIVE_TO_GROUND"
            extruded={true}
            title="Votre position GPS"
          >
            <Pin background="#4285F4" borderColor="#FFFFFF" glyphColor="#FFFFFF" scale={0.9} />
          </Marker3D>
        )}

        {/* Dropped Pin in 3D */}
        {droppedPin && !measureMode && !circuitMode && (
          <Marker3D
            position={{lat: droppedPin.lat, lng: droppedPin.lng, altitude: 45}}
            altitudeMode="RELATIVE_TO_GROUND"
            extruded={true}
            title="Lieu sélectionné"
          >
            <Pin background="#EA4335" borderColor="#FFFFFF" glyphColor="#FFFFFF" scale={1.1} />
          </Marker3D>
        )}

        {/* Selected Searched Place from Omnibox */}
        {selectedPlace &&
          typeof selectedPlace.lat === 'number' &&
          typeof selectedPlace.lng === 'number' && (
            <Marker3D
              position={{lat: selectedPlace.lat, lng: selectedPlace.lng, altitude: 55}}
              altitudeMode="RELATIVE_TO_GROUND"
              extruded={true}
              label={selectedPlace.label.split(',')[0].trim()}
              title={selectedPlace.label}
              onClick={onSelectSearchedPlacePin}
            >
              <Pin
                background="#4285F4"
                borderColor="#FFFFFF"
                glyphColor="#FFFFFF"
                scale={1.2}
              />
            </Marker3D>
          )}

        {/* Clickable Trip Pins for ALL user trips (each colored with its unique trip color; clicking opens that trip's page) */}
        {tripMapPins.map((pin) => {
          // If the trip is active and already displays multiple waypoint pins, only show the trip badge when zoomed out OR for inactive trips
          if (pin.isActive && waypoints.length > 0) return null;
          return (
            <Marker3D
              key={`trip-pin-3d-${pin.trip.id}`}
              position={{
                lat: pin.position.lat,
                lng: pin.position.lng,
                altitude: 75,
              }}
              altitudeMode="RELATIVE_TO_GROUND"
              extruded={true}
              label={`✈ ${pin.trip.title.slice(0, 26)}`}
              title={`Ouvrir le voyage : ${pin.trip.title} (${pin.trip.destination})`}
              collisionBehavior="REQUIRED"
              onClick={() => onSelectTripFromMap?.(pin.trip.id)}
            >
              <Pin
                background={pin.color}
                borderColor="#FFFFFF"
                glyphColor="#0F1012"
                glyphText="V"
                scale={1.22}
              />
            </Marker3D>
          );
        })}

        {/* Trip Waypoint Extruded 3D Pins — numbered per step (J1.1, J1.2, H, ✈), fanned out & staggered so markers NEVER stack */}
        {spreadWaypointMarkers.map((item) => {
          const wp = item.waypoint;
          const isHighlighted = highlightedWaypointId === wp.id || openWaypointId === wp.id;
          const isDayDimmed =
            activeDayFilter !== 'all' && wp.dayNumber !== activeDayFilter && !isHighlighted;
          const dayColor = getTripDayColor(activeTripId, allTrips, wp.dayNumber, 'dark');

          return (
            <Marker3D
              key={wp.id}
              position={{
                lat: item.lat,
                lng: item.lng,
                altitude: isHighlighted
                  ? item.altitude + 28
                  : isDayDimmed
                    ? 22
                    : item.altitude,
              }}
              altitudeMode="RELATIVE_TO_GROUND"
              extruded={true}
              label={isDayDimmed ? undefined : item.shortLabel}
              title={`Jour ${wp.dayNumber} · Étape ${item.stepNumberInDay}${wp.startTime ? ` (${wp.startTime})` : ''} — ${wp.name}`}
              collisionBehavior={
                isHighlighted ? 'REQUIRED' : 'OPTIONAL_AND_HIDES_LOWER_PRIORITY'
              }
              onClick={() => onSelectWaypointPin(wp.id)}
            >
              <Pin
                scale={
                  isHighlighted
                    ? 1.26
                    : item.isLodging || item.isFlight
                      ? 1.12
                      : isDayDimmed
                        ? 0.78
                        : 1
                }
                background={item.isFlight ? '#D7AEFB' : dayColor}
                glyphColor="#0F1012"
                borderColor={isHighlighted ? '#FFFFFF' : activeTripColor}
                glyphText={item.glyphText}
              />
            </Marker3D>
          );
        })}
      </Map3D>

      {/* Non-blocking subtle loading indicator while Google Earth 3D streams initial tiles */}
      {isInitialLoading && (
        <div
          data-testid="earth-3d-loading"
          className="pointer-events-none absolute top-[64px] left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border-hi)] shadow-[var(--shadow)] text-[12px] font-medium text-[var(--tx)]"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--blue)]" />
          <span>Chargement Google Earth 3D...</span>
        </div>
      )}

      {/* Sleek Google Earth 3D Camera Controls HUD (Bottom-Right, cleanly above AI Assistant FAB) */}
      <div
        data-testid="earth-3d-hud"
        aria-label="Contrôles caméra 3D Google Earth"
        className="absolute right-3 sm:right-4 bottom-[194px] min-[760px]:bottom-[84px] z-20 flex flex-col items-center gap-1.5"
      >
        <div className="bg-[var(--surface)]/92 backdrop-blur-md border border-[var(--border)] rounded-[20px] shadow-[var(--shadow)] p-1 flex flex-col items-center gap-0.5">
          {/* Live Rotating Compass / North Reset */}
          <button
            type="button"
            onClick={handleResetNorth}
            data-testid="earth-3d-compass"
            title={`Réorienter plein Nord (${Math.round(hudHeading)}°)`}
            aria-label="Réorienter la carte plein Nord"
            className="w-8 h-8 rounded-[12px] flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)] g-tap g-focus"
          >
            <Compass
              className="w-4 h-4 transition-transform duration-150"
              style={{transform: `rotate(${-hudHeading}deg)`}}
            />
          </button>

          {/* 3D Tilt Angle Toggle (3D 62° → Horizon 75° → Zénith 0°) */}
          <button
            type="button"
            onClick={handleCycleTilt}
            data-testid="earth-3d-tilt"
            title={`Inclinaison 3D actuelle : ${hudTilt}° (cliquer pour basculer 3D / Horizon / Zénith)`}
            aria-label="Changer l'inclinaison 3D"
            className={`w-8 h-8 rounded-[12px] flex items-center justify-center text-[10.5px] font-bold tabular-nums g-tap g-focus ${
              hudTilt > 10
                ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                : 'text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)]'
            }`}
          >
            {hudTilt <= 10 ? '2D' : `${hudTilt}°`}
          </button>

          {/* 360° Orbital Fly-Around Tour */}
          <button
            type="button"
            onClick={handleToggleOrbit}
            data-testid="earth-3d-orbit"
            aria-pressed={isOrbiting}
            title={isOrbiting ? 'Arrêter la rotation 360°' : 'Survol orbital 360° en 3D'}
            aria-label={isOrbiting ? 'Arrêter le survol 360 degrés' : 'Lancer un survol 360 degrés'}
            className={`w-8 h-8 rounded-[12px] flex items-center justify-center g-tap g-focus ${
              isOrbiting
                ? 'bg-[var(--blue-solid)] text-[var(--on-blue)]'
                : 'text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)]'
            }`}
          >
            <Orbit className={`w-4 h-4 ${isOrbiting ? 'animate-spin' : ''}`} />
          </button>

          <div className="w-5 h-px bg-[var(--border)] my-0.5" />

          {/* Zoom In / Zoom Out */}
          <button
            type="button"
            onClick={() => handleZoomStep(0.55)}
            data-testid="earth-3d-zoom-in"
            title="Zoomer en 3D"
            aria-label="Zoomer en 3D"
            className="w-8 h-8 rounded-[12px] flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)] g-tap g-focus"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleZoomStep(1.8)}
            data-testid="earth-3d-zoom-out"
            title="Dézoomer en 3D"
            aria-label="Dézoomer en 3D"
            className="w-8 h-8 rounded-[12px] flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)] g-tap g-focus"
          >
            <Minus className="w-4 h-4" />
          </button>

          <div className="w-5 h-px bg-[var(--border)] my-0.5" />

          {/* Frame Active Trip in 3D */}
          <button
            type="button"
            onClick={handleFrameTrip}
            data-testid="earth-3d-frame-trip"
            title="Recadrer sur le voyage en 3D"
            aria-label="Recadrer sur les étapes du voyage"
            className="w-8 h-8 rounded-[12px] flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--blue)] hover:bg-[var(--surface-2)] g-tap g-focus"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          {/* Full Planet Earth Orbital View */}
          <button
            type="button"
            onClick={handleGlobeOverview}
            data-testid="earth-3d-globe"
            title="Vue Globe Terre entière"
            aria-label="Vue Globe Terre entière"
            className="w-8 h-8 rounded-[12px] flex items-center justify-center text-[var(--tx-2)] hover:text-[var(--blue)] hover:bg-[var(--surface-2)] g-tap g-focus"
          >
            <Globe2 className="w-4 h-4" />
          </button>
        </div>
      </div>
      {/* TravelBoast / Mapbox-Style 60fps 3D Route Animation Launcher & Floating Cinema Dock */}
      {animTimeline && animationTarget && !animDockOpen && (
        <button
          type="button"
          data-testid="route-animation-start-btn"
          onClick={() => {
            animProgressRef.current = 0;
            animCamStateRef.current.initialized = false;
            setAnimDockOpen(true);
            setAnimProgress(0);
            setAnimPlaying(true);
            setAnimFollowCamera(true);
          }}
          className="absolute bottom-[138px] min-[760px]:bottom-[84px] right-3 min-[760px]:right-[72px] z-20 h-9 px-3.5 rounded-full bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-hi)] hover:border-[var(--blue)] text-[var(--tx)] shadow-[var(--shadow)] inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap g-tap g-focus"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--blue)]" />
          <span>Animer le trajet 3D</span>
        </button>
      )}

      {animTimeline && animationTarget && animDockOpen && (
        <div
          data-testid="route-animation-dock"
          aria-label="Lecteur d'animation du trajet 3D"
          className="absolute bottom-[138px] min-[760px]:bottom-[84px] right-3 min-[760px]:right-[72px] z-30 w-[calc(100vw-24px)] max-w-[356px] bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border-hi)] rounded-[20px] shadow-[var(--shadow)] px-3.5 py-2.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-6 h-6 rounded-full flex items-center justify-center text-[13px] shrink-0"
                style={{backgroundColor: `${animationTarget.color}28`}}
              >
                {getAnimatedModeVehicleGlyph(animationTarget.mode)}
              </span>
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-[var(--tx)] truncate">
                  {animationTarget.label}
                </p>
                <p className="text-[10.5px] text-[var(--tx-3)] tabular-nums">
                  {animSample ? animSample.coveredKm.toFixed(1) : '0.0'} /{' '}
                  {animTimeline.totalKm.toFixed(1)} km · {Math.round(animProgress * 100)}%
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setAnimPlaying(false);
                setAnimDockOpen(false);
                setAnimDayOverride(null);
                setAnimScope('auto');
              }}
              aria-label="Fermer l'animation"
              className="w-6 h-6 rounded-full text-[var(--tx-3)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)] inline-flex items-center justify-center shrink-0 g-tap"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Quick Scope Switcher: Aller / Jours / Retour / Tout */}
          {(outboundConn || returnConn || dayLines.length > 0) && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {(outboundConn || returnConn) && (
                <button
                  type="button"
                  onClick={() => {
                    setAnimScope('full');
                    setAnimDayOverride(null);
                    animProgressRef.current = 0;
                    animCamStateRef.current.initialized = false;
                    setAnimProgress(0);
                    setAnimPlaying(true);
                  }}
                  className={`h-6 px-2 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 g-tap ${
                    animScope === 'full'
                      ? 'bg-[var(--blue-solid)] text-[var(--on-blue)]'
                      : 'bg-[var(--surface-2)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                  }`}
                >
                  Tout
                </button>
              )}
              {outboundConn && (
                <button
                  type="button"
                  data-testid="route-anim-scope-outbound"
                  onClick={() => {
                    setAnimScope('outbound');
                    setAnimDayOverride(null);
                    animProgressRef.current = 0;
                    animCamStateRef.current.initialized = false;
                    setAnimProgress(0);
                    setAnimPlaying(true);
                  }}
                  className={`h-6 px-2 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 g-tap ${
                    animScope === 'outbound'
                      ? 'bg-[var(--purple-bg)] text-[var(--purple)] border border-[var(--purple)]/40'
                      : 'bg-[var(--surface-2)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                  }`}
                >
                  {outboundConn.isLongFlight ? '✈ Aller' : 'Aller'}
                </button>
              )}
              {dayLines.map((dl) => (
                <button
                  key={`anim-d-${dl.dayNum}`}
                  type="button"
                  onClick={() => {
                    setAnimScope('day');
                    setAnimDayOverride(dl.dayNum);
                    animProgressRef.current = 0;
                    animCamStateRef.current.initialized = false;
                    setAnimProgress(0);
                    setAnimPlaying(true);
                  }}
                  className={`h-6 px-2 rounded-full text-[10.5px] font-semibold tabular-nums whitespace-nowrap shrink-0 g-tap ${
                    animScope === 'day' && animDayOverride === dl.dayNum
                      ? 'bg-[var(--blue-bg)] text-[var(--blue)] border border-[var(--blue)]/40'
                      : 'bg-[var(--surface-2)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                  }`}
                >
                  J{dl.dayNum}
                </button>
              ))}
              {returnConn && (
                <button
                  type="button"
                  data-testid="route-anim-scope-return"
                  onClick={() => {
                    setAnimScope('return');
                    setAnimDayOverride(null);
                    animProgressRef.current = 0;
                    animCamStateRef.current.initialized = false;
                    setAnimProgress(0);
                    setAnimPlaying(true);
                  }}
                  className={`h-6 px-2 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 g-tap ${
                    animScope === 'return'
                      ? 'bg-[var(--amber-bg)] text-[var(--amber)] border border-[var(--amber)]/40'
                      : 'bg-[var(--surface-2)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                  }`}
                >
                  {returnConn.isLongFlight ? '✈ Retour' : 'Retour'}
                </button>
              )}
            </div>
          )}

          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(animProgress * 1000)}
            aria-label="Progression de l'animation du trajet"
            onChange={(e) => {
              const val = Number(e.target.value) / 1000;
              animProgressRef.current = val;
              setAnimPlaying(false);
              setAnimProgress(val);
            }}
            className="w-full accent-[var(--blue-solid)] h-1.5 cursor-pointer"
          />

          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="route-animation-play-toggle"
                onClick={() => {
                  if (animProgress >= 0.995) {
                    animProgressRef.current = 0;
                    animCamStateRef.current.initialized = false;
                    setAnimProgress(0);
                  }
                  setAnimPlaying((p) => !p);
                }}
                className="h-7 px-3 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[11.5px] font-semibold inline-flex items-center gap-1 g-tap"
              >
                {animPlaying ? (
                  <>
                    <Pause className="w-3 h-3" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3" />
                    {animProgress >= 0.995 ? 'Rejouer' : 'Lire'}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  animProgressRef.current = 0;
                  animCamStateRef.current.initialized = false;
                  setAnimProgress(0);
                  setAnimPlaying(true);
                }}
                aria-label="Redémarrer l'animation"
                className="w-7 h-7 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center g-tap"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              {([1, 2, 4] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setAnimSpeed(spd)}
                  className={`h-7 px-2 rounded-full text-[11px] font-semibold tabular-nums g-tap ${
                    animSpeed === spd
                      ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                      : 'bg-[var(--surface-2)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                  }`}
                >
                  {spd}×
                </button>
              ))}
              <button
                type="button"
                onClick={() => setAnimFollowCamera((v) => !v)}
                aria-pressed={animFollowCamera}
                title={animFollowCamera ? 'Suivi caméra 3D actif' : 'Caméra libre'}
                aria-label={animFollowCamera ? 'Désactiver le suivi caméra 3D' : 'Activer le suivi caméra 3D'}
                className={`w-7 h-7 rounded-full border inline-flex items-center justify-center g-tap ${
                  animFollowCamera
                    ? 'bg-[var(--blue-bg)] border-[var(--blue)]/40 text-[var(--blue)]'
                    : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-3)] hover:text-[var(--tx)]'
                }`}
              >
                {animFollowCamera ? (
                  <Video className="w-3.5 h-3.5" />
                ) : (
                  <VideoOff className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
