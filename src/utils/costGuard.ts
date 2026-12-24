export type BillableMetricKey =
  | 'ai_chat'
  | 'ai_grounding'
  | 'ai_embedding'
  | 'maps_3d_load'
  | 'maps_2d_load'
  | 'maps_place_details'
  | 'maps_place_photo'
  | 'maps_routes';

export interface MetricPricingSpec {
  key: BillableMetricKey;
  labelFr: string;
  /** Monthly free threshold before billable usage starts (Google Maps free tiers, etc.). */
  freeMonthlyLimit: number;
  /** Conservative USD cost per single billable unit above freeMonthlyLimit. */
  usdPerUnit: number;
}

export const METRIC_PRICING: Record<BillableMetricKey, MetricPricingSpec> = {
  // Gemini Flash (gemini-helium) average turn (~2.5k input + ~1k output tokens)
  ai_chat: {
    key: 'ai_chat',
    labelFr: 'Messages IA (Gemini Flash)',
    freeMonthlyLimit: 0,
    usdPerUnit: 0.0025,
  },
  // Grounding with Google Search / Google Maps (~$0.035/req conservative)
  ai_grounding: {
    key: 'ai_grounding',
    labelFr: 'Vérifications Web / Maps IA',
    freeMonthlyLimit: 0,
    usdPerUnit: 0.035,
  },
  // Embeddings (gemini-embedding-2)
  ai_embedding: {
    key: 'ai_embedding',
    labelFr: 'Recherche sémantique',
    freeMonthlyLimit: 0,
    usdPerUnit: 0.0005,
  },
  // Google Maps Photorealistic 3D Maps (Enterprise: 1,000 free/month, then ~$0.007/load)
  maps_3d_load: {
    key: 'maps_3d_load',
    labelFr: 'Chargements Google Earth 3D',
    freeMonthlyLimit: 1000,
    usdPerUnit: 0.007,
  },
  // Google Maps 2D Dynamic Map (Essentials: 10,000 free/month, then ~$0.007/load)
  maps_2d_load: {
    key: 'maps_2d_load',
    labelFr: 'Chargements Maps 2D',
    freeMonthlyLimit: 10000,
    usdPerUnit: 0.007,
  },
  // Places API (New) Details / Search (Pro/Enterprise: 1,000 conservative free/month, ~$0.025/req)
  maps_place_details: {
    key: 'maps_place_details',
    labelFr: 'Fiches lieux Google Places',
    freeMonthlyLimit: 1000,
    usdPerUnit: 0.025,
  },
  // Places API (New) Photo Media (1,000 free/month, ~$0.007/photo)
  maps_place_photo: {
    key: 'maps_place_photo',
    labelFr: 'Photos Google Places',
    freeMonthlyLimit: 1000,
    usdPerUnit: 0.007,
  },
  // Routes API Essentials (10,000 free/month, ~$0.005/route)
  maps_routes: {
    key: 'maps_routes',
    labelFr: 'Calculs d’itinéraires Routes API',
    freeMonthlyLimit: 10000,
    usdPerUnit: 0.005,
  },
};

export interface MonthlyBudgetState {
  monthKey: string; // YYYY-MM
  monthlyCapUsd: number;
  ecoMode: boolean;
  counts: Record<BillableMetricKey, number>;
  updatedAt: string;
}

export interface MetricBreakdownItem {
  key: BillableMetricKey;
  labelFr: string;
  count: number;
  freeLimit: number;
  billableCount: number;
  estimatedUsd: number;
}

export interface BudgetSummary {
  monthKey: string;
  monthlyCapUsd: number;
  ecoMode: boolean;
  estimatedSpendUsd: number;
  remainingUsd: number;
  percentUsed: number;
  /** True when spend >= 80% of cap: disables paid grounding & extra photos to preserve budget. */
  strictConservation: boolean;
  /** True when estimatedSpendUsd >= monthlyCapUsd: hard-blocks paid server API calls. */
  hardBlocked: boolean;
  breakdown: MetricBreakdownItem[];
}

export const DEFAULT_MONTHLY_CAP_USD = 5;

export function getMonthKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function createEmptyCounts(): Record<BillableMetricKey, number> {
  return {
    ai_chat: 0,
    ai_grounding: 0,
    ai_embedding: 0,
    maps_3d_load: 0,
    maps_2d_load: 0,
    maps_place_details: 0,
    maps_place_photo: 0,
    maps_routes: 0,
  };
}

export function createDefaultBudgetState(
  monthKey = getMonthKey(),
  monthlyCapUsd = DEFAULT_MONTHLY_CAP_USD,
): MonthlyBudgetState {
  return {
    monthKey,
    monthlyCapUsd: clampMonthlyCap(monthlyCapUsd),
    ecoMode: true,
    counts: createEmptyCounts(),
    updatedAt: new Date().toISOString(),
  };
}

export function clampMonthlyCap(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_MONTHLY_CAP_USD;
  return Math.round(Math.max(1, Math.min(100, raw)) * 100) / 100;
}

export function normalizeBudgetState(
  raw: Partial<MonthlyBudgetState> | null | undefined,
  currentMonthKey = getMonthKey(),
): MonthlyBudgetState {
  const base = createDefaultBudgetState(
    currentMonthKey,
    typeof raw?.monthlyCapUsd === 'number' ? raw.monthlyCapUsd : DEFAULT_MONTHLY_CAP_USD,
  );
  base.ecoMode = typeof raw?.ecoMode === 'boolean' ? raw.ecoMode : true;

  // Automatically reset counters on calendar month rollover while preserving cap & ecoMode
  if (raw?.monthKey === currentMonthKey && raw.counts && typeof raw.counts === 'object') {
    for (const key of Object.keys(base.counts) as BillableMetricKey[]) {
      const val = Number((raw.counts as Record<string, unknown>)[key]);
      if (Number.isFinite(val) && val > 0) {
        base.counts[key] = Math.floor(val);
      }
    }
  }
  return base;
}

export function computeBudgetSummary(state: MonthlyBudgetState): BudgetSummary {
  const breakdown: MetricBreakdownItem[] = [];
  let totalUsd = 0;

  for (const key of Object.keys(METRIC_PRICING) as BillableMetricKey[]) {
    const spec = METRIC_PRICING[key];
    const count = Math.max(0, Math.floor(Number(state.counts[key]) || 0));
    const billableCount = Math.max(0, count - spec.freeMonthlyLimit);
    const estimatedUsd = Math.round(billableCount * spec.usdPerUnit * 10000) / 10000;
    totalUsd += estimatedUsd;
    breakdown.push({
      key,
      labelFr: spec.labelFr,
      count,
      freeLimit: spec.freeMonthlyLimit,
      billableCount,
      estimatedUsd,
    });
  }

  const estimatedSpendUsd = Math.round(totalUsd * 1000) / 1000;
  const cap = clampMonthlyCap(state.monthlyCapUsd);
  const remainingUsd = Math.max(0, Math.round((cap - estimatedSpendUsd) * 1000) / 1000);
  const percentUsed = Math.min(100, Math.round((estimatedSpendUsd / cap) * 100));

  return {
    monthKey: state.monthKey,
    monthlyCapUsd: cap,
    ecoMode: state.ecoMode,
    estimatedSpendUsd,
    remainingUsd,
    percentUsed,
    strictConservation: percentUsed >= 80,
    hardBlocked: estimatedSpendUsd >= cap,
    breakdown,
  };
}

export function canSpendMetric(
  state: MonthlyBudgetState,
  metric: BillableMetricKey,
  units = 1,
): {allowed: boolean; reason?: string; summary: BudgetSummary} {
  const summary = computeBudgetSummary(state);
  const spec = METRIC_PRICING[metric];
  const currentCount = state.counts[metric] ?? 0;

  // Calls still strictly inside a Google Maps free monthly quota are always allowed ($0)
  if (spec.freeMonthlyLimit > 0 && currentCount + units <= spec.freeMonthlyLimit) {
    return {allowed: true, summary};
  }

  if (summary.hardBlocked) {
    return {
      allowed: false,
      reason: `Plafond mensuel atteint (${summary.estimatedSpendUsd.toFixed(2)} $ / ${summary.monthlyCapUsd.toFixed(2)} $). Ouvrez le panneau Budget API pour ajuster la limite ou attendre le mois prochain.`,
      summary,
    };
  }

  // In strict conservation (>= 80% of cap), block expensive grounding calls to stretch remaining budget for chat
  if (summary.strictConservation && metric === 'ai_grounding') {
    return {
      allowed: false,
      reason: 'Mode économie actif (80 % du plafond mensuel) : recherche web/Maps désactivée pour protéger votre limite.',
      summary,
    };
  }

  const projectedUsd = summary.estimatedSpendUsd + units * spec.usdPerUnit;
  if (projectedUsd > summary.monthlyCapUsd) {
    return {
      allowed: false,
      reason: `Cette action dépasserait votre plafond de ${summary.monthlyCapUsd.toFixed(2)} $/mois.`,
      summary,
    };
  }

  return {allowed: true, summary};
}

export function recordMetricUsage(
  state: MonthlyBudgetState,
  metric: BillableMetricKey,
  units = 1,
): MonthlyBudgetState {
  const safeUnits = Math.max(0, Math.floor(units));
  return {
    ...state,
    counts: {
      ...state.counts,
      [metric]: (state.counts[metric] ?? 0) + safeUnits,
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Decides whether a conversational turn genuinely needs a paid live grounding call
 * (Google Search / Maps Grounding) under Eco Mode ($5/month).
 * Skips paid grounding on simple itinerary edits, reordering, weather swaps, or draft tweaks.
 */
export function shouldUsePaidGroundingInEcoMode(
  latestPrompt: string,
  userTurnCount: number,
  ecoMode: boolean,
  strictConservation: boolean,
): 'none' | 'maps' | 'search' {
  if (strictConservation) return 'none';
  const lower = latestPrompt.toLowerCase();

  // Simple edits to existing trip never need expensive external grounding
  const isSimpleEdit =
    /\b(retire|supprime|enleve|enlève|déplace|deplace|inverse|allège|allege|raccourci|brouillon|renomme|change l'heure|décale|decale|moins cher|adapte.*météo|adapte.*meteo|optimise|finalise)\b/.test(
      lower,
    ) && !/\b(nouveau voyage|planifier un voyage|vol|train|tgv|prix|tarif|billet|hôtel|hotel)\b/.test(lower);

  if (isSimpleEdit) return 'none';

  // Explicit transport/pricing request → at most 1 Google Search grounding call
  if (/\b(vol|avion|train|tgv|prix|tarif|coût|cout|billet|compagnie|budget|comparer transports)\b/.test(lower)) {
    return 'search';
  }

  // First discovery / map-point / new place request → at most 1 Google Maps grounding call
  if (
    /\b(resto|restaurant|hôtel|hotel|hébergement|hebergement|rando|sentier|adresse|où dormir|ou dormir|où manger|ou manger|planifier un voyage|circuit)\b/.test(
      lower,
    )
  ) {
    return 'maps';
  }

  // Under Eco Mode, default follow-up turns rely on Gemini Flash-Lite / Flash built-in knowledge
  if (ecoMode) return 'none';
  return userTurnCount <= 1 ? 'maps' : 'none';
}

export const USD_TO_CAD_ESTIMATE = 1.4;

export interface TripCostSimulationInput {
  /** Number of AI exchanges while preparing & heavily reworking one trip (e.g. 25, 50, 100). */
  iterations: number;
  /** Eco mode routes light Q&A/tweaks to Flash-Lite and limits paid Web/Maps grounding. */
  ecoMode: boolean;
}

export interface TripCostSimulationResult {
  iterations: number;
  ecoMode: boolean;
  flashLiteTurns: number;
  flashTurns: number;
  groundingCalls: number;
  aiTokensCad: number;
  groundingCad: number;
  mapsAndWeatherCad: number;
  totalCad: number;
  tripsPer5Cad: number;
}

/**
 * Transparent CAD cost estimator for preparing & heavily reworking a single detailed trip.
 * - Gemini Flash-Lite (discovery Q&A, quick edits, extractions): ~$0.0005 USD / turn
 * - Gemini Flash (3-option deep drafts, multi-platform lodging/event synthesis): ~$0.0028 USD / turn
 * - Live Web/Maps Grounding: ~$0.035 USD / call (Eco mode caps to ~12% of turns, max 8; Standard ~65%)
 * - Google Earth 3D, Routes API, Places & Open-Meteo weather: $0 CAD within monthly free tiers.
 */
export function estimateDetailedTripCostCad(
  input: TripCostSimulationInput,
): TripCostSimulationResult {
  const iterations = Math.max(5, Math.min(300, Math.round(input.iterations)));
  const flashTurns = input.ecoMode
    ? Math.max(2, Math.round(iterations * 0.22))
    : Math.max(4, Math.round(iterations * 0.75));
  const flashLiteTurns = Math.max(0, iterations - flashTurns);
  const groundingCalls = input.ecoMode
    ? Math.min(8, Math.max(2, Math.round(iterations * 0.1)))
    : Math.max(4, Math.round(iterations * 0.6));

  const aiTokensUsd = flashLiteTurns * 0.0005 + flashTurns * 0.0028;
  const groundingUsd = groundingCalls * 0.035;

  const aiTokensCad = Math.round(aiTokensUsd * USD_TO_CAD_ESTIMATE * 100) / 100;
  const groundingCad = Math.round(groundingUsd * USD_TO_CAD_ESTIMATE * 100) / 100;
  const totalCad = Math.round((aiTokensCad + groundingCad) * 100) / 100;
  const tripsPer5Cad = totalCad > 0 ? Math.max(1, Math.floor(5 / totalCad)) : 50;

  return {
    iterations,
    ecoMode: input.ecoMode,
    flashLiteTurns,
    flashTurns,
    groundingCalls,
    aiTokensCad,
    groundingCad,
    mapsAndWeatherCad: 0,
    totalCad,
    tripsPer5Cad,
  };
}

