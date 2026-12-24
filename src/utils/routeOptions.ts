import type {
  LatLngPoint,
  ModeQuickEstimate,
  RouteCostItem,
  RouteOptionDetail,
  TravelMode,
} from '../types/travel';

export interface RawAlternativeRouteInput {
  distanceMeters: number;
  durationMillis: number;
  usedSdkMode: string;
  description?: string;
  stepsSummary?: string[];
  path?: LatLngPoint[];
}

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

export const ROUTE_OPTION_PALETTE_DARK = ['#A8C7FA', '#34D399', '#C084FC'] as const;
export const ROUTE_OPTION_PALETTE_LIGHT = ['#0B57D0', '#137333', '#7E22CE'] as const;

export function getRouteOptionColor(index: number, theme: 'dark' | 'light' = 'dark'): string {
  const palette = theme === 'dark' ? ROUTE_OPTION_PALETTE_DARK : ROUTE_OPTION_PALETTE_LIGHT;
  return palette[Math.abs(index) % palette.length];
}

function haversineApproxKm(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Detects sparse station-to-station straight chords (common on Google Transit regional/rail routes)
 * that visibly cut across fields, forests, or rivers instead of following real corridors.
 */
export function hasSparseStraightJumps(
  pts: LatLngPoint[],
  distanceMeters?: number,
): boolean {
  if (!pts || pts.length < 2) return true;
  const distKm =
    typeof distanceMeters === 'number' && distanceMeters > 0
      ? distanceMeters / 1000
      : haversineApproxKm(pts[0], pts[pts.length - 1]);
  if (distKm < 1.2) return false;

  let maxJumpKm = 0;
  for (let i = 1; i < pts.length; i++) {
    const segKm = haversineApproxKm(pts[i - 1], pts[i]);
    if (segKm > maxJumpKm) maxJumpKm = segKm;
  }

  // Long straight chord between vertices (> 4 km single straight segment or > 25% of a >= 5 km route)
  if (maxJumpKm >= 4.0) return true;
  if (distKm >= 5 && maxJumpKm >= Math.max(1.8, distKm * 0.22)) return true;
  // Severely undersampled polyline for its distance
  if (distKm >= 10 && pts.length < Math.min(24, Math.ceil(distKm * 0.7))) return true;
  return false;
}

/**
 * Creates a smooth laterally bowed flight path for alternative flight options (e.g., 1-stop / comfort)
 * so multiple flight options appear as visually distinct arcs on the map while pinned to the same endpoints.
 */
export function buildBowedFlightAlternativePath(
  primaryPath: LatLngPoint[] | undefined,
  bowFactor = 0.11,
): LatLngPoint[] | undefined {
  if (!primaryPath || primaryPath.length < 3) return primaryPath;
  const start = primaryPath[0];
  const end = primaryPath[primaryPath.length - 1];
  const dLat = end.lat - start.lat;
  const dLng = end.lng - start.lng;
  const span = Math.hypot(dLat, dLng);
  if (span < 0.05) return primaryPath;
  // Perpendicular unit vector scaled by span * bowFactor
  const perpLat = (-dLng / span) * span * bowFactor;
  const perpLng = (dLat / span) * span * bowFactor;
  const n = primaryPath.length - 1;
  return primaryPath.map((pt, i) => {
    if (i === 0 || i === n) return pt;
    const t = i / n;
    const weight = Math.sin(Math.PI * t);
    return {
      lat: Math.max(-85, Math.min(85, pt.lat + perpLat * weight)),
      lng: pt.lng + perpLng * weight,
    };
  });
}

/**
 * Returns true when two route polylines diverge noticeably so rendering both simultaneously
 * adds real spatial clarity instead of stacking identical lines on top of each other.
 */
export function arePathsVisuallyDistinct(
  a: LatLngPoint[] | undefined,
  b: LatLngPoint[] | undefined,
): boolean {
  if (!a || !b || a.length < 2 || b.length < 2) return false;
  const sampleFracs = [0.25, 0.5, 0.75];
  const routeSpanKm = Math.max(0.5, haversineApproxKm(a[0], a[a.length - 1]));
  const thresholdKm = Math.max(0.08, Math.min(2.5, routeSpanKm * 0.015));
  for (const frac of sampleFracs) {
    const ptA = a[Math.min(a.length - 1, Math.floor((a.length - 1) * frac))];
    const ptB = b[Math.min(b.length - 1, Math.floor((b.length - 1) * frac))];
    if (haversineApproxKm(ptA, ptB) >= thresholdKm) {
      return true;
    }
  }
  return false;
}

/**
 * Normalizes and validates a route duration in milliseconds so that a fallback
 * to DRIVING/BICYCLING road geometry NEVER leaks car speed into Bike/Walk/Hike/Transit times.
 */
export function normalizeModeDurationMillis(
  requestedMode: TravelMode,
  usedSdkMode: string | undefined,
  distanceMeters: number,
  rawDurationMillis: number | undefined,
  elevationGainM?: number,
): {durationMillis: number; wasRecalculated: boolean} {
  const safeDistM = Math.max(50, Number(distanceMeters) || 0);
  const km = safeDistM / 1000;
  const rawMs = typeof rawDurationMillis === 'number' && Number.isFinite(rawDurationMillis) ? rawDurationMillis : 0;
  const climbM = typeof elevationGainM === 'number' && Number.isFinite(elevationGainM) ? Math.max(0, elevationGainM) : 0;

  const expectedSdkMode =
    requestedMode === 'HIKING' ? 'WALKING' : requestedMode;
  const modeMatched =
    !usedSdkMode ||
    usedSdkMode.toUpperCase() === expectedSdkMode ||
    (requestedMode === 'DRIVING' && usedSdkMode.toUpperCase() === 'DRIVE') ||
    (requestedMode === 'BICYCLING' && usedSdkMode.toUpperCase() === 'BICYCLE') ||
    (requestedMode === 'WALKING' && usedSdkMode.toUpperCase() === 'WALK');

  const rawSpeedKmh = rawMs > 0 ? km / (rawMs / MS_PER_HOUR) : 0;

  if (requestedMode === 'BICYCLING') {
    // Realistic cycling avg speed: ~17.5 km/h urban/mixed, ~16.5 km/h long distance, plus ~1 min per 12m climb.
    // Any API duration implying > 26 km/h or < 6 km/h (or obtained from DRIVING fallback) is corrected.
    if (modeMatched && rawMs > 0 && rawSpeedKmh >= 6 && rawSpeedKmh <= 26) {
      return {durationMillis: Math.round(rawMs), wasRecalculated: false};
    }
    const avgKmh = km > 45 ? 16.5 : 17.5;
    const climbMin = climbM / 12;
    const estMin = Math.max(2, (km / avgKmh) * 60 + climbMin);
    return {durationMillis: Math.round(estMin * MS_PER_MINUTE), wasRecalculated: true};
  }

  if (requestedMode === 'WALKING') {
    // Realistic walking speed: ~4.8 km/h; anything > 6.8 km/h means bike/car duration leaked in.
    if (modeMatched && rawMs > 0 && rawSpeedKmh >= 2.2 && rawSpeedKmh <= 6.8) {
      return {durationMillis: Math.round(rawMs), wasRecalculated: false};
    }
    const estMin = Math.max(1, (km / 4.8) * 60);
    return {durationMillis: Math.round(estMin * MS_PER_MINUTE), wasRecalculated: true};
  }

  if (requestedMode === 'HIKING') {
    // Naismith hiking pace: ~3.8 km/h + 1 min per 8m elevation gain.
    const climbMin = climbM / 8;
    if (modeMatched && rawMs > 0 && rawSpeedKmh >= 1.8 && rawSpeedKmh <= 5.5 && climbM === 0) {
      return {durationMillis: Math.round(rawMs), wasRecalculated: false};
    }
    const estMin = Math.max(5, (km / 3.8) * 60 + climbMin);
    return {durationMillis: Math.round(estMin * MS_PER_MINUTE), wasRecalculated: true};
  }

  if (requestedMode === 'TRANSIT') {
    if (modeMatched && rawMs > 0 && rawSpeedKmh >= 5 && rawSpeedKmh <= 240) {
      return {durationMillis: Math.round(rawMs), wasRecalculated: false};
    }
    // Regional transit/rail estimate with boarding buffer when Google Transit has no coverage
    const avgKmh = km > 80 ? 68 : km > 20 ? 38 : 22;
    const waitMin = km > 60 ? 18 : 9;
    const estMin = Math.max(10, (km / avgKmh) * 60 + waitMin);
    return {durationMillis: Math.round(estMin * MS_PER_MINUTE), wasRecalculated: true};
  }

  if (requestedMode === 'FLIGHT') {
    if (rawMs >= 35 * MS_PER_MINUTE) {
      return {durationMillis: Math.round(rawMs), wasRecalculated: false};
    }
    const flightMin = Math.max(50, (km / 780) * 60 + 35);
    return {durationMillis: Math.round(flightMin * MS_PER_MINUTE), wasRecalculated: true};
  }

  // DRIVING
  if (modeMatched && rawMs > 0 && rawSpeedKmh >= 8 && rawSpeedKmh <= 145) {
    return {durationMillis: Math.round(rawMs), wasRecalculated: false};
  }
  const avgKmh = km > 80 ? 88 : km > 20 ? 64 : 36;
  const estMin = Math.max(2, (km / avgKmh) * 60);
  return {durationMillis: Math.round(estMin * MS_PER_MINUTE), wasRecalculated: true};
}

export function formatCadCompact(amountCad: number): string {
  const safe = Math.max(0, Math.round(amountCad));
  if (safe === 0) return '0 $';
  return `~${safe} $ CAD`;
}

export function formatCadMini(amountCad: number): string {
  const safe = Math.max(0, Math.round(amountCad));
  if (safe === 0) return '0 $';
  return `~${safe} $`;
}

export function formatDurationShort(ms: number): string {
  const totalMin = Math.max(1, Math.round(ms / MS_PER_MINUTE));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

function estimateDrivingCost(km: number, includeTolls: boolean): {
  totalCad: number;
  breakdown: RouteCostItem[];
} {
  // ~8.2 L/100 km * 1.65 $ CAD/L ≈ 0.135 $/km
  const fuelCad = Math.max(1, Math.round(km * 0.135));
  const tollsCad = includeTolls && km > 75 ? Math.round(km * 0.045) : 0;
  const parkingCad = km >= 6 && km <= 180 ? 6 : 0;
  const breakdown: RouteCostItem[] = [
    {label: 'Carburant estimé', amountCad: fuelCad, note: '~8,2 L/100 km'},
  ];
  if (tollsCad > 0) {
    breakdown.push({label: 'Péages / ponts', amountCad: tollsCad});
  }
  if (parkingCad > 0) {
    breakdown.push({label: 'Stationnement (est.)', amountCad: parkingCad});
  }
  return {
    totalCad: fuelCad + tollsCad + parkingCad,
    breakdown,
  };
}

function estimateTransitCost(km: number, tier: 'standard' | 'rail' | 'bus'): {
  totalCad: number;
  rangeCad: [number, number];
  breakdown: RouteCostItem[];
} {
  if (km <= 22) {
    const fare = tier === 'rail' ? 6 : 4;
    return {
      totalCad: fare,
      rangeCad: [Math.max(3, fare - 1), fare + 2],
      breakdown: [{label: 'Titre urbain (aller)', amountCad: fare, note: 'Métro / bus / tram'}],
    };
  }
  const perKm = tier === 'rail' ? 0.21 : tier === 'bus' ? 0.13 : 0.17;
  const base = tier === 'rail' ? 14 : tier === 'bus' ? 9 : 11;
  const totalCad = Math.max(6, Math.round(base + km * perKm));
  return {
    totalCad,
    rangeCad: [Math.max(5, Math.round(totalCad * 0.8)), Math.round(totalCad * 1.25)],
    breakdown: [
      {
        label:
          tier === 'rail'
            ? 'Billet train / express'
            : tier === 'bus'
              ? 'Billet autocar économique'
              : 'Billet transport combiné',
        amountCad: totalCad,
      },
    ],
  };
}

function estimateFlightCost(km: number, tier: 'direct' | 'economy_stop' | 'flex'): {
  totalCad: number;
  rangeCad: [number, number];
  breakdown: RouteCostItem[];
} {
  // Realistic one-way flight estimate in $ CAD by distance band
  const baseDirect =
    km < 700
      ? 165
      : km < 1800
        ? Math.round(180 + (km - 700) * 0.11)
        : km < 4500
          ? Math.round(310 + (km - 1800) * 0.085)
          : Math.round(480 + (km - 4500) * 0.06);

  if (tier === 'economy_stop') {
    const fare = Math.max(115, Math.round(baseDirect * 0.78));
    return {
      totalCad: fare,
      rangeCad: [Math.round(fare * 0.82), Math.round(fare * 1.22)],
      breakdown: [
        {label: 'Billet éco (1 escale)', amountCad: fare, note: 'Bagage personnel inclus'},
        {label: 'Transfert aéroport (est.)', amountCad: 15},
      ],
    };
  }
  if (tier === 'flex') {
    const fare = Math.round(baseDirect * 1.22);
    const bag = 45;
    return {
      totalCad: fare + bag,
      rangeCad: [Math.round((fare + bag) * 0.88), Math.round((fare + bag) * 1.2)],
      breakdown: [
        {label: 'Billet direct modifiable', amountCad: fare},
        {label: 'Bagage cabine + soute', amountCad: bag},
      ],
    };
  }
  return {
    totalCad: baseDirect,
    rangeCad: [Math.round(baseDirect * 0.82), Math.round(baseDirect * 1.28)],
    breakdown: [
      {label: 'Billet vol direct (est.)', amountCad: baseDirect, note: 'Aller simple $ CAD'},
      {label: 'Transfert aéroport (est.)', amountCad: 15},
    ],
  };
}

/**
 * Builds compact time + price estimates across all 6 modes for the mode-selector strip
 * so users can compare Voiture, Transports, À pied, Rando, Vélo & Avion at a glance.
 */
export function buildModeComparisonStrip(params: {
  roadDistanceMeters: number;
  directDistanceKm?: number;
  activeMode: TravelMode;
  activeDurationMillis: number;
  elevationGainM?: number;
}): Record<TravelMode, ModeQuickEstimate> {
  const roadM = Math.max(100, params.roadDistanceMeters);
  const roadKm = roadM / 1000;
  const airKm = Math.max(0.1, params.directDistanceKm ?? roadKm * 0.84);
  const elev = params.elevationGainM;

  const modes: TravelMode[] = ['DRIVING', 'TRANSIT', 'WALKING', 'HIKING', 'BICYCLING', 'FLIGHT'];
  const out = {} as Record<TravelMode, ModeQuickEstimate>;

  for (const mode of modes) {
    const distForModeM = mode === 'FLIGHT' ? airKm * 1000 : roadM;
    const durationMillis =
      mode === params.activeMode
        ? params.activeDurationMillis
        : normalizeModeDurationMillis(mode, undefined, distForModeM, undefined, elev).durationMillis;

    let estimatedCostCad = 0;
    let feasible = true;
    if (mode === 'DRIVING') {
      estimatedCostCad = estimateDrivingCost(roadKm, true).totalCad;
      feasible = roadKm <= 4500;
    } else if (mode === 'TRANSIT') {
      estimatedCostCad = estimateTransitCost(roadKm, 'standard').totalCad;
      feasible = roadKm <= 2500;
    } else if (mode === 'BICYCLING') {
      estimatedCostCad = 0;
      feasible = roadKm <= 350;
    } else if (mode === 'WALKING') {
      estimatedCostCad = 0;
      feasible = roadKm <= 60;
    } else if (mode === 'HIKING') {
      estimatedCostCad = 0;
      feasible = roadKm <= 60;
    } else if (mode === 'FLIGHT') {
      estimatedCostCad = estimateFlightCost(airKm, 'direct').totalCad;
      feasible = airKm >= 180;
    }

    out[mode] = {
      mode,
      durationMillis,
      estimatedCostCad,
      costLabel: formatCadMini(estimatedCostCad),
      feasible,
    };
  }

  return out;
}

/**
 * Produces 2 to 3 clean, distinct, selectable route options with realistic duration,
 * distance, price ($ CAD), breakdown, and optional alternative polylines for ANY travel mode.
 */
export function buildTravelModeOptions(params: {
  travelMode: TravelMode;
  primaryDistanceMeters: number;
  primaryDurationMillis: number;
  usedSdkMode?: string;
  elevationGainM?: number;
  co2Kg?: number;
  stepsSummary?: string[];
  primaryPath?: LatLngPoint[];
  rawAlternatives?: RawAlternativeRouteInput[];
}): RouteOptionDetail[] {
  const {
    travelMode,
    primaryDistanceMeters,
    usedSdkMode,
    elevationGainM,
    stepsSummary,
    primaryPath,
    rawAlternatives = [],
  } = params;

  const primaryNorm = normalizeModeDurationMillis(
    travelMode,
    usedSdkMode,
    primaryDistanceMeters,
    params.primaryDurationMillis,
    elevationGainM,
  );
  const km = Math.max(0.05, primaryDistanceMeters / 1000);
  const alt1 = rawAlternatives[1];
  const alt2 = rawAlternatives[2];

  if (travelMode === 'DRIVING') {
    const fastCost = estimateDrivingCost(km, true);
    const co2Fast = Math.max(0.1, Math.round(km * 0.19 * 10) / 10);

    const opt1: RouteOptionDetail = {
      id: 'drive-fast',
      title: 'Rapide',
      badge: 'Recommandé',
      subtitle: 'Axes principaux les plus rapides',
      travelMode: 'DRIVING',
      distanceMeters: primaryDistanceMeters,
      durationMillis: primaryNorm.durationMillis,
      estimatedCostCad: fastCost.totalCad,
      costRangeCad: [Math.max(1, Math.round(fastCost.totalCad * 0.85)), Math.round(fastCost.totalCad * 1.2)],
      costLabel: formatCadCompact(fastCost.totalCad),
      costBreakdown: fastCost.breakdown,
      co2Kg: co2Fast,
      highlights: ['Tracé routier réel', `${co2Fast} kg CO₂`],
      stepsSummary,
      path: primaryPath,
      isRealAlternative: true,
    };

    const altDistM = alt1?.distanceMeters ?? Math.round(primaryDistanceMeters * 1.08);
    const altDurMs = alt1
      ? normalizeModeDurationMillis('DRIVING', alt1.usedSdkMode, altDistM, alt1.durationMillis).durationMillis
      : Math.round(primaryNorm.durationMillis * 1.14);
    const altKm = altDistM / 1000;
    const ecoCost = estimateDrivingCost(altKm, false);
    const opt2: RouteOptionDetail = {
      id: 'drive-eco',
      title: alt1 ? 'Alternative' : 'Sans péage',
      badge: 'Économique',
      subtitle: alt1 ? 'Variante routière calculée' : 'Évite péages & axes rapides',
      travelMode: 'DRIVING',
      distanceMeters: altDistM,
      durationMillis: altDurMs,
      estimatedCostCad: ecoCost.totalCad,
      costRangeCad: [Math.max(1, Math.round(ecoCost.totalCad * 0.85)), Math.round(ecoCost.totalCad * 1.15)],
      costLabel: formatCadCompact(ecoCost.totalCad),
      costBreakdown: ecoCost.breakdown,
      co2Kg: Math.max(0.1, Math.round(altKm * 0.175 * 10) / 10),
      highlights: ['Sans péage', 'Éco-conduite'],
      stepsSummary: alt1?.stepsSummary ?? stepsSummary,
      path: alt1?.path ?? primaryPath,
      isRealAlternative: Boolean(alt1),
    };

    const options: RouteOptionDetail[] = [opt1, opt2];

    if (alt2 || km >= 45) {
      const shareCost = Math.max(4, Math.round(fastCost.totalCad / 2));
      const d3 = alt2?.distanceMeters ?? primaryDistanceMeters;
      const t3 = alt2
        ? normalizeModeDurationMillis('DRIVING', alt2.usedSdkMode, d3, alt2.durationMillis).durationMillis
        : Math.round(primaryNorm.durationMillis * 1.05);
      options.push({
        id: 'drive-carpool',
        title: 'Covoiturage',
        badge: 'Partagé',
        subtitle: 'Frais partagés à 2+ voyageurs',
        travelMode: 'DRIVING',
        distanceMeters: d3,
        durationMillis: t3,
        estimatedCostCad: shareCost,
        costLabel: formatCadCompact(shareCost),
        costBreakdown: [{label: 'Part carburant + péages (÷2)', amountCad: shareCost}],
        co2Kg: Math.max(0.1, Math.round((co2Fast / 2) * 10) / 10),
        highlights: ['-50% coût & CO₂', 'Même trajet'],
        stepsSummary: alt2?.stepsSummary ?? stepsSummary,
        path: alt2?.path ?? primaryPath,
        isRealAlternative: Boolean(alt2),
      });
    }

    return options;
  }

  if (travelMode === 'BICYCLING') {
    const kcal = Math.max(25, Math.round(km * 32 + (elevationGainM ?? 0) * 0.35));
    const opt1: RouteOptionDetail = {
      id: 'bike-standard',
      title: 'Vélo perso',
      badge: 'Recommandé',
      subtitle: 'Allure ~17 km/h sur axes cyclables',
      travelMode: 'BICYCLING',
      distanceMeters: primaryDistanceMeters,
      durationMillis: primaryNorm.durationMillis,
      estimatedCostCad: 0,
      costLabel: '0 $',
      costBreakdown: [{label: 'Vélo personnel', amountCad: 0, note: 'Gratuit'}],
      co2Kg: 0,
      calories: kcal,
      elevationGainM,
      highlights: ['0 $', `${kcal} kcal`, ...(elevationGainM ? [`+${elevationGainM} m D+`] : [])],
      stepsSummary,
      path: primaryPath,
      isRealAlternative: true,
    };

    const ebikeDurationMs = Math.max(
      2 * MS_PER_MINUTE,
      Math.round(primaryNorm.durationMillis * 0.76),
    );
    const ebikeRental = km <= 12 ? 6 : km <= 35 ? 16 : 32;
    const opt2: RouteOptionDetail = {
      id: 'bike-ebike',
      title: 'Vélo électrique',
      badge: 'Rapide',
      subtitle: 'Assistance ~22 km/h · libre-service / loc.',
      travelMode: 'BICYCLING',
      distanceMeters: primaryDistanceMeters,
      durationMillis: ebikeDurationMs,
      estimatedCostCad: ebikeRental,
      costRangeCad: [Math.max(4, Math.round(ebikeRental * 0.7)), Math.round(ebikeRental * 1.4)],
      costLabel: formatCadCompact(ebikeRental),
      costBreakdown: [
        {
          label: km <= 12 ? 'Trajet BIXI / VAE libre-service' : 'Location vélo électrique (est.)',
          amountCad: ebikeRental,
        },
      ],
      co2Kg: 0,
      calories: Math.round(kcal * 0.55),
      elevationGainM,
      highlights: ['-24% de temps', 'Côtes faciles'],
      stepsSummary,
      path: primaryPath,
      isRealAlternative: false,
    };

    const scenicDistM = alt1?.distanceMeters ?? Math.round(primaryDistanceMeters * 1.1);
    const scenicDurMs = alt1
      ? normalizeModeDurationMillis('BICYCLING', alt1.usedSdkMode, scenicDistM, alt1.durationMillis, elevationGainM).durationMillis
      : Math.round(primaryNorm.durationMillis * 1.12);
    const opt3: RouteOptionDetail = {
      id: 'bike-scenic',
      title: 'Voies calmes',
      badge: 'Confort',
      subtitle: 'Privilégie pistes cyclables et rues apaisées',
      travelMode: 'BICYCLING',
      distanceMeters: scenicDistM,
      durationMillis: scenicDurMs,
      estimatedCostCad: 0,
      costLabel: '0 $',
      costBreakdown: [{label: 'Vélo personnel', amountCad: 0}],
      co2Kg: 0,
      calories: Math.round(kcal * 1.08),
      elevationGainM,
      highlights: ['0 $', 'Moins de trafic'],
      stepsSummary: alt1?.stepsSummary ?? stepsSummary,
      path: alt1?.path ?? primaryPath,
      isRealAlternative: Boolean(alt1),
    };

    return [opt1, opt2, opt3];
  }

  if (travelMode === 'TRANSIT') {
    const stdCost = estimateTransitCost(km, 'standard');
    const co2Transit = Math.max(0.1, Math.round(km * 0.045 * 10) / 10);
    const opt1: RouteOptionDetail = {
      id: 'transit-primary',
      title: km <= 25 ? 'Direct' : 'Express',
      badge: 'Recommandé',
      subtitle: km <= 25 ? 'Métro, tram ou bus direct' : 'Liaison rapide avec peu de correspondances',
      travelMode: 'TRANSIT',
      distanceMeters: primaryDistanceMeters,
      durationMillis: primaryNorm.durationMillis,
      estimatedCostCad: stdCost.totalCad,
      costRangeCad: stdCost.rangeCad,
      costLabel: formatCadCompact(stdCost.totalCad),
      costBreakdown: stdCost.breakdown,
      co2Kg: co2Transit,
      highlights: [`${co2Transit} kg CO₂`, 'Sans stationnement'],
      stepsSummary,
      path: primaryPath,
      isRealAlternative: true,
    };

    const busCost = estimateTransitCost(km, 'bus');
    const busDistM = alt1?.distanceMeters ?? Math.round(primaryDistanceMeters * 1.04);
    const busDurMs = alt1
      ? normalizeModeDurationMillis('TRANSIT', alt1.usedSdkMode, busDistM, alt1.durationMillis).durationMillis
      : Math.round(primaryNorm.durationMillis * 1.18);
    const opt2: RouteOptionDetail = {
      id: 'transit-bus',
      title: km <= 25 ? 'Bus local' : 'Autocar éco',
      badge: 'Économique',
      subtitle: km <= 25 ? 'Alternative de surface fréquente' : 'Tarif réduit, trajet un peu plus long',
      travelMode: 'TRANSIT',
      distanceMeters: busDistM,
      durationMillis: busDurMs,
      estimatedCostCad: busCost.totalCad,
      costRangeCad: busCost.rangeCad,
      costLabel: formatCadCompact(busCost.totalCad),
      costBreakdown: busCost.breakdown,
      co2Kg: Math.max(0.1, Math.round(km * 0.06 * 10) / 10),
      highlights: ['Tarif doux', 'Départs fréquents'],
      stepsSummary: alt1?.stepsSummary ?? stepsSummary,
      path: alt1?.path ?? primaryPath,
      isRealAlternative: Boolean(alt1),
    };

    const options = [opt1, opt2];
    if (km > 25) {
      const railCost = estimateTransitCost(km, 'rail');
      options.push({
        id: 'transit-rail',
        title: 'Train confort',
        badge: 'Confort',
        subtitle: 'Centre-ville à centre-ville sans trafic',
        travelMode: 'TRANSIT',
        distanceMeters: primaryDistanceMeters,
        durationMillis: Math.max(15 * MS_PER_MINUTE, Math.round(primaryNorm.durationMillis * 0.88)),
        estimatedCostCad: railCost.totalCad,
        costRangeCad: railCost.rangeCad,
        costLabel: formatCadCompact(railCost.totalCad),
        costBreakdown: railCost.breakdown,
        co2Kg: Math.max(0.1, Math.round(km * 0.025 * 10) / 10),
        highlights: ['Faible CO₂', 'Centre-à-centre'],
        stepsSummary,
        path: primaryPath,
        isRealAlternative: false,
      });
    }
    return options;
  }

  if (travelMode === 'WALKING' || travelMode === 'HIKING') {
    const gain = elevationGainM ?? 0;
    const difficulty =
      km > 14 || gain > 700 ? 'Soutenu' : km > 6 || gain > 280 ? 'Modéré' : 'Facile';
    const walkDirectMs = normalizeModeDurationMillis(
      'WALKING',
      usedSdkMode,
      primaryDistanceMeters,
      params.primaryDurationMillis,
      gain,
    ).durationMillis;
    const hikeMs = Math.max(
      walkDirectMs + 4 * MS_PER_MINUTE,
      normalizeModeDurationMillis('HIKING', undefined, primaryDistanceMeters, undefined, gain)
        .durationMillis,
    );
    const fastWalkMs = Math.max(2 * MS_PER_MINUTE, Math.round(walkDirectMs * 0.82));
    const kcalWalk = Math.max(15, Math.round(km * 58 + gain * 0.4));
    const kcalHike = Math.max(30, Math.round(km * 68 + gain * 0.6));
    const stepsCount = Math.round(km * 1320);

    const opt1: RouteOptionDetail = {
      id: 'walk-direct',
      title: 'Marche directe',
      badge: 'Recommandé',
      subtitle: 'Allure urbaine ~4,8 km/h',
      travelMode: 'WALKING',
      distanceMeters: primaryDistanceMeters,
      durationMillis: walkDirectMs,
      estimatedCostCad: 0,
      costLabel: '0 $',
      costBreakdown: [{label: 'Marche à pied', amountCad: 0, note: 'Gratuit'}],
      co2Kg: 0,
      calories: kcalWalk,
      elevationGainM: gain || undefined,
      highlights: [
        '0 $',
        `${stepsCount.toLocaleString('fr-CA')} pas`,
        ...(gain ? [`+${gain} m D+`] : []),
      ],
      stepsSummary,
      path: primaryPath,
      isRealAlternative: true,
    };

    const hikeDistM = alt1?.distanceMeters ?? primaryDistanceMeters;
    const hikeDurFromAlt = alt1
      ? Math.max(
          walkDirectMs + 3 * MS_PER_MINUTE,
          normalizeModeDurationMillis('HIKING', undefined, hikeDistM, undefined, gain).durationMillis,
        )
      : hikeMs;
    const opt2: RouteOptionDetail = {
      id: 'walk-hike',
      title: `Randonnée · ${difficulty}`,
      badge: 'Rando',
      subtitle: gain > 0 ? `Allure sentier avec +${gain} m D+` : 'Allure sentier ~3,8 km/h',
      travelMode: 'HIKING',
      distanceMeters: hikeDistM,
      durationMillis: hikeDurFromAlt,
      estimatedCostCad: 0,
      costLabel: '0 $',
      costBreakdown: [
        {label: 'Sentier libre / parc', amountCad: 0, note: 'Vérifier droits Sépaq / parc'},
      ],
      co2Kg: 0,
      calories: kcalHike,
      elevationGainM: gain || undefined,
      highlights: ['0 $', difficulty, ...(gain ? [`+${gain} m D+`] : []), `${kcalHike} kcal`],
      stepsSummary: alt1?.stepsSummary ?? stepsSummary,
      path: alt1?.path ?? primaryPath,
      isRealAlternative: Boolean(alt1),
    };

    const opt3DistM = alt2?.distanceMeters ?? primaryDistanceMeters;
    const opt3DurMs = alt2
      ? normalizeModeDurationMillis('WALKING', alt2.usedSdkMode, opt3DistM, alt2.durationMillis)
          .durationMillis
      : fastWalkMs;
    const opt3: RouteOptionDetail = {
      id: 'walk-fast',
      title: alt2 ? 'Variante piétonne' : 'Allure sportive',
      badge: alt2 ? 'Alternative' : 'Rapide',
      subtitle: alt2 ? 'Autre chemin piéton calculé' : 'Marche rapide / fast-hiking ~5,8 km/h',
      travelMode: 'WALKING',
      distanceMeters: opt3DistM,
      durationMillis: opt3DurMs,
      estimatedCostCad: 0,
      costLabel: '0 $',
      costBreakdown: [{label: 'Marche / sentier libre', amountCad: 0}],
      co2Kg: 0,
      calories: Math.round(kcalWalk * 1.12),
      elevationGainM: gain || undefined,
      highlights: ['0 $', alt2 ? 'Autre parcours' : '-18% de temps'],
      stepsSummary: alt2?.stepsSummary ?? stepsSummary,
      path: alt2?.path ?? primaryPath,
      isRealAlternative: Boolean(alt2),
    };

    return [opt1, opt2, opt3];
  }

  // FLIGHT
  const directCost = estimateFlightCost(km, 'direct');
  const stopCost = estimateFlightCost(km, 'economy_stop');
  const flexCost = estimateFlightCost(km, 'flex');
  const checkinBufferMs = km >= 2500 ? 150 * MS_PER_MINUTE : 120 * MS_PER_MINUTE;
  const co2 = params.co2Kg ?? Math.max(45, Math.round(km * 0.115));

  return [
    {
      id: 'flight-direct',
      title: 'Vol direct',
      badge: 'Recommandé',
      subtitle: `Vol ${formatDurationShort(primaryNorm.durationMillis)} · Porte-à-porte ${formatDurationShort(primaryNorm.durationMillis + checkinBufferMs)}`,
      travelMode: 'FLIGHT',
      distanceMeters: primaryDistanceMeters,
      durationMillis: primaryNorm.durationMillis,
      doorToDoorMillis: primaryNorm.durationMillis + checkinBufferMs,
      estimatedCostCad: directCost.totalCad,
      costRangeCad: directCost.rangeCad,
      costLabel: formatCadCompact(directCost.totalCad),
      costBreakdown: directCost.breakdown,
      co2Kg: co2,
      highlights: ['Sans escale', `Enreg. -${km >= 2500 ? '2h30' : '2h'}`, `${co2} kg CO₂`],
      stepsSummary,
      path: primaryPath,
      isRealAlternative: true,
    },
    {
      id: 'flight-eco',
      title: 'Éco · 1 escale',
      badge: 'Moins cher',
      subtitle: 'Tarif optimisé avec correspondance courte',
      travelMode: 'FLIGHT',
      distanceMeters: Math.round(primaryDistanceMeters * 1.08),
      durationMillis: primaryNorm.durationMillis + 135 * MS_PER_MINUTE,
      doorToDoorMillis: primaryNorm.durationMillis + 135 * MS_PER_MINUTE + checkinBufferMs,
      estimatedCostCad: stopCost.totalCad,
      costRangeCad: stopCost.rangeCad,
      costLabel: formatCadCompact(stopCost.totalCad),
      costBreakdown: stopCost.breakdown,
      co2Kg: Math.round(co2 * 1.15),
      highlights: ['~22% moins cher', '1 escale'],
      stepsSummary,
      path: buildBowedFlightAlternativePath(primaryPath, 0.12),
      isRealAlternative: true,
    },
    {
      id: 'flight-flex',
      title: 'Direct + Bagage',
      badge: 'Confort',
      subtitle: 'Bagage cabine + soute inclus, billet modifiable',
      travelMode: 'FLIGHT',
      distanceMeters: primaryDistanceMeters,
      durationMillis: primaryNorm.durationMillis,
      doorToDoorMillis: primaryNorm.durationMillis + checkinBufferMs,
      estimatedCostCad: flexCost.totalCad,
      costRangeCad: flexCost.rangeCad,
      costLabel: formatCadCompact(flexCost.totalCad),
      costBreakdown: flexCost.breakdown,
      co2Kg: co2,
      highlights: ['Bagage soute inclus', 'Modifiable'],
      stepsSummary,
      path: buildBowedFlightAlternativePath(primaryPath, -0.07),
      isRealAlternative: false,
    },
  ];
}
