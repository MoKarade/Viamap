import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI} from '@google/genai';
import {
  canSpendMetric,
  clampMonthlyCap,
  computeBudgetSummary,
  getMonthKey,
  normalizeBudgetState,
  recordMetricUsage,
  shouldUsePaidGroundingInEcoMode,
  type BillableMetricKey,
  type MonthlyBudgetState,
} from './src/utils/costGuard';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Persistent monthly $5.00 API Cost Guard stored on server disk
const BUDGET_FILE = path.join(__dirname, '.viamap-budget.json');
let budgetState: MonthlyBudgetState = (() => {
  try {
    if (fs.existsSync(BUDGET_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BUDGET_FILE, 'utf8'));
      return normalizeBudgetState(parsed, getMonthKey());
    }
  } catch {
    // start fresh
  }
  return normalizeBudgetState(null, getMonthKey());
})();

function refreshBudgetMonth(): MonthlyBudgetState {
  const currentMonth = getMonthKey();
  if (budgetState.monthKey !== currentMonth) {
    budgetState = normalizeBudgetState(budgetState, currentMonth);
    persistBudgetState();
  }
  return budgetState;
}

function persistBudgetState(): void {
  try {
    fs.writeFileSync(BUDGET_FILE, JSON.stringify(budgetState, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only runtimes
  }
}

function checkAndReserveBudget(
  metric: BillableMetricKey,
  units = 1,
): {allowed: boolean; reason?: string} {
  refreshBudgetMonth();
  const verdict = canSpendMetric(budgetState, metric, units);
  if (!verdict.allowed) {
    return {allowed: false, reason: verdict.reason};
  }
  budgetState = recordMetricUsage(budgetState, metric, units);
  persistBudgetState();
  return {allowed: true};
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
  });
}

// Fast local store for lightweight research dossiers (replaces expensive $1+ deep-research agent)
const fastResearchDossiers = new Map<
  string,
  {
    id: string;
    status: 'completed' | 'failed';
    reportText: string;
    thoughts: string[];
    searchQueries: string[];
    citations: CitationItem[];
    error: string | null;
  }
>();

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

interface CitationItem {
  title: string;
  url: string;
  kind: 'web' | 'place';
  snippets?: string[];
}

function extractInteractionDetails(interaction: any): {
  text: string;
  thoughts: string[];
  citations: CitationItem[];
  searchQueries: string[];
} {
  let fullText = '';
  const thoughts: string[] = [];
  const searchQueries: string[] = [];
  const citationMap = new Map<string, CitationItem>();

  for (const step of interaction?.steps ?? []) {
    if (step.type === 'thought') {
      const summaryText = Array.isArray(step.summary)
        ? step.summary
            .filter((c: any) => c?.type === 'text' && typeof c.text === 'string')
            .map((c: any) => c.text)
            .join('')
        : '';
      if (summaryText.trim()) {
        thoughts.push(summaryText.trim());
      }
    } else if (step.type === 'google_search_call') {
      const queries = step.arguments?.queries ?? (step.arguments?.query ? [step.arguments.query] : []);
      for (const q of queries) {
        if (typeof q === 'string' && q.trim()) searchQueries.push(q.trim());
      }
    } else if (step.type === 'google_maps_result') {
      for (const res of step.result ?? []) {
        for (const place of res.places ?? []) {
          if (place?.url && typeof place.url === 'string') {
            const snippets = Array.isArray(place.review_snippets)
              ? place.review_snippets
                  .map((s: any) => (typeof s === 'string' ? s : s?.text ?? ''))
                  .filter(Boolean)
                  .slice(0, 2)
              : [];
            citationMap.set(place.url, {
              title: place.name || 'Lieu Google Maps',
              url: place.url,
              kind: 'place',
              snippets,
            });
          }
        }
      }
    } else if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          fullText += block.text;
          for (const ann of block.annotations ?? []) {
            if (ann?.type === 'place_citation' && ann.url && !citationMap.has(ann.url)) {
              const snippets = Array.isArray(ann.review_snippets)
                ? ann.review_snippets
                    .map((s: any) => (typeof s === 'string' ? s : s?.text ?? ''))
                    .filter(Boolean)
                    .slice(0, 2)
                : [];
              citationMap.set(ann.url, {
                title: ann.name || 'Lieu Google Maps',
                url: ann.url,
                kind: 'place',
                snippets,
              });
            } else if (ann?.type === 'url_citation' && ann.url && !citationMap.has(ann.url)) {
              citationMap.set(ann.url, {
                title: ann.title || ann.url,
                url: ann.url,
                kind: 'web',
              });
            }
          }
        }
      }
    }
  }

  if (!fullText && typeof interaction?.output_text === 'string') {
    fullText = interaction.output_text;
  }

  return {
    text: fullText.trim(),
    thoughts,
    citations: Array.from(citationMap.values()),
    searchQueries: Array.from(new Set(searchQueries)),
  };
}

function formatApiError(err: unknown): {
  status: number;
  message: string;
  code?: string;
  billingUrl?: string;
} {
  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const rawBody =
    errObj && typeof errObj.body === 'string'
      ? errObj.body
      : errObj && errObj.body && typeof errObj.body === 'object'
        ? JSON.stringify(errObj.body)
        : '';
  const statusCode =
    errObj && typeof errObj.statusCode === 'number' && Number.isFinite(errObj.statusCode)
      ? errObj.statusCode
      : undefined;
  const combined = `${rawMessage}\n${rawBody}`;
  const combinedLower = combined.toLowerCase();

  if (
    statusCode === 402 ||
    combined.includes('402') ||
    combinedLower.includes('prepayment credits') ||
    combinedLower.includes('credits are depleted')
  ) {
    return {
      status: 402,
      code: 'BILLING_402',
      billingUrl: 'https://aistudio.google.com/billing',
      message:
        'Crédits prépayés AI Studio épuisés (402). Ajoutez des fonds dans Google AI Studio Billing (ex. 5 $ CAD suffisent pour ~8 à 12 voyages très travaillés en Mode Éco) puis réessayez.',
    };
  }
  if (
    statusCode === 429 ||
    combined.includes('429') ||
    combined.includes('RESOURCE_EXHAUSTED')
  ) {
    return {
      status: 429,
      message:
        'Quota API Gemini atteint. Vérifiez votre clé API facturée dans Settings > Secrets ou réessayez dans un instant.',
    };
  }
  if (
    combined.includes('API_KEY_INVALID') ||
    combinedLower.includes('api key not valid') ||
    combined.includes('PERMISSION_DENIED') ||
    statusCode === 403 ||
    combined.includes('403')
  ) {
    return {
      status: statusCode === 400 ? 400 : 403,
      code: 'API_KEY_INVALID',
      message:
        'Clé API Gemini invalide ou non configurée. Vérifiez ou sélectionnez une clé valide dans le panneau Settings > Secrets, puis réessayez.',
    };
  }

  // Try extracting a clean upstream message from JSON error bodies instead of exposing raw httpMeta
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const upstreamMsg =
        typeof first?.error?.message === 'string'
          ? first.error.message
          : typeof first?.message === 'string'
            ? first.message
            : '';
      if (upstreamMsg) {
        return {
          status: statusCode && statusCode >= 400 && statusCode < 600 ? statusCode : 500,
          message: upstreamMsg,
        };
      }
    } catch {
      // fall through
    }
  }

  return {
    status: statusCode && statusCode >= 400 && statusCode < 600 ? statusCode : 500,
    message: rawMessage.includes('httpMeta')
      ? 'Le service IA a renvoyé une erreur de requête (400). Vérifiez votre clé API dans Settings > Secrets.'
      : rawMessage || 'Erreur interne du service IA.',
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({limit: '4mb'}));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({status: 'ok', service: 'viamap'});
  });

  // 0. Monthly API Cost Guard ($5/month default cap)
  app.get('/api/budget', (_req: Request, res: Response) => {
    refreshBudgetMonth();
    res.json(computeBudgetSummary(budgetState));
  });

  app.post('/api/budget', (req: Request, res: Response) => {
    refreshBudgetMonth();
    const {monthlyCapUsd, ecoMode, resetCounters} = req.body as {
      monthlyCapUsd?: number;
      ecoMode?: boolean;
      resetCounters?: boolean;
    };
    if (typeof monthlyCapUsd === 'number' && Number.isFinite(monthlyCapUsd)) {
      budgetState.monthlyCapUsd = clampMonthlyCap(monthlyCapUsd);
    }
    if (typeof ecoMode === 'boolean') {
      budgetState.ecoMode = ecoMode;
    }
    if (resetCounters === true) {
      budgetState = normalizeBudgetState(
        {monthlyCapUsd: budgetState.monthlyCapUsd, ecoMode: budgetState.ecoMode},
        getMonthKey(),
      );
    }
    budgetState.updatedAt = new Date().toISOString();
    persistBudgetState();
    res.json(computeBudgetSummary(budgetState));
  });

  app.post('/api/budget/track', (req: Request, res: Response) => {
    refreshBudgetMonth();
    const {metric, units = 1} = req.body as {metric?: BillableMetricKey; units?: number};
    const allowedClientMetrics: BillableMetricKey[] = ['maps_3d_load', 'maps_2d_load', 'maps_routes'];
    if (metric && allowedClientMetrics.includes(metric)) {
      budgetState = recordMetricUsage(budgetState, metric, Math.min(5, Math.max(1, Number(units) || 1)));
      persistBudgetState();
    }
    res.json(computeBudgetSummary(budgetState));
  });

  // 1. Multi-turn AI Travel Concierge (Maps Grounding, Search Grounding, Planner, High Thinking)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const {
        messages,
        mode = 'planner',
        tripContext = '',
        coords,
      } = req.body as {
        messages?: Array<{role: 'user' | 'assistant'; content: string}>;
        mode?: 'maps' | 'search' | 'planner' | 'deep_think';
        tripContext?: string;
        coords?: {lat: number; lng: number};
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({error: 'Le message ne peut pas être vide.'});
      }

      const safeMessages = messages
        .slice(-16)
        .filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0)
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content.trim().slice(0, 6000),
        }));

      if (safeMessages.length === 0) {
        return res.status(400).json({error: 'Aucun message valide fourni.'});
      }

      const ai = getAiClient();
      const systemInstruction = [
        "Tu es Viamap Concierge, un assistant personnel de voyage, de randonnée et d'itinéraires multimodaux (randonnée, marche, vélo, voiture, transports en commun et avion).",
        'Tu réponds en français clair, structuré (Markdown léger), concret et actionnable.',
        'Tu aides à organiser les vacances de bout en bout : étapes journalières, temps de trajet, dénivelés, hébergements, restaurants, logistique vols/trains, budget, préparation hors-ligne et synthèse des confirmations Google Workspace.',
        tripContext ? `\nContexte actuel du voyage de l'utilisateur :\n${String(tripContext).slice(0, 6000)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const inputSteps = safeMessages.map((m) =>
        m.role === 'user'
          ? {type: 'user_input' as const, content: [{type: 'text' as const, text: m.content}]}
          : {type: 'model_output' as const, content: [{type: 'text' as const, text: m.content}]},
      );

      const budgetGate = checkAndReserveBudget('ai_chat', 1);
      if (!budgetGate.allowed) {
        return res.status(429).json({error: budgetGate.reason});
      }

      const currentSummary = computeBudgetSummary(refreshBudgetMonth());
      // Use cost-efficient Gemini Flash (gemini-helium) everywhere to stay comfortably under $5/month
      const model = 'gemini-helium';
      let tools: any[] | undefined = undefined;
      const generation_config: Record<string, unknown> = {thinking_level: 'low'};

      if (mode === 'maps' && !currentSummary.strictConservation) {
        const gGate = checkAndReserveBudget('ai_grounding', 1);
        if (gGate.allowed) {
          const mapsTool: Record<string, unknown> = {type: 'google_maps'};
          if (
            coords &&
            typeof coords.lat === 'number' &&
            typeof coords.lng === 'number' &&
            Number.isFinite(coords.lat) &&
            Number.isFinite(coords.lng)
          ) {
            mapsTool.latitude = coords.lat;
            mapsTool.longitude = coords.lng;
          }
          tools = [mapsTool];
        }
      } else if (mode === 'search' && !currentSummary.strictConservation) {
        const gGate = checkAndReserveBudget('ai_grounding', 1);
        if (gGate.allowed) {
          tools = [{type: 'google_search'}];
        }
      }

      const interaction = await ai.interactions.create({
        model,
        input: inputSteps as any,
        system_instruction: systemInstruction,
        ...(tools ? {tools} : {}),
        generation_config,
        store: false,
      });

      const extracted = extractInteractionDetails(interaction);
      res.json({
        reply: extracted.text || 'Aucune réponse générée.',
        thoughts: extracted.thoughts,
        citations: extracted.citations,
        modelUsed: model,
      });
    } catch (err) {
      const {status, message} = formatApiError(err);
      res.status(status).json({error: message});
    }
  });

  // 1b. Unified Interactive Travel Conversation Orchestrator (Auto-routed Grounding -> Interactive Q&A, Artifacts & Final Brief)
  app.post('/api/ai/agents', async (req: Request, res: Response) => {
    try {
      const {
        messages,
        specialist = 'planner',
        selectedDestination = null,
        tripContext = '',
        tripStartDate = '',
        tripEndDate = '',
        weatherContext = '',
        coords,
        currency = 'CAD',
        departureOrigin,
        deepPlanning = false,
        skipDiscovery = false,
      } = req.body as {
        messages?: Array<{role: 'user' | 'assistant'; content: string}>;
        agent?: string;
        specialist?: string;
        selectedDestination?: {label?: string; lat?: number; lng?: number} | null;
        tripContext?: string;
        tripStartDate?: string;
        tripEndDate?: string;
        weatherContext?: string;
        coords?: {lat: number; lng: number};
        currency?: string;
        departureOrigin?: {label?: string; lat?: number; lng?: number; source?: string} | null;
        deepPlanning?: boolean;
        skipDiscovery?: boolean;
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({error: 'Le message ne peut pas être vide.'});
      }

      const safeMessages = messages
        .slice(-14)
        .filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0)
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content.trim().slice(0, 3000),
        }));

      if (safeMessages.length === 0) {
        return res.status(400).json({error: 'Aucun message valide fourni.'});
      }

      const userTurnCount = safeMessages.filter((m) => m.role === 'user').length;
      const latestUserPrompt =
        [...safeMessages].reverse().find((m) => m.role === 'user')?.content ||
        safeMessages[safeMessages.length - 1].content;
      const safeContext = String(tripContext || '').slice(0, 4000);
      const safeWeather = String(weatherContext || '').slice(0, 600);
      const safeCurrency = String(currency || 'CAD').trim().slice(0, 8) || 'CAD';
      const safeOriginLabel =
        departureOrigin && typeof departureOrigin.label === 'string'
          ? departureOrigin.label.trim().slice(0, 140)
          : '';
      const safeOriginCoords =
        departureOrigin &&
        typeof departureOrigin.lat === 'number' &&
        typeof departureOrigin.lng === 'number' &&
        Number.isFinite(departureOrigin.lat) &&
        Number.isFinite(departureOrigin.lng)
          ? ` (${departureOrigin.lat.toFixed(4)}, ${departureOrigin.lng.toFixed(4)})`
          : '';
      const safeDepartureLine = safeOriginLabel
        ? `Point de départ du voyageur : ${safeOriginLabel}${safeOriginCoords}${
            departureOrigin?.source === 'gps' ? ' [Position GPS actuelle]' : ''
          }`
        : '';

      const safeDestLabel =
        selectedDestination && typeof selectedDestination.label === 'string'
          ? selectedDestination.label.trim().slice(0, 140)
          : '';
      const effectiveCoords =
        selectedDestination &&
        typeof selectedDestination.lat === 'number' &&
        typeof selectedDestination.lng === 'number' &&
        Number.isFinite(selectedDestination.lat) &&
        Number.isFinite(selectedDestination.lng)
          ? {lat: selectedDestination.lat, lng: selectedDestination.lng}
          : coords;

      const {
        detectNeededCapabilities,
        getSpecialistAgentMeta,
        normalizeStructuredAgentResponse,
      } = await import('./src/utils/travelAgents');
      const {getSeasonLabelFr, getTripDurationDays} = await import('./src/utils/tripPlanner');
      const safeStartDate =
        typeof tripStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tripStartDate.trim())
          ? tripStartDate.trim()
          : '';
      const safeEndDate =
        typeof tripEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tripEndDate.trim())
          ? tripEndDate.trim()
          : '';
      const tripSeasonFr = safeStartDate ? getSeasonLabelFr(safeStartDate) : '';
      const tripDaysCount =
        safeStartDate && safeEndDate ? getTripDurationDays(safeStartDate, safeEndDate) : 0;
      const safeDatesLine = safeStartDate
        ? `DATES EXACTES DU VOYAGE : du ${safeStartDate} au ${safeEndDate || safeStartDate}${
            tripDaysCount > 0 ? ` (${tripDaysCount} jour${tripDaysCount > 1 ? 's' : ''})` : ''
          }${tripSeasonFr ? ` · Saison : ${tripSeasonFr}` : ''}. OBLIGATOIRE : adapte saisons, météo, événements/concerts réels, prix $ CAD et disponibilités à CES dates précises !`
        : '';

      const specialistMeta = getSpecialistAgentMeta(specialist);
      const isDedicatedSpecialist = specialistMeta.id !== 'planner';
      const caps = detectNeededCapabilities(latestUserPrompt, userTurnCount, {
        specialist: specialistMeta.id,
        skipDiscovery: Boolean(skipDiscovery),
      });

      const ai = getAiClient();
      const hasCoords =
        effectiveCoords &&
        typeof effectiveCoords.lat === 'number' &&
        typeof effectiveCoords.lng === 'number' &&
        Number.isFinite(effectiveCoords.lat) &&
        Number.isFinite(effectiveCoords.lng);

      const conversationDigest = safeMessages
        .slice(-10)
        .map((m) => `${m.role === 'user' ? 'Voyageur' : 'Assistant'}: ${m.content}`)
        .join('\n');

      const chatBudgetGate = checkAndReserveBudget('ai_chat', 1);
      if (!chatBudgetGate.allowed) {
        return res.status(429).json({error: chatBudgetGate.reason});
      }

      const runDiscoveryPhase =
        !isDedicatedSpecialist && caps.likelyNeedsDiscovery && !skipDiscovery;
      const wantThreeOptions =
        !isDedicatedSpecialist &&
        !runDiscoveryPhase &&
        (Boolean(skipDiscovery) || Boolean(deepPlanning) || Boolean(caps.shouldProposeThreeOptions));

      const budgetSnap = computeBudgetSummary(refreshBudgetMonth());
      const wantsLiveCheck =
        /\b(vérifie|verifie|en direct|disponib|dispo|billet|concert|spectacle|airbnb|booking|tarif actuel|prix actuel|vol|avion)\b/i.test(
          latestUserPrompt,
        );
      let groundingChoice = runDiscoveryPhase
        ? 'none'
        : shouldUsePaidGroundingInEcoMode(
            latestUserPrompt,
            userTurnCount,
            budgetSnap.ecoMode,
            budgetSnap.strictConservation,
          );
      // In Eco Mode, specialists run paid live grounding on their first search turn OR when explicitly verifying live prices/tickets
      // Follow-up tweaks ("plus calme", "change le quartier", "remplace ce resto") skip paid grounding (~70x cheaper!)
      if (isDedicatedSpecialist && !budgetSnap.strictConservation) {
        const allowSpecialistGrounding = !budgetSnap.ecoMode || userTurnCount <= 1 || wantsLiveCheck;
        if (allowSpecialistGrounding) {
          if (specialistMeta.groundingPreference === 'maps') groundingChoice = 'maps';
          else if (specialistMeta.groundingPreference === 'search') groundingChoice = 'search';
        } else {
          groundingChoice = 'none';
        }
      }

      const specialistNotes: string[] = [];
      const mergedCitations = new Map<string, CitationItem>();
      const collectedThoughts: string[] = [];

      const collectCitations = (items: CitationItem[]) => {
        for (const c of items) {
          if (c.url && !mergedCitations.has(c.url)) {
            mergedCitations.set(c.url, c);
          }
        }
      };

      // Stage 1 (Cost-Optimized): At most 1 targeted live grounding call per turn (15x cheaper & 3x faster!)
      const withAgentTimeout = <T,>(promise: Promise<T>, ms = 14000): Promise<T> =>
        Promise.race([
          promise,
          new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Agent timeout')), ms)),
        ]);

      if (groundingChoice !== 'none') {
        const gGate = checkAndReserveBudget('ai_grounding', 1);
        if (gGate.allowed) {
          try {
            if (groundingChoice === 'maps') {
              const mapsTool: Record<string, unknown> = {type: 'google_maps'};
              if (hasCoords) {
                mapsTool.latitude = effectiveCoords!.lat;
                mapsTool.longitude = effectiveCoords!.lng;
              }
              const interaction = await withAgentTimeout(
                ai.interactions.create({
                  model: 'gemini-helium',
                  input: `Destination cible : ${safeDestLabel || 'selon contexte'}\n${safeDatesLine ? `${safeDatesLine}\n` : ''}Spécialiste : ${specialistMeta.label}\nDemande : ${latestUserPrompt}\nContexte : ${safeContext.slice(0, 1200)}${safeWeather ? `\nMÉTÉO PRÉVUE (à intégrer) : ${safeWeather}` : ''}\nTrouve 5 lieux réels et bien notés à cette destination adaptés aux dates, à la saison et à la météo (nom exact, quartier/type, pourquoi en 8 mots, prix estimé en ${safeCurrency}).`,
                  system_instruction:
                    'Tu cherches des lieux réels via Google Maps strictement dans la destination ciblée, en tenant compte des dates, de la saison et de la météo. Réponse ultra-concise en puces factuelles.',
                  tools: [mapsTool as any],
                  generation_config: {thinking_level: 'low'},
                  store: false,
                }),
              );
              const resDetails = extractInteractionDetails(interaction);
              if (resDetails.text) {
                specialistNotes.push(`[LIEUX VÉRIFIÉS (Google Maps)]\n${resDetails.text}`);
                collectCitations(resDetails.citations);
              }
            } else if (groundingChoice === 'search') {
              const specialistSearchDirective =
                specialistMeta.id === 'lodging'
                  ? `Cherche en priorité des vraies annonces Airbnb (airbnb.ca/rooms/ ou airbnb.com/rooms/) ainsi que des hôtels Booking.com/Expedia réels à ${safeDestLabel || 'cette destination'} pour ces dates, avec prix par nuit en ${safeCurrency} et URL exacte des annonces trouvées.`
                  : specialistMeta.id === 'flights'
                    ? `Cherche les vols réels et tarifs en ${safeCurrency} pour ces dates exactes depuis ${safeOriginLabel || 'le départ'} vers ${safeDestLabel || 'la destination'}.`
                    : `Vérifie les informations récentes, événements/concerts réels à ces dates, et tarifs en ${safeCurrency} pour répondre à "${specialistMeta.label}".`;
              const interaction = await withAgentTimeout(
                ai.interactions.create({
                  model: 'gemini-helium',
                  input: `Destination cible : ${safeDestLabel || 'selon contexte'}\n${safeDatesLine ? `${safeDatesLine}\n` : ''}Spécialiste : ${specialistMeta.label}\nDemande : ${latestUserPrompt}\n${safeDepartureLine ? `${safeDepartureLine}\n` : ''}Contexte : ${safeContext.slice(0, 1200)}${safeWeather ? `\nMÉTÉO PRÉVUE (à intégrer) : ${safeWeather}` : ''}\n${specialistSearchDirective}`,
                  system_instruction:
                    'Tu vérifies les annonces réelles, prix en CAD, transports, concerts/événements aux dates exactes et conseils locaux sur le web. Réponse ultra-concise en puces factuelles avec URLs exactes quand disponibles.',
                  tools: [{type: 'google_search'}],
                  generation_config: {thinking_level: 'low'},
                  store: false,
                }),
              );
              const resDetails = extractInteractionDetails(interaction);
              if (resDetails.text) {
                specialistNotes.push(`[RECHERCHE WEB VÉRIFIÉE (Google Search)]\n${resDetails.text}`);
                collectCitations(resDetails.citations);
              }
            }
          } catch {
            // Gracefully proceed with Gemini Flash directly if grounding times out
          }
        }
      }

      // Stage 2: Unified Conversational Co-Pilot synthesizes interactive questions, artifacts, actions & final brief
      const citationListForPrompt = Array.from(mergedCitations.values())
        .slice(0, 8)
        .map((c) => `- ${c.title} (${c.kind}): ${c.url}`)
        .join('\n');

      const stageGuidance = isDedicatedSpecialist
        ? [
            `MODE AGENT SPÉCIALISÉ ACTIF : **${specialistMeta.label}**`,
            specialistMeta.systemFocus,
            safeDestLabel
              ? `DESTINATION OBLIGATOIRE : ${safeDestLabel}. Toute ta réponse doit porter exclusivement sur ${safeDestLabel}.`
              : '',
            'FORMAT DE RÉPONSE ATTENDU :',
            '- Rédige un `summary` ULTRA-CONCIS (1 phrase visuelle de <= 130 caractères, zéro mur de texte : les cartes visuelles portent les détails).',
            specialistMeta.id === 'lodging'
              ? '- OBLIGATOIRE pour Logements : remplis `lodgingCompare` en comparant Airbnb, Booking.com, Vrbo, Expedia et Google Hôtels ! Propose 6 à 8 logements variés avec prix réel par nuit en $ CAD, quartier exact, note, annulation, coordonnées GPS (`lat`, `lng`), et `featured: true` sur les 3 meilleurs. Pour `url` : mets UNIQUEMENT une vraie URL vérifiée issue de "Sources & lieux vérifiés" (ex: `https://www.airbnb.ca/rooms/...`), JAMAIS d’ID Airbnb inventé — sinon laisse `url: ""` (l’app génère un lien Airbnb géographique réel).'
              : '- Remplis les artefacts structurés adaptés à ta spécialité : `places` (avec coordonnées GPS `lat`/`lng`), `lodgingCompare` (si hébergement), `events` (OBLIGATOIRE dès que tu mentionnes un concert, spectacle, festival, exposition ou match aux dates du voyage : artiste/qui, date & heure précises, salle & adresse, fourchette de prix en $ CAD, où acheter les billets + URL), `transport` (Vols et Trajets détaillés avec `travelMode` exact selon la distance réelle : `FLIGHT` pour >1500 km, `DRIVING`/`TRANSIT`/`WALKING` sinon), `budgetEstimate` (en $ CAD), `checklist`.',
            '- Dès qu’un concert, festival, match ou spectacle est évoqué, remplis AUSSI `events` avec qui joue, quand (date/heure), lieu exact, prix en $ CAD et où acheter les billets.',
            "- Mets `stage: 'refine'`, laisse `tripOptions` et `quickQuestions` VIDES, et ne déclenche PAS d'actions destructrices (propose au plus `focus_map` ou `save_note` si pertinent).",
          ]
            .filter(Boolean)
            .join('\n')
        : runDiscoveryPhase
          ? [
              "PHASE 1 — INTERVIEW APPROFONDIE OBLIGATOIRE (stage: 'discover') : NE GÉNÈRE PAS ENCORE DE PROGRAMME NI D'OPTIONS !",
              safeDestLabel
                ? `DESTINATION DÉJÀ CHOISIE PAR LE VOYAGEUR : ${safeDestLabel}. Adapte tes questions spécifiquement à ${safeDestLabel} !`
                : '',
              "Pose 6 à 7 `quickQuestions` riches, pertinentes et réfléchies (1 à la fois dans l'interface, le voyageur a un bouton Passer) avant de lancer ta réflexion sur les 3 brouillons :",
              '1. Durée du séjour & période / saison visée (ex: 3–4 jours, 5–7 jours, 10–14 jours, 2 semaines+)',
              '2. Budget approximatif total en $ CAD (ex: < 1 200 $ CAD, 1 200–2 500 $ CAD, 2 500–4 500 $ CAD, 4 500+ $ CAD)',
              '3. Avec qui voyagez-vous ? (ex: Solo, En couple, Entre amis, Famille avec enfants)',
              '4. Rythme & niveau d’énergie (ex: Très détendu, Équilibré, Actif / dense, Aventure & plein air)',
              '5. Envies prioritaires (multiSelect: true — ex: Nature & rando, Gastronomie locale, Culture & musées, Concerts & vie nocturne, Quartiers cachés)',
              '6. Style d’hébergement préféré (ex: Airbnb / appartement, Chalet / maison Vrbo, Hôtel boutique, Hôtel confort 4★+, Économique)',
              '7. Déplacements & contraintes / choses à éviter (ex: Transports publics & marche, Voiture / road-trip, Éviter les foules, Éviter les longs trajets)',
              'Laisse dayPlan, places, lodgingCompare, events, transport, budgetEstimate et tripOptions VIDES pour rester clair et aéré.',
            ]
              .filter(Boolean)
              .join('\n')
          : wantThreeOptions
            ? [
                "PHASE 2 — RÉFLEXION APPROFONDIE & 3 BROUILLONS SUR-MESURE (stage: 'options') :",
                safeDestLabel
                  ? `DESTINATION OBLIGATOIRE : ${safeDestLabel}. Les 3 brouillons doivent explorer 3 angles/itinéraires distincts autour de ${safeDestLabel} !`
                  : '',
                "Prends le temps de réfléchir en profondeur à TOUS les critères donnés (destination, point de départ, durée, budget en $ CAD, voyageurs, rythme, envies, hébergement, contraintes).",
                "Construis EXACTEMENT 3 brouillons de voyage (`tripOptions.options` avec 3 éléments) VRAIMENT DISTINCTS et travaillés — pas 3 clones :",
                "- Option 1 : L'Équilibré / Incontournable maîtrisé (le meilleur rapport plaisir / temps / budget $ CAD).",
                '- Option 2 : Immersion & Hors des sentiers battus (plus authentique, pépites locales, rythme mieux dosé).',
                '- Option 3 : Signature / Aventure ou Confort (une approche plus ambitieuse, panoramique ou haut de gamme dans la limite du budget).',
                "Pour CHAQUE option, renseigne : un titre fort, l'angle, `whyItFits` (pourquoi ça colle précisément à ses réponses), `totalBudgetCad` et `budgetBreakdown` réalistes EN $ CAD (transport + lodging + food + activities = total), `transportSummary` porte-à-porte détaillé (routes exactes, lignes de train/métro ou vols depuis son point de départ), 3 `highlights` concrets, un `tradeOff` honnête, `centerLat`/`centerLng`, un itinéraire complet jour par jour (`days`) avec horaires `HH:MM`, `durationMin`, modes de transport réalistes (`DRIVING`, `TRANSIT`, `WALKING`, `HIKING`, `BICYCLING`, `FLIGHT`) correspondant aux vraies routes/axes entre étapes, coordonnées GPS PRÉCISES (`lat`, `lng`) pour le tracé exact sur route et les liens Google Maps, coûts estimés en $ CAD, et 4-5 tâches `checklist`.",
                "RÈGLE FIN DE JOURNÉE AU LOGEMENT OBLIGATOIRE : inclus toujours un hébergement (`category: 'hotel'`) avec ses vraies coordonnées GPS, et fais en sorte que chaque journée avec nuitée (sauf le dernier jour de retour à la maison) se termine au logement pour que la carte trace le retour complet de fin de journée jusqu'à l'hôtel/Airbnb.",
                "RÈGLE CHECK-IN & MULTIMODAL OBLIGATOIRE : (1) Pour tout vol, intègre TOUJOURS le temps d'enregistrement/sécurité (-2h30 vol international, -1h30 domestique) et bagages/douanes/transfert (+45 à +80 min après atterrissage) avant la première visite du Jour 1 et avant le vol retour ; (2) Quand le voyageur se déplace en voiture (`DRIVING`) vers une ville dense, un quartier historique ou une zone congestionnée/piétonne (ex: Vieux-Québec, centre-ville, Alfama), prévois explicitement dans `notes` où stationner (P+R / parking) puis continuer à pied ou en transport en commun (`WALKING`/`TRANSIT`) afin que la carte trace la transition voiture → parking/P+R → pied/transport !",
                "IMPORTANT ÉVÉNEMENTS : Si une des options ou une journée inclut un concert, spectacle, festival ou match, remplis AUSSI `events` avec le détail complet (qui joue, date/heure, lieu, prix en $ CAD, où acheter les billets + lien officiel) !",
                "Laisse `actions` VIDE quand tu proposes `tripOptions` afin que le voyageur puisse sauvegarder un brouillon et le personnaliser à volonté.",
              ]
                .filter(Boolean)
                .join('\n')
            : "AJUSTEMENT OU AFFINAGE (stage: 'refine' ou 'ready') : tiens compte STRICTEMENT de tout l'historique et du voyage actif. Exprime TOUS les montants en $ CAD. Intègre les délais réels de check-in (-2h30 vol intl / -1h30 dom) et bagages/douanes (+45 min) ainsi que les transitions multimodales voiture → stationnement/P+R → pied/transport en centre congestionné. Mets à jour/génère les artefacts pertinents (programme horodaté HH:MM avec coordonnées GPS exactes pour les routes et liens Google Maps — chaque journée avec nuitée doit inclure et terminer son trajet au logement `category: 'hotel'` — `lodgingCompare` multi-plateformes si hébergement, `events` détaillé si concert/spectacle, transports détaillés, budget chiffré en CAD, checklist) et `actions` utiles. Si le dossier est complet et validé, mets `stage: 'ready'` avec un `finalBrief` clair.";

      const synthesisPrompt = [
        safeDestLabel ? `Destination sélectionnée : ${safeDestLabel}` : '',
        safeDatesLine,
        `Agent actif : ${specialistMeta.label} (${specialistMeta.id})`,
        `Historique complet de la conversation (tour voyageur #${userTurnCount}) :\n${conversationDigest}`,
        safeDepartureLine ? `\n${safeDepartureLine}` : '',
        safeContext ? `\nContexte du voyage actif dans l'app :\n${safeContext}` : '',
        safeWeather ? `\nPrévisions météo locales :\n${safeWeather}` : '',
        specialistNotes.length > 0
          ? `\nDonnées vérifiées en temps réel :\n${specialistNotes.join('\n\n')}`
          : '',
        citationListForPrompt ? `\nSources & lieux vérifiés :\n${citationListForPrompt}` : '',
        `\nDevise OBLIGATOIRE pour tous les prix : ${safeCurrency} ($ CAD). Date du jour : ${new Date().toISOString().slice(0, 10)}.`,
        stageGuidance,
      ]
        .filter(Boolean)
        .join('\n');

      const artifactSchema = {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description:
              'Réponse ultra-concise et visuelle en 1 phrase max (<= 140 caractères). Jamais de pavé de texte.',
          },
          stage: {
            type: 'string',
            enum: ['discover', 'options', 'refine', 'ready'],
            description:
              'discover = interview approfondie de 5 questions ; options = 3 propositions travaillées à comparer ; refine = ajustement ciblé ; ready = dossier finalisé.',
          },
          quickQuestions: {
            type: 'array',
            description:
              '6 à 7 questions interactives structurées pour cerner durée/saison, budget en $ CAD, voyageurs, rythme, envies, hébergement (Airbnb/hôtel) et contraintes avant de concevoir 3 brouillons.',
            items: {
              type: 'object',
              properties: {
                id: {type: 'string'},
                question: {
                  type: 'string',
                  description: 'Question claire et directe (<= 90 caractères).',
                },
                options: {
                  type: 'array',
                  description: '3 à 5 choix concrets cliquables (<= 40 caractères chacun).',
                  items: {type: 'string'},
                },
                multiSelect: {
                  type: 'boolean',
                  description: 'true si le voyageur peut cocher plusieurs envies.',
                },
              },
              required: ['id', 'question', 'options'],
            },
          },
          tripOptions: {
            type: 'object',
            description:
              '3 propositions de voyage distinctes, réfléchies et chiffrées en $ CAD (obligatoire quand stage === "options").',
            properties: {
              title: {type: 'string'},
              options: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: {type: 'string'},
                    title: {type: 'string'},
                    angle: {
                      type: 'string',
                      description: 'Positionnement court (ex: Équilibré, Immersion locale, Signature).',
                    },
                    whyItFits: {
                      type: 'string',
                      description: 'Explication personnalisée reliant cette option aux réponses du voyageur (budget CAD, rythme, envies).',
                    },
                    destination: {type: 'string'},
                    durationDays: {type: 'integer'},
                    totalBudgetCad: {type: 'number'},
                    budgetBreakdown: {
                      type: 'object',
                      properties: {
                        transport: {type: 'number'},
                        lodging: {type: 'number'},
                        food: {type: 'number'},
                        activities: {type: 'number'},
                      },
                      required: ['transport', 'lodging', 'food', 'activities'],
                    },
                    transportSummary: {
                      type: 'string',
                      description: 'Trajet porte-à-porte depuis le point de départ avec durée et coût en $ CAD.',
                    },
                    highlights: {
                      type: 'array',
                      items: {type: 'string'},
                    },
                    tradeOff: {
                      type: 'string',
                      description: 'Compromis honnête (ex: + Plus reposant et authentique · − Moins de grands musées).',
                    },
                    centerLat: {type: 'number'},
                    centerLng: {type: 'number'},
                    days: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          dayNumber: {type: 'integer'},
                          theme: {type: 'string'},
                          stops: {
                            type: 'array',
                            items: {
                              type: 'object',
                              properties: {
                                name: {type: 'string'},
                                category: {
                                  type: 'string',
                                  enum: ['hike', 'sight', 'hotel', 'restaurant', 'transport', 'flight', 'other'],
                                },
                                travelMode: {
                                  type: 'string',
                                  enum: ['HIKING', 'WALKING', 'BICYCLING', 'DRIVING', 'TRANSIT', 'FLIGHT'],
                                },
                                startTime: {type: 'string'},
                                durationMin: {type: 'integer'},
                                tip: {type: 'string'},
                                estimatedCost: {type: 'number'},
                                lat: {type: 'number'},
                                lng: {type: 'number'},
                              },
                              required: ['name', 'category', 'travelMode', 'startTime', 'tip'],
                            },
                          },
                        },
                        required: ['dayNumber', 'theme', 'stops'],
                      },
                    },
                    checklist: {
                      type: 'array',
                      items: {type: 'string'},
                    },
                  },
                  required: [
                    'id',
                    'title',
                    'angle',
                    'whyItFits',
                    'destination',
                    'durationDays',
                    'totalBudgetCad',
                    'budgetBreakdown',
                    'transportSummary',
                    'highlights',
                    'tradeOff',
                    'days',
                  ],
                },
              },
            },
            required: ['title', 'options'],
          },
          finalBrief: {
            type: 'object',
            description:
              'Synthèse finale prête à partir quand stage === "ready".',
            properties: {
              headline: {
                type: 'string',
                description: 'Titre clair du dossier final (ex: "Séjour 4 jours prêt à partir").',
              },
              highlights: {
                type: 'array',
                description: '3 à 4 points clés concrets et chiffrés en $ CAD.',
                items: {type: 'string'},
              },
              nextTip: {
                type: 'string',
                description: '1 conseil concret d’action immédiate.',
              },
              readyToApply: {type: 'boolean'},
            },
            required: ['headline', 'highlights', 'readyToApply'],
          },
          dayPlan: {
            type: 'object',
            properties: {
              title: {type: 'string'},
              days: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    dayNumber: {type: 'integer'},
                    theme: {type: 'string'},
                    stops: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          name: {type: 'string'},
                          category: {
                            type: 'string',
                            enum: ['hike', 'sight', 'hotel', 'restaurant', 'transport', 'flight', 'other'],
                          },
                          travelMode: {
                            type: 'string',
                            enum: ['HIKING', 'WALKING', 'BICYCLING', 'DRIVING', 'TRANSIT', 'FLIGHT'],
                          },
                          startTime: {
                            type: 'string',
                            description: 'Heure de début réaliste au format HH:MM (ex: 09:00, 12:30, 15:00)',
                          },
                          durationMin: {
                            type: 'integer',
                            description: 'Durée estimée sur place en minutes (ex: 60, 90, 120)',
                          },
                          tip: {type: 'string'},
                          estimatedCost: {type: 'number'},
                          lat: {type: 'number'},
                          lng: {type: 'number'},
                        },
                        required: ['name', 'category', 'travelMode', 'startTime', 'tip'],
                      },
                    },
                  },
                  required: ['dayNumber', 'theme', 'stops'],
                },
              },
            },
            required: ['title', 'days'],
          },
          places: {
            type: 'object',
            properties: {
              title: {type: 'string'},
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: {type: 'string'},
                    kind: {type: 'string'},
                    category: {
                      type: 'string',
                      enum: ['hike', 'sight', 'hotel', 'restaurant', 'transport', 'flight', 'other'],
                    },
                    tip: {type: 'string'},
                    priceHint: {type: 'string'},
                    rating: {type: 'string'},
                    dayNumber: {type: 'integer'},
                    lat: {type: 'number'},
                    lng: {type: 'number'},
                    url: {type: 'string'},
                  },
                  required: ['name', 'kind', 'category', 'tip'],
                },
              },
            },
            required: ['title', 'items'],
          },
          lodgingCompare: {
            type: 'object',
            description:
              'Comparateur détaillé multi-plateformes (Airbnb, Booking.com, Vrbo, Expedia, Google Hôtels) en $ CAD : 6 à 8 logements dont 3 coups de cœur (`featured: true`) affichés d’emblée et les autres accessibles au clic.',
            properties: {
              title: {type: 'string'},
              destination: {type: 'string'},
              platformsChecked: {
                type: 'array',
                items: {type: 'string'},
              },
              listings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: {type: 'string'},
                    platform: {
                      type: 'string',
                      description: 'Ex: Airbnb, Booking.com, Vrbo, Expedia, Google Hôtels',
                    },
                    propertyType: {type: 'string'},
                    neighborhood: {type: 'string'},
                    pricePerNightCad: {type: 'number'},
                    rating: {type: 'string'},
                    featured: {
                      type: 'boolean',
                      description: 'true pour les 3 meilleures recommandations mises en avant.',
                    },
                    highlight: {type: 'string'},
                    cancellation: {type: 'string'},
                    lat: {type: 'number'},
                    lng: {type: 'number'},
                    url: {type: 'string'},
                  },
                  required: ['name', 'platform', 'pricePerNightCad', 'featured', 'highlight'],
                },
              },
            },
            required: ['title', 'listings'],
          },
          events: {
            type: 'object',
            description:
              'Détail complet pour chaque concert, spectacle, festival, exposition ou match mentionné : qui joue, quand (date & heure), où (salle + adresse), prix en $ CAD et où acheter les billets.',
            properties: {
              title: {type: 'string'},
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: {type: 'string'},
                    kind: {
                      type: 'string',
                      description: 'Ex: Concert, Spectacle, Festival, Match, Exposition',
                    },
                    who: {
                      type: 'string',
                      description: 'Artiste(s), groupe, orchestre ou équipe qui se produit.',
                    },
                    when: {
                      type: 'string',
                      description: 'Date exacte et heure (ou période/fréquence précise).',
                    },
                    venue: {type: 'string'},
                    address: {type: 'string'},
                    priceCad: {
                      type: 'string',
                      description: 'Fourchette de prix réaliste en $ CAD (ex: 65–140 $ CAD).',
                    },
                    ticketSeller: {
                      type: 'string',
                      description: 'Billetterie officielle où acheter les billets (ex: Ticketmaster, Place des Arts, site officiel).',
                    },
                    ticketUrl: {type: 'string'},
                    bookingTip: {type: 'string'},
                    lat: {type: 'number'},
                    lng: {type: 'number'},
                  },
                  required: ['title', 'who', 'when', 'venue', 'priceCad', 'ticketSeller'],
                },
              },
            },
            required: ['title', 'items'],
          },
          transport: {
            type: 'object',
            properties: {
              title: {type: 'string'},
              options: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    mode: {
                      type: 'string',
                      enum: ['HIKING', 'WALKING', 'BICYCLING', 'DRIVING', 'TRANSIT', 'FLIGHT'],
                    },
                    label: {type: 'string'},
                    provider: {type: 'string'},
                    duration: {type: 'string'},
                    priceEstimate: {type: 'number'},
                    priceLabel: {type: 'string'},
                    currency: {type: 'string'},
                    tip: {type: 'string'},
                    originLabel: {type: 'string'},
                    destinationLabel: {type: 'string'},
                  },
                  required: ['mode', 'label', 'duration', 'priceEstimate', 'priceLabel', 'currency'],
                },
              },
            },
            required: ['title', 'options'],
          },
          budgetEstimate: {
            type: 'object',
            properties: {
              title: {type: 'string'},
              currency: {type: 'string'},
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: {type: 'string'},
                    category: {
                      type: 'string',
                      enum: ['flight', 'lodging', 'food', 'transport', 'activity', 'gear', 'other'],
                    },
                    amount: {type: 'number'},
                    note: {type: 'string'},
                  },
                  required: ['label', 'category', 'amount'],
                },
              },
            },
            required: ['title', 'currency', 'items'],
          },
          checklist: {
            type: 'object',
            properties: {
              title: {type: 'string'},
              group: {type: 'string', enum: ['booking', 'packing']},
              items: {type: 'array', items: {type: 'string'}},
            },
            required: ['title', 'items'],
          },
          actions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: {
                  type: 'string',
                  enum: [
                    'create_trip',
                    'update_trip',
                    'remove_stop',
                    'optimize_itinerary',
                    'add_checklist_items',
                    'trace_route',
                    'focus_map',
                    'save_note',
                    'cache_offline',
                  ],
                },
                label: {type: 'string'},
                title: {type: 'string'},
                destination: {type: 'string'},
                startDate: {type: 'string'},
                endDate: {type: 'string'},
                budgetTarget: {type: 'number'},
                budgetCurrency: {type: 'string'},
                centerLat: {type: 'number'},
                centerLng: {type: 'number'},
                stopName: {type: 'string'},
                dayNumber: {type: 'integer'},
                checklistItems: {type: 'array', items: {type: 'string'}},
                checklistGroup: {type: 'string', enum: ['booking', 'packing']},
                originLabel: {type: 'string'},
                destinationLabel: {type: 'string'},
                travelMode: {
                  type: 'string',
                  enum: ['HIKING', 'WALKING', 'BICYCLING', 'DRIVING', 'TRANSIT', 'FLIGHT'],
                },
                lat: {type: 'number'},
                lng: {type: 'number'},
                zoom: {type: 'number'},
                content: {type: 'string'},
                category: {type: 'string'},
              },
              required: ['type', 'label'],
            },
          },
          followUps: {
            type: 'array',
            description:
              '2 à 3 suggestions ultra-courtes (<= 28 caractères) de prochaine relance naturelle dans la conversation.',
            items: {
              type: 'object',
              properties: {
                label: {type: 'string'},
                prompt: {type: 'string'},
              },
              required: ['label', 'prompt'],
            },
          },
        },
        required: ['summary', 'stage', 'followUps'],
      };

      const discoverySchema = {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description:
              'Intro chaleureuse et concise (1 à 2 phrases) expliquant que ces questions rapides (avec bouton Passer) permettent de bâtir 3 brouillons sur-mesure en $ CAD.',
          },
          stage: {
            type: 'string',
            enum: ['discover'],
          },
          quickQuestions: {
            type: 'array',
            description:
              '6 à 7 questions de cadrage précises et adaptées à la destination avant de concevoir les 3 brouillons.',
            items: {
              type: 'object',
              properties: {
                id: {type: 'string'},
                question: {type: 'string'},
                options: {
                  type: 'array',
                  items: {type: 'string'},
                },
                multiSelect: {type: 'boolean'},
              },
              required: ['id', 'question', 'options'],
            },
          },
          followUps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: {type: 'string'},
                prompt: {type: 'string'},
              },
              required: ['label', 'prompt'],
            },
          },
        },
        required: ['summary', 'stage', 'quickQuestions', 'followUps'],
      };

      // Cost-optimized model routing:
      // - Ultra-low-cost gemini-3.5-flash-lite for Phase 1 Q&A and Eco-Mode follow-up refinements (~5x cheaper!)
      // - Deliberate gemini-helium (Flash) for 3-option planning & deep initial specialist synthesis
      const useFlashLite =
        runDiscoveryPhase ||
        (budgetSnap.ecoMode &&
          !wantThreeOptions &&
          !deepPlanning &&
          userTurnCount >= 2 &&
          specialistMeta.id !== 'lodging');
      const orchestratorModel = useFlashLite ? 'gemini-3.5-flash-lite' : 'gemini-helium';
      const thinkingLevel = useFlashLite ? 'minimal' : wantThreeOptions ? 'medium' : 'low';

      const orchestrator = await ai.interactions.create({
        model: orchestratorModel,
        input: synthesisPrompt,
        system_instruction: [
          "Tu es le Concierge Voyage Senior Viamap — un planificateur attentif, exigeant et profondément réfléchi. Tu ne bâcles JAMAIS un itinéraire générique : tu questionnes d'abord avec soin, puis tu prends le temps de raisonner sur la géographie, les temps de trajet réels, la saison, la météo et le budget en dollars canadiens ($ CAD).",
          'RÈGLES D’OR :',
          '1. TOUS LES PRIX EN $ CAD : Exprime SYSTÉMATIQUEMENT chaque budget, transport, repas, hôtel et activité en dollars canadiens ($ CAD). Jamais en euros.',
          '2. MÉTÉO PARTOUT (OBLIGATOIRE) : Tiens SYSTÉMATIQUEMENT compte de la météo prévue (et de la saison) dans TOUTES tes recommandations : activités intérieur vs plein air, terrasses, quartiers, trajets aller-retour, équipements à emporter et plan B pluie/froid/canicule.',
          '3. INTERVIEW D’ABORD : Quand un voyageur lance un nouveau voyage sans avoir cliqué "Passer", pose 6 à 7 `quickQuestions` claires (`stage: "discover"`) avant de générer des brouillons.',
          '4. RÉFLEXION APPROFONDIE -> 3 VRAIS BROUILLONS : Une fois les critères connus (ou si l’utilisateur passe), conçois 3 brouillons (`tripOptions`) contrastés, cohérents géographiquement (routes réelles aller ET retour), réalistes en $ CAD, avec trajets détaillés et compromis honnêtes.',
          '5. HÉBERGEMENT MULTI-PLATEFORMES & ÉVÉNEMENTS DÉTAILLÉS : Pour les logements, compare Airbnb, Booking.com, Vrbo, Expedia et Google Hôtels dans `lodgingCompare` (3 `featured: true` + autres dispos). Dès qu’un concert, spectacle ou festival est proposé, remplis `events` avec qui, quand, salle, prix $ CAD et où acheter les billets.',
          '6. PROGRAMME COORDONNÉ : Pour chaque étape, fournis `startTime` ("HH:MM"), `durationMin`, mode de transport COHÉRENT avec la distance réelle (`FLIGHT` pour >1500 km, `DRIVING`/`TRANSIT` pour longues routes, `WALKING` uniquement <4 km) et coordonnées GPS précises (`lat`, `lng`).',
          '7. ULTRA-VISUEL & CONCIS : Réponds exclusivement en français naturel avec très peu de texte (phrases courtes, chiffres clairs en $ CAD).',
        ].join('\n'),
        generation_config: {thinking_level: thinkingLevel},
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: runDiscoveryPhase ? discoverySchema : artifactSchema,
        },
        store: false,
      });

      const orchExtracted = extractInteractionDetails(orchestrator);
      collectedThoughts.push(...orchExtracted.thoughts);
      collectCitations(orchExtracted.citations);

      let parsedRaw: Record<string, unknown> = {};
      try {
        parsedRaw = JSON.parse(orchExtracted.text || '{}');
      } catch {
        parsedRaw = {summary: orchExtracted.text || 'Voici la suite pour votre voyage.'};
      }

      // Assemble top-level typed fields into our clean TravelArtifact[] list
      const rawArtifacts: unknown[] = [];
      if (parsedRaw.tripOptions && typeof parsedRaw.tripOptions === 'object') {
        rawArtifacts.push({
          type: 'trip_options',
          ...(parsedRaw.tripOptions as Record<string, unknown>),
        });
      }
      if (parsedRaw.dayPlan && typeof parsedRaw.dayPlan === 'object') {
        rawArtifacts.push({type: 'day_plan', ...(parsedRaw.dayPlan as Record<string, unknown>)});
      }
      if (parsedRaw.places && typeof parsedRaw.places === 'object') {
        rawArtifacts.push({type: 'places', ...(parsedRaw.places as Record<string, unknown>)});
      }
      if (parsedRaw.lodgingCompare && typeof parsedRaw.lodgingCompare === 'object') {
        const lodgingObj = {...(parsedRaw.lodgingCompare as Record<string, unknown>)};
        const verifiedAirbnbUrls = Array.from(mergedCitations.values())
          .map((c) => c.url)
          .filter((u) => /^https?:\/\/(?:www\.)?airbnb\.[a-z.]+\/rooms\/\d+/i.test(u));
        const verifiedCitationSet = new Set(Array.from(mergedCitations.values()).map((c) => c.url));
        if (Array.isArray(lodgingObj.listings)) {
          let airbnbCursor = 0;
          lodgingObj.listings = lodgingObj.listings.map((item: any) => {
            if (!item || typeof item !== 'object') return item;
            const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
            const isAirbnb =
              typeof item.platform === 'string' && item.platform.toLowerCase().includes('airbnb');
            // Drop hallucinated /rooms/ IDs not present in verified grounding citations
            const isAirbnbRoom = /^https?:\/\/(?:www\.)?airbnb\.[a-z.]+\/rooms\/\d+/i.test(rawUrl);
            if (isAirbnbRoom && verifiedCitationSet.size > 0 && !verifiedCitationSet.has(rawUrl)) {
              const replacement = verifiedAirbnbUrls[airbnbCursor++] || '';
              return {...item, url: replacement || undefined};
            }
            if (isAirbnb && !rawUrl && airbnbCursor < verifiedAirbnbUrls.length) {
              return {...item, url: verifiedAirbnbUrls[airbnbCursor++]};
            }
            return item;
          });
        }
        rawArtifacts.push({
          type: 'lodging_compare',
          ...lodgingObj,
        });
      }
      if (parsedRaw.events && typeof parsedRaw.events === 'object') {
        rawArtifacts.push({
          type: 'events',
          ...(parsedRaw.events as Record<string, unknown>),
        });
      }
      if (parsedRaw.transport && typeof parsedRaw.transport === 'object') {
        rawArtifacts.push({type: 'transport', ...(parsedRaw.transport as Record<string, unknown>)});
      }
      if (parsedRaw.budgetEstimate && typeof parsedRaw.budgetEstimate === 'object') {
        rawArtifacts.push({
          type: 'budget_estimate',
          ...(parsedRaw.budgetEstimate as Record<string, unknown>),
        });
      }
      if (parsedRaw.checklist && typeof parsedRaw.checklist === 'object') {
        rawArtifacts.push({type: 'checklist', ...(parsedRaw.checklist as Record<string, unknown>)});
      }

      // Reshape flat schema action fields into structured payload objects
      const rawActions = Array.isArray(parsedRaw.actions)
        ? parsedRaw.actions.map((a: any) => ({
            type: a?.type,
            label: a?.label,
            payload: a,
          }))
        : [];

      const structured = normalizeStructuredAgentResponse(
        {
          summary: parsedRaw.summary,
          stage: parsedRaw.stage,
          quickQuestions: parsedRaw.quickQuestions,
          finalBrief: parsedRaw.finalBrief,
          artifacts: rawArtifacts,
          actions: rawActions,
          followUps: parsedRaw.followUps,
        },
        'team',
        safeCurrency,
      );

      res.json({
        ...structured,
        modelUsed: orchestratorModel,
        thoughts: collectedThoughts,
        citations: Array.from(mergedCitations.values()),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({
        error: formatted.message,
        ...(formatted.code ? {code: formatted.code} : {}),
        ...(formatted.billingUrl ? {billingUrl: formatted.billingUrl} : {}),
      });
    }
  });

  // 1b. Dedicated AI Flight & Transport Comparison Agent ($ CAD + check-in/arrival buffers + multimodal city transfer)
  app.post('/api/ai/flights-search', async (req: Request, res: Response) => {
    try {
      const {
        origin = 'Montréal (YUL)',
        destination = '',
        departDate = '',
        returnDate = '',
        mode = 'FLIGHT',
        legScope = 'roundtrip',
        preferences = '',
      } = (req.body ?? {}) as {
        origin?: string;
        destination?: string;
        departDate?: string;
        returnDate?: string;
        mode?: 'FLIGHT' | 'TRANSIT' | 'DRIVING';
        legScope?: 'roundtrip' | 'outbound' | 'return';
        preferences?: string;
      };

      const safeDest = String(destination || '').trim();
      const safeOrig = String(origin || 'Montréal (YUL)').trim();
      if (!safeDest) {
        return res.status(400).json({error: 'Destination requise pour rechercher des vols ou transports.'});
      }

      const budgetGate = checkAndReserveBudget('ai_chat', 1);
      if (!budgetGate.allowed) {
        return res.status(429).json({
          error: budgetGate.reason || 'Budget mensuel API atteint.',
          budgetExceeded: true,
        });
      }

      const ai = getAiClient();
      const safeMode: 'FLIGHT' | 'TRANSIT' | 'DRIVING' =
        mode === 'TRANSIT' || mode === 'DRIVING' ? mode : 'FLIGHT';

      const prompt = [
        `Tu es l'agent spécialiste Vols & Transports de Viamap. Réponds UNIQUEMENT en JSON valide (aucun texte hors JSON).`,
        `Recherche et compare 4 options réalistes et distinctes pour :`,
        `- Départ : ${safeOrig}`,
        `- Destination : ${safeDest}`,
        `- Date aller : ${departDate || 'à proposer (prochain mois)'}`,
        `- Date retour : ${returnDate || 'non précisée'}`,
        `- Mode demandé : ${safeMode} (${legScope})`,
        preferences ? `- Préférences voyageur : ${preferences}` : '',
        `RÈGLES OBLIGATOIRES :`,
        `1. Tous les prix doivent être en $ CAD (entier réaliste).`,
        `2. Inclure des horaires précis HH:MM (départ/arrivée aller et retour si roundtrip), numéro de vol/train réaliste, compagnie/opérateur réel, nombre d'escales.`,
        `3. Inclure les temps tampons réels : checkInBufferMin (150 min vol international, 90 min vol domestique, 30 min train/bus, 10 min voiture) et arrivalBufferMin (45-55 min douanes/bagages intl, 25 min domestique, 15 min train/voiture).`,
        `4. Ajouter dans multimodalNote un conseil concret pour rejoindre le centre-ville ou éviter les bouchons (ex: "Métro ligne rouge 25 min", "P+R périphérie + tramway sans bouchon").`,
        `Schéma JSON strict :`,
        `{"summary":"1 phrase synthétique","options":[{"id":"opt-1","mode":"${safeMode}","carrier":"Air Transat","serviceNumber":"TS 480","origin":"${safeOrig}","destination":"${safeDest}","departDate":"${departDate}","departTime":"20:45","arriveTime":"08:25","returnDate":"${returnDate}","returnDepartTime":"11:20","returnArriveTime":"14:05","durationLabel":"6h40","durationMin":400,"stopsCount":0,"stopsLabel":"Direct","priceCad":920,"checkInBufferMin":150,"arrivalBufferMin":45,"multimodalNote":"Métro aéroport → centre en 22 min","notes":"Bagage cabine inclus · horaire idéal pour arriver le matin","recommended":true}]}`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          temperature: 0.35,
          responseMimeType: 'application/json',
        },
      });

      const rawText = (response.text || '').trim();
      const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
      let parsed: {summary?: string; options?: unknown[]} = {};
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        const match = cleaned.match(/\{[\s\S]*\}/);
        if (match) parsed = JSON.parse(match[0]);
      }

      const rawOptions = Array.isArray(parsed.options) ? parsed.options : [];
      const normalized = rawOptions.slice(0, 6).map((item: any, idx: number) => ({
        id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : `opt-${idx + 1}`,
        mode:
          item?.mode === 'TRANSIT' || item?.mode === 'DRIVING' || item?.mode === 'FLIGHT'
            ? item.mode
            : safeMode,
        carrier: String(item?.carrier || (safeMode === 'FLIGHT' ? 'Compagnie aérienne' : safeMode === 'TRANSIT' ? 'Train / Bus' : 'Itinéraire voiture')).trim(),
        serviceNumber: String(item?.serviceNumber || `#${idx + 1}`).trim(),
        origin: String(item?.origin || safeOrig).trim(),
        destination: String(item?.destination || safeDest).trim(),
        departDate: typeof item?.departDate === 'string' && item.departDate ? item.departDate : departDate,
        departTime: typeof item?.departTime === 'string' && item.departTime ? item.departTime : '09:00',
        arriveTime: typeof item?.arriveTime === 'string' && item.arriveTime ? item.arriveTime : '15:30',
        returnDate: typeof item?.returnDate === 'string' && item.returnDate ? item.returnDate : returnDate,
        returnDepartTime: typeof item?.returnDepartTime === 'string' ? item.returnDepartTime : undefined,
        returnArriveTime: typeof item?.returnArriveTime === 'string' ? item.returnArriveTime : undefined,
        durationLabel: String(item?.durationLabel || '6h30').trim(),
        durationMin: Number.isFinite(Number(item?.durationMin)) ? Math.max(20, Math.round(Number(item.durationMin))) : 360,
        stopsCount: Number.isFinite(Number(item?.stopsCount)) ? Math.max(0, Math.round(Number(item.stopsCount))) : 0,
        stopsLabel: String(item?.stopsLabel || 'Direct').trim(),
        priceCad: Number.isFinite(Number(item?.priceCad)) ? Math.max(10, Math.round(Number(item.priceCad))) : 850,
        checkInBufferMin: Number.isFinite(Number(item?.checkInBufferMin))
          ? Math.max(0, Math.round(Number(item.checkInBufferMin)))
          : safeMode === 'FLIGHT'
            ? 150
            : 25,
        arrivalBufferMin: Number.isFinite(Number(item?.arrivalBufferMin))
          ? Math.max(0, Math.round(Number(item.arrivalBufferMin)))
          : safeMode === 'FLIGHT'
            ? 45
            : 15,
        multimodalNote: typeof item?.multimodalNote === 'string' ? item.multimodalNote.trim() : undefined,
        notes: typeof item?.notes === 'string' ? item.notes.trim() : undefined,
        recommended: Boolean(item?.recommended || idx === 0),
      }));

      res.json({
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : `${normalized.length} options comparées en $ CAD avec délais d'enregistrement et transfert.`,
        options: normalized,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({
        error: formatted.message,
        ...(formatted.code ? {code: formatted.code} : {}),
        ...(formatted.billingUrl ? {billingUrl: formatted.billingUrl} : {}),
      });
    }
  });

  // 2. Fast Cost-Safe Travel Dossier (gemini-helium — ~40x cheaper than Deep Research agent!)
  app.post('/api/ai/research/start', async (req: Request, res: Response) => {
    try {
      const {topic, destination, travelStyle, extraContext} = req.body as {
        topic?: string;
        destination?: string;
        travelStyle?: string;
        extraContext?: string;
      };

      const cleanTopic = typeof topic === 'string' ? topic.trim().slice(0, 1000) : '';
      if (!cleanTopic) {
        return res.status(400).json({error: 'Veuillez indiquer un sujet ou un lieu à rechercher.'});
      }

      const gate = checkAndReserveBudget('ai_chat', 1);
      if (!gate.allowed) {
        return res.status(429).json({error: gate.reason});
      }

      const ai = getAiClient();
      const prompt = [
        `Rédige un dossier de préparation de voyage concis, concret et chiffré en français sur : ${cleanTopic}.`,
        destination ? `Destination principale : ${String(destination).trim().slice(0, 200)}.` : '',
        travelStyle ? `Mode de déplacement / style : ${String(travelStyle).trim().slice(0, 120)}.` : '',
        extraContext ? `Contraintes / contexte : ${String(extraContext).trim().slice(0, 800)}.` : '',
        '',
        'Structure claire en Markdown :',
        '1. Synthèse & meilleure période / météo locale',
        '2. Accès & transports multimodaux (trains, vols, bus, vélo, rando)',
        '3. Incontournables, sentiers ou étapes recommandées',
        '4. Logistique, budget estimatif, sécurité et points de vigilance hors-ligne',
      ]
        .filter(Boolean)
        .join('\n');

      const snap = computeBudgetSummary(refreshBudgetMonth());
      let tools: any[] | undefined = undefined;
      if (!snap.strictConservation) {
        const gGate = checkAndReserveBudget('ai_grounding', 1);
        if (gGate.allowed) {
          tools = [{type: 'google_search'}];
        }
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        ...(tools ? {tools} : {}),
        generation_config: {thinking_level: 'low'},
        store: false,
      });

      const extracted = extractInteractionDetails(interaction);
      const dossierId = `dossier_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      fastResearchDossiers.set(dossierId, {
        id: dossierId,
        status: 'completed',
        reportText: extracted.text || 'Dossier généré.',
        thoughts: extracted.thoughts,
        searchQueries: extracted.searchQueries,
        citations: extracted.citations,
        error: null,
      });
      if (fastResearchDossiers.size > 30) {
        const firstKey = fastResearchDossiers.keys().next().value;
        if (firstKey) fastResearchDossiers.delete(firstKey);
      }

      res.json({
        interactionId: dossierId,
        status: 'completed',
        reportText: extracted.text,
        citations: extracted.citations,
      });
    } catch (err) {
      const {status, message} = formatApiError(err);
      res.status(status).json({error: message});
    }
  });

  app.get('/api/ai/research/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const dossier = fastResearchDossiers.get(id);
    if (!dossier) {
      return res.status(404).json({error: 'Session de recherche introuvable.'});
    }
    res.json(dossier);
  });

  // 3. Semantic Search & Match using gemini-embedding-2
  app.post('/api/ai/semantic-search', async (req: Request, res: Response) => {
    try {
      const {query, items} = req.body as {
        query?: string;
        items?: Array<{id: string; title: string; text: string; type: string}>;
      };

      const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 600) : '';
      if (!cleanQuery) {
        return res.status(400).json({error: 'Requête de recherche vide.'});
      }
      if (!Array.isArray(items) || items.length === 0) {
        return res.json({matches: []});
      }

      const boundedItems = items.slice(0, 40).map((item) => ({
        id: String(item.id || ''),
        title: String(item.title || '').slice(0, 200),
        text: String(item.text || '').slice(0, 1200),
        type: String(item.type || 'note'),
      }));

      const ai = getAiClient();
      const contents = [cleanQuery, ...boundedItems.map((i) => `${i.title}\n${i.text}`)];

      const embedResult = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents,
      });

      const embeddings = embedResult.embeddings ?? [];
      const queryVec = embeddings[0]?.values ?? [];

      const ranked = boundedItems
        .map((item, idx) => {
          const itemVec = embeddings[idx + 1]?.values ?? [];
          const score = cosineSimilarity(queryVec, itemVec);
          return {
            id: item.id,
            title: item.title,
            type: item.type,
            snippet: item.text.slice(0, 180),
            score: Math.round(score * 1000) / 1000,
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 12);

      res.json({matches: ranked});
    } catch (err) {
      const {status, message} = formatApiError(err);
      res.status(status).json({error: message});
    }
  });

  // 4. Fast Structured Extraction from Gmail Confirmations / Travel Invoices (gemini-3.5-flash-lite)
  app.post('/api/ai/extract-confirmations', async (req: Request, res: Response) => {
    try {
      const {snippets} = req.body as {
        snippets?: Array<{id: string; subject: string; from: string; date: string; snippet: string}>;
      };

      if (!Array.isArray(snippets) || snippets.length === 0) {
        return res.json({bookings: []});
      }

      const trimmed = snippets.slice(0, 15).map((s) => ({
        id: String(s.id || '').slice(0, 80),
        subject: String(s.subject || '').slice(0, 200),
        from: String(s.from || '').slice(0, 120),
        date: String(s.date || '').slice(0, 60),
        snippet: String(s.snippet || '').slice(0, 500),
      }));

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `Analyse ces emails de confirmation/factures de voyage et extrais les réservations structurées (vols, hôtels, trains, locations, activités, factures).\n\n${JSON.stringify(trimmed)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              bookings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    sourceId: {type: 'string'},
                    title: {type: 'string'},
                    category: {
                      type: 'string',
                      enum: ['flight', 'lodging', 'transport', 'activity', 'food', 'other'],
                    },
                    date: {type: 'string'},
                    location: {type: 'string'},
                    confirmationCode: {type: 'string'},
                    amount: {type: 'number'},
                    currency: {type: 'string'},
                  },
                  required: ['sourceId', 'title', 'category'],
                },
              },
            },
            required: ['bookings'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{"bookings":[]}');
      res.json({bookings: Array.isArray(parsed.bookings) ? parsed.bookings : []});
    } catch (err) {
      const {status, message} = formatApiError(err);
      res.status(status).json({error: message});
    }
  });

  // 5. Server-side Elevation API proxy (FREE Open-Meteo Copernicus/SRTM DEM FIRST + 24h cache = $0/mo!)
  const elevationCache = new Map<string, {payload: unknown; expiresAt: number}>();

  app.post('/api/maps/elevation', async (req: Request, res: Response) => {
    try {
      const {points} = req.body as {points?: Array<{lat: number; lng: number}>};
      if (!Array.isArray(points) || points.length === 0) {
        return res.status(400).json({error: 'Points manquants.'});
      }

      const maxBatch = 80;
      const sampled =
        points.length <= maxBatch
          ? points
          : points
              .filter((_, idx) => idx % Math.max(1, Math.floor(points.length / maxBatch)) === 0)
              .slice(0, maxBatch);

      const valid = sampled.filter(
        (p) =>
          typeof p?.lat === 'number' &&
          typeof p?.lng === 'number' &&
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lng) &&
          p.lat >= -90 &&
          p.lat <= 90 &&
          p.lng >= -180 &&
          p.lng <= 180,
      );
      if (valid.length === 0) {
        return res.status(400).json({error: 'Coordonnées invalides.'});
      }

      const cacheKey = valid.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');
      const cached = elevationCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return res.json(cached.payload);
      }

      // Primary: FREE Open-Meteo Copernicus/SRTM DEM Elevation ($0.00 forever)
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const lats = valid.map((p) => p.lat.toFixed(5)).join(',');
        const lngs = valid.map((p) => p.lng.toFixed(5)).join(',');
        const omUrl = `https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(lats)}&longitude=${encodeURIComponent(lngs)}`;
        const omRes = await fetch(omUrl, {signal: controller.signal});
        clearTimeout(timeout);
        if (omRes.ok) {
          const omData = (await omRes.json()) as {elevation?: number[]};
          const elevList = Array.isArray(omData.elevation) ? omData.elevation : [];
          if (elevList.length === valid.length) {
            const payload = {
              status: 'OK',
              source: 'open-meteo',
              elevations: valid.map((pt, idx) => ({
                lat: pt.lat,
                lng: pt.lng,
                elevation:
                  typeof elevList[idx] === 'number' && Number.isFinite(elevList[idx])
                    ? Math.round(elevList[idx] * 10) / 10
                    : 0,
              })),
            };
            elevationCache.set(cacheKey, {payload, expiresAt: Date.now() + 24 * 3600 * 1000});
            if (elevationCache.size > 120) {
              const firstKey = elevationCache.keys().next().value;
              if (firstKey) elevationCache.delete(firstKey);
            }
            return res.json(payload);
          }
        }
      } catch {
        // Fall through to Google Elevation API only if Open-Meteo is unreachable
      }

      const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
      if (apiKey) {
        const locationsParam = valid
          .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
          .join('|');
        const url = `https://maps.googleapis.com/maps/api/elevation/json?locations=${encodeURIComponent(locationsParam)}&key=${encodeURIComponent(apiKey)}`;
        const upstream = await fetch(url);
        if (upstream.ok) {
          const data = (await upstream.json()) as {
            status?: string;
            results?: Array<{elevation: number; location: {lat: number; lng: number}}>;
          };
          if (
            data.status === 'OK' &&
            Array.isArray(data.results) &&
            data.results.length === valid.length
          ) {
            return res.json({
              status: 'OK',
              source: 'google',
              elevations: data.results.map((r) => ({
                lat: r.location.lat,
                lng: r.location.lng,
                elevation: Math.round(r.elevation * 10) / 10,
              })),
            });
          }
        }
      }

      res.status(502).json({error: "Service d'altitude temporairement indisponible."});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur Elevation API';
      res.status(500).json({error: message});
    }
  });

  // 5b. Server-side Reverse Geocoding (FREE OpenStreetMap Nominatim FIRST + 24h cache = $0/mo!)
  const geocodeCache = new Map<string, {payload: unknown; expiresAt: number}>();

  app.post('/api/maps/reverse-geocode', async (req: Request, res: Response) => {
    try {
      const {lat, lng} = req.body as {lat?: number; lng?: number};
      if (
        typeof lat !== 'number' ||
        typeof lng !== 'number' ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        return res.status(400).json({error: 'Coordonnées invalides.'});
      }

      const fallbackLabel = `Lieu (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      const cacheKey = `rev:${lat.toFixed(3)},${lng.toFixed(3)}`;
      const cached = geocodeCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return res.json(cached.payload);
      }

      // Primary: FREE OpenStreetMap Nominatim ($0.00)
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&accept-language=fr&zoom=12`;
        const nomRes = await fetch(nomUrl, {
          headers: {'User-Agent': 'ViamapTravelPlanner/1.0'},
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (nomRes.ok) {
          const nom = (await nomRes.json()) as {
            name?: string;
            display_name?: string;
            address?: {
              city?: string;
              town?: string;
              village?: string;
              municipality?: string;
              county?: string;
              state?: string;
              country?: string;
            };
          };
          const addr = nom.address ?? {};
          const city =
            addr.city ||
            addr.town ||
            addr.village ||
            addr.municipality ||
            nom.name ||
            addr.county ||
            '';
          const country = addr.country || '';
          const label =
            city && country
              ? `${city}, ${country}`
              : city || nom.display_name?.split(',').slice(0, 2).join(',').trim() || fallbackLabel;
          const payload = {
            label,
            city: city || undefined,
            country: country || undefined,
            source: 'nominatim',
          };
          geocodeCache.set(cacheKey, {payload, expiresAt: Date.now() + 24 * 3600 * 1000});
          return res.json(payload);
        }
      } catch {
        // Fallback to Google Geocoding only if Nominatim fails
      }

      const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
      if (apiKey) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 3500);
          const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat.toFixed(5)},${lng.toFixed(5)}&language=fr&result_type=locality|administrative_area_level_2|natural_feature|point_of_interest|route&key=${encodeURIComponent(apiKey)}`;
          const upstream = await fetch(url, {signal: controller.signal});
          clearTimeout(timeout);
          if (upstream.ok) {
            const data = (await upstream.json()) as {
              status?: string;
              results?: Array<{
                formatted_address?: string;
                address_components?: Array<{long_name: string; types: string[]}>;
              }>;
            };
            if (data.status === 'OK' && Array.isArray(data.results) && data.results.length > 0) {
              const first = data.results[0];
              const comps = first.address_components ?? [];
              const locality =
                comps.find((c) => c.types.includes('locality'))?.long_name ||
                comps.find((c) => c.types.includes('administrative_area_level_2'))?.long_name ||
                comps.find((c) => c.types.includes('natural_feature'))?.long_name ||
                '';
              const country = comps.find((c) => c.types.includes('country'))?.long_name || '';
              const label =
                locality && country
                  ? `${locality}, ${country}`
                  : locality || first.formatted_address || fallbackLabel;
              return res.json({
                label,
                city: locality || undefined,
                country: country || undefined,
                source: 'google',
              });
            }
          }
        } catch {
          // Fall back to coords
        }
      }

      res.json({label: fallbackLabel, source: 'coords'});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur reverse-geocode';
      res.status(500).json({error: message});
    }
  });

  // 5c. Server-side Forward Geocoding (FREE Nominatim FIRST + 24h cache = $0/mo!)
  app.post('/api/maps/geocode', async (req: Request, res: Response) => {
    try {
      const {query} = req.body as {query?: string};
      const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 160) : '';
      if (cleanQuery.length < 2) {
        return res.status(400).json({error: 'Requête de lieu trop courte.'});
      }

      const cacheKey = `fwd:${cleanQuery.toLowerCase()}`;
      const cached = geocodeCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return res.json(cached.payload);
      }

      // Primary: FREE Nominatim
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(cleanQuery)}&limit=1&accept-language=fr`;
        const nomRes = await fetch(nomUrl, {
          headers: {'User-Agent': 'ViamapTravelPlanner/1.0'},
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (nomRes.ok) {
          const rows = (await nomRes.json()) as Array<{
            display_name?: string;
            lat?: string;
            lon?: string;
          }>;
          const first = rows?.[0];
          const lat = first?.lat ? Number(first.lat) : NaN;
          const lng = first?.lon ? Number(first.lon) : NaN;
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            const payload = {
              found: true,
              label:
                first?.display_name?.split(',').slice(0, 2).join(',').trim() || cleanQuery,
              lat,
              lng,
              source: 'nominatim',
            };
            geocodeCache.set(cacheKey, {payload, expiresAt: Date.now() + 24 * 3600 * 1000});
            return res.json(payload);
          }
        }
      } catch {
        // Fallback to Google Geocoding
      }

      const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
      if (apiKey) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 3500);
          const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(cleanQuery)}&language=fr&key=${encodeURIComponent(apiKey)}`;
          const upstream = await fetch(url, {signal: controller.signal});
          clearTimeout(timeout);
          if (upstream.ok) {
            const data = (await upstream.json()) as {
              status?: string;
              results?: Array<{
                formatted_address?: string;
                geometry?: {location?: {lat: number; lng: number}};
              }>;
            };
            const first = data.results?.[0];
            if (
              data.status === 'OK' &&
              first?.geometry?.location &&
              Number.isFinite(first.geometry.location.lat) &&
              Number.isFinite(first.geometry.location.lng)
            ) {
              return res.json({
                found: true,
                label: first.formatted_address || cleanQuery,
                lat: first.geometry.location.lat,
                lng: first.geometry.location.lng,
                source: 'google',
              });
            }
          }
        } catch {
          // Not found
        }
      }

      res.json({found: false, label: cleanQuery});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur geocode';
      res.status(500).json({error: message});
    }
  });

  // 5d. Rich Place Details (Places API New primary + Legacy Places fallback, cached 30m)
  interface EnrichedPlaceDetailResponse {
    found: boolean;
    placeId?: string;
    name?: string;
    formattedAddress?: string;
    rating?: number;
    userRatingCount?: number;
    priceLevelLabel?: string;
    openNow?: boolean;
    todayHours?: string;
    weekdayDescriptions?: string[];
    editorialSummary?: string;
    photoUrl?: string;
    googleMapsUri?: string;
    websiteUri?: string;
    source?: 'places_v1' | 'places_legacy';
  }

  const placeDetailsCache = new Map<
    string,
    {data: EnrichedPlaceDetailResponse; expiresAt: number}
  >();

  const formatPriceLevel = (raw?: string | number | null): string | undefined => {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw === 'number') {
      if (raw <= 0) return 'Gratuit';
      return '$'.repeat(Math.min(4, Math.max(1, Math.round(raw))));
    }
    switch (raw) {
      case 'PRICE_LEVEL_FREE':
        return 'Gratuit';
      case 'PRICE_LEVEL_INEXPENSIVE':
        return '$';
      case 'PRICE_LEVEL_MODERATE':
        return '$$';
      case 'PRICE_LEVEL_EXPENSIVE':
        return '$$$';
      case 'PRICE_LEVEL_VERY_EXPENSIVE':
        return '$$$$';
      default:
        return undefined;
    }
  };

  const extractTodayHours = (weekdayDescriptions?: string[]): string | undefined => {
    if (!Array.isArray(weekdayDescriptions) || weekdayDescriptions.length === 0) return undefined;
    // Google returns Monday-first (0 = Monday ... 6 = Sunday)
    const jsDay = new Date().getDay(); // 0 = Sun, 1 = Mon ...
    const monIdx = jsDay === 0 ? 6 : jsDay - 1;
    return weekdayDescriptions[monIdx] ?? weekdayDescriptions[0];
  };

  app.post('/api/maps/place-details', async (req: Request, res: Response) => {
    try {
      const {placeId, query, lat, lng} = req.body as {
        placeId?: string;
        query?: string;
        lat?: number;
        lng?: number;
      };
      const cleanPlaceId =
        typeof placeId === 'string' && /^[A-Za-z0-9_-]{8,160}$/.test(placeId.trim())
          ? placeId.trim()
          : '';
      const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 160) : '';
      const hasCoords =
        typeof lat === 'number' &&
        typeof lng === 'number' &&
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180;

      if (!cleanPlaceId && cleanQuery.length < 2) {
        return res.status(400).json({error: 'placeId ou query requis.'});
      }

      const cacheKey = cleanPlaceId
        ? `pid:${cleanPlaceId}`
        : `q:${cleanQuery.toLowerCase()}|${hasCoords ? `${lat!.toFixed(2)},${lng!.toFixed(2)}` : ''}`;
      const cached = placeDetailsCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return res.json(cached.data);
      }

      const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        return res.json({found: false});
      }

      const placeGate = checkAndReserveBudget('maps_place_details', 1);
      if (!placeGate.allowed) {
        return res.json({found: false, budgetLimited: true});
      }

      // Lean Places API (New) field mask (drops editorialSummary & websiteUri to avoid Enterprise+Atmosphere tier)
      const fieldMaskBase = [
        'id',
        'displayName',
        'formattedAddress',
        'rating',
        'userRatingCount',
        'priceLevel',
        'regularOpeningHours',
        'photos',
        'googleMapsUri',
      ];

      try {
        interface GooglePlaceV1 {
          id?: string;
          displayName?: {text?: string};
          formattedAddress?: string;
          rating?: number;
          userRatingCount?: number;
          priceLevel?: string;
          regularOpeningHours?: {openNow?: boolean; weekdayDescriptions?: string[]};
          photos?: Array<{name?: string}>;
          googleMapsUri?: string;
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4500);
        let placeObj: GooglePlaceV1 | null = null;

        if (cleanPlaceId) {
          const v1Res = await fetch(
            `https://places.googleapis.com/v1/places/${encodeURIComponent(cleanPlaceId)}?languageCode=fr`,
            {
              headers: {
                'X-Goog-Api-Key': apiKey,
                'X-Goog-FieldMask': fieldMaskBase.join(','),
              },
              signal: controller.signal,
            },
          );
          if (v1Res.ok) {
            placeObj = (await v1Res.json()) as GooglePlaceV1;
          }
        } else {
          const searchBody: Record<string, unknown> = {
            textQuery: cleanQuery,
            languageCode: 'fr',
            maxResultCount: 1,
          };
          if (hasCoords) {
            searchBody.locationBias = {
              circle: {
                center: {latitude: lat, longitude: lng},
                radius: 25000,
              },
            };
          }
          const v1Res = await fetch('https://places.googleapis.com/v1/places:searchText', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': apiKey,
              'X-Goog-FieldMask': fieldMaskBase.map((f) => `places.${f}`).join(','),
            },
            body: JSON.stringify(searchBody),
            signal: controller.signal,
          });
          if (v1Res.ok) {
            const payload = (await v1Res.json()) as {places?: GooglePlaceV1[]};
            placeObj = payload.places?.[0] ?? null;
          }
        }
        clearTimeout(timeout);

        if (placeObj && (placeObj.displayName?.text || placeObj.formattedAddress)) {
          const photoName = placeObj.photos?.[0]?.name;
          const weekdayDescriptions = placeObj.regularOpeningHours?.weekdayDescriptions;
          const result: EnrichedPlaceDetailResponse = {
            found: true,
            placeId: placeObj.id,
            name: placeObj.displayName?.text,
            formattedAddress: placeObj.formattedAddress,
            rating:
              typeof placeObj.rating === 'number' && Number.isFinite(placeObj.rating)
                ? placeObj.rating
                : undefined,
            userRatingCount:
              typeof placeObj.userRatingCount === 'number' &&
              Number.isFinite(placeObj.userRatingCount)
                ? placeObj.userRatingCount
                : undefined,
            priceLevelLabel: formatPriceLevel(placeObj.priceLevel),
            openNow:
              typeof placeObj.regularOpeningHours?.openNow === 'boolean'
                ? placeObj.regularOpeningHours.openNow
                : undefined,
            todayHours: extractTodayHours(weekdayDescriptions),
            weekdayDescriptions,
            photoUrl:
              photoName && /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(photoName)
                ? `/api/maps/place-photo?name=${encodeURIComponent(photoName)}`
                : undefined,
            googleMapsUri: placeObj.googleMapsUri,
            source: 'places_v1',
          };
          placeDetailsCache.set(cacheKey, {data: result, expiresAt: Date.now() + 30 * 60 * 1000});
          return res.json(result);
        }
      } catch {
        // Avoid triggering redundant Legacy Places API double-billing
      }

      const empty: EnrichedPlaceDetailResponse = {found: false};
      placeDetailsCache.set(cacheKey, {data: empty, expiresAt: Date.now() + 10 * 60 * 1000});
      res.json(empty);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur place-details';
      res.status(500).json({error: message});
    }
  });

  // 5e. Server-side Place Photo Proxy (budget-guarded + short latency buffer cache)
  const photoTempCache = new Map<string, {buf: Buffer; contentType: string; expiresAt: number}>();

  app.get('/api/maps/place-photo', async (req: Request, res: Response) => {
    try {
      const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        return res.status(404).end();
      }
      const photoName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      const photoRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';

      let targetUrl = '';
      let cacheId = '';
      if (photoName && /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(photoName)) {
        cacheId = photoName;
        targetUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=480&maxHeightPx=270&key=${encodeURIComponent(apiKey)}`;
      } else if (photoRef && /^[A-Za-z0-9_-]{10,400}$/.test(photoRef)) {
        cacheId = photoRef;
        targetUrl = `https://maps.googleapis.com/maps/api/place/photo?maxwidth=480&photo_reference=${encodeURIComponent(photoRef)}&key=${encodeURIComponent(apiKey)}`;
      } else {
        return res.status(400).json({error: 'Paramètre photo invalide.'});
      }

      const hit = photoTempCache.get(cacheId);
      if (hit && Date.now() < hit.expiresAt) {
        res.setHeader('Content-Type', hit.contentType);
        res.setHeader('Cache-Control', 'public, max-age=1800');
        return res.send(hit.buf);
      }

      const photoGate = checkAndReserveBudget('maps_place_photo', 1);
      if (!photoGate.allowed) {
        return res.status(404).end();
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(targetUrl, {redirect: 'follow', signal: controller.signal});
      clearTimeout(timeout);
      if (!upstream.ok) {
        return res.status(404).end();
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        return res.status(404).end();
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      photoTempCache.set(cacheId, {buf, contentType, expiresAt: Date.now() + 20 * 60 * 1000});
      if (photoTempCache.size > 40) {
        const firstKey = photoTempCache.keys().next().value;
        if (firstKey) photoTempCache.delete(firstKey);
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  });

  // 6. Live Multi-Currency Exchange Rates (EUR base, 6h cache + deterministic fallback)
  let cachedFx: {rates: Record<string, number>; updatedAt: string; live: boolean; expiresAt: number} | null =
    null;

  app.get('/api/fx/rates', async (_req: Request, res: Response) => {
    const {FALLBACK_RATES_EUR} = await import('./src/utils/currency');
    if (cachedFx && Date.now() < cachedFx.expiresAt) {
      return res.json({
        base: 'EUR',
        rates: cachedFx.rates,
        updatedAt: cachedFx.updatedAt,
        live: cachedFx.live,
      });
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const upstream = await fetch('https://open.er-api.com/v6/latest/EUR', {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (upstream.ok) {
        const json = (await upstream.json()) as {rates?: Record<string, number>};
        if (json?.rates && typeof json.rates.USD === 'number') {
          const merged = {...FALLBACK_RATES_EUR, ...json.rates, EUR: 1};
          cachedFx = {
            rates: merged,
            updatedAt: new Date().toISOString(),
            live: true,
            expiresAt: Date.now() + 6 * 3600 * 1000,
          };
          return res.json({
            base: 'EUR',
            rates: cachedFx.rates,
            updatedAt: cachedFx.updatedAt,
            live: true,
          });
        }
      }
    } catch {
      // Fallback gracefully when offline or rate-limited
    }
    res.json({
      base: 'EUR',
      rates: FALLBACK_RATES_EUR,
      updatedAt: new Date().toISOString(),
      live: false,
    });
  });

  // 7. Real Local Multi-Day Weather Forecast (Google Maps Weather API + Open-Meteo fallback, 30min cache)
  const weatherCache = new Map<string, {payload: unknown; expiresAt: number}>();

  app.get('/api/weather', async (req: Request, res: Response) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        return res.status(400).json({error: 'Coordonnées invalides pour la météo.'});
      }

      const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
      const hit = weatherCache.get(cacheKey);
      if (hit && Date.now() < hit.expiresAt) {
        return res.json(hit.payload);
      }

      const {formatWeatherWeekdayFr, mapGoogleWeatherType, mapWmoCodeToWeather} = await import(
        './src/utils/weather'
      );

      // Primary: FREE Open-Meteo 5-day forecast ($0.00 forever, 60min cache)
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const omUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(
          4,
        )}&longitude=${lng.toFixed(
          4,
        )}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=5&timezone=auto`;
        const omRes = await fetch(omUrl, {signal: controller.signal});
        clearTimeout(timeout);

        if (omRes.ok) {
          const omJson = (await omRes.json()) as {
            daily?: {
              time?: string[];
              weathercode?: number[];
              temperature_2m_min?: number[];
              temperature_2m_max?: number[];
              precipitation_probability_max?: number[];
            };
          };

          const times = omJson?.daily?.time ?? [];
          const codes = omJson?.daily?.weathercode ?? [];
          const mins = omJson?.daily?.temperature_2m_min ?? [];
          const maxs = omJson?.daily?.temperature_2m_max ?? [];
          const probs = omJson?.daily?.precipitation_probability_max ?? [];

          if (times.length > 0) {
            const days = times.slice(0, 5).map((dateIso, i) => {
              const mapped = mapWmoCodeToWeather(Number(codes[i] ?? 0));
              const precipProb = Math.round(Number(probs[i] ?? 0));
              return {
                date: dateIso,
                dayShortFr: formatWeatherWeekdayFr(dateIso),
                tempMin: Math.round(Number(mins[i] ?? 10)),
                tempMax: Math.round(Number(maxs[i] ?? 20)),
                precipProb,
                conditionLabel: mapped.conditionLabel,
                iconKind: mapped.iconKind,
                isRainy: mapped.isRainy || precipProb >= 50,
              };
            });

            const payload = {
              source: 'open_meteo' as const,
              days,
              fetchedAt: new Date().toISOString(),
            };
            weatherCache.set(cacheKey, {payload, expiresAt: Date.now() + 60 * 60 * 1000});
            return res.json(payload);
          }
        }
      } catch {
        // Fall through to Google Weather API only if Open-Meteo is unreachable
      }

      const gmpKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
      if (gmpKey) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const gmpUrl = `https://weather.googleapis.com/v1/forecast/days:lookup?key=${encodeURIComponent(
          gmpKey,
        )}&location.latitude=${lat.toFixed(4)}&location.longitude=${lng.toFixed(4)}&days=5`;
        const gmpRes = await fetch(gmpUrl, {
          headers: {'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio'},
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (gmpRes.ok) {
          const gmpJson = (await gmpRes.json()) as {forecastDays?: any[]};
          if (Array.isArray(gmpJson.forecastDays) && gmpJson.forecastDays.length > 0) {
            const days = gmpJson.forecastDays.slice(0, 5).map((d) => {
              const yr = d?.displayDate?.year;
              const mo = String(d?.displayDate?.month || 1).padStart(2, '0');
              const dy = String(d?.displayDate?.day || 1).padStart(2, '0');
              const dateIso = yr ? `${yr}-${mo}-${dy}` : new Date().toISOString().slice(0, 10);
              const condType = d?.daytimeForecast?.weatherCondition?.type;
              const mapped = mapGoogleWeatherType(condType);
              const precipProb = Math.round(
                Number(d?.daytimeForecast?.precipitation?.probability?.percent ?? 0),
              );
              return {
                date: dateIso,
                dayShortFr: formatWeatherWeekdayFr(dateIso),
                tempMin: Math.round(Number(d?.minTemperature?.degrees ?? 10)),
                tempMax: Math.round(Number(d?.maxTemperature?.degrees ?? 20)),
                precipProb,
                conditionLabel: mapped.conditionLabel,
                iconKind: mapped.iconKind,
                isRainy: mapped.isRainy || precipProb >= 50,
              };
            });
            const payload = {
              source: 'google_weather' as const,
              days,
              fetchedAt: new Date().toISOString(),
            };
            weatherCache.set(cacheKey, {payload, expiresAt: Date.now() + 60 * 60 * 1000});
            return res.json(payload);
          }
        }
      }

      return res.status(502).json({error: 'Prévisions météo indisponibles.'});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur météo';
      res.status(500).json({error: message});
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: false,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Serve a WebSocket-free /@vite/client shim when HMR is disabled so the browser
    // never attempts an unreachable HMR WebSocket connection behind Cloud Run.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const {search, hash} = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const KILL_SWITCH_SW = `
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {}
    try {
      await self.registration.unregister();
    } catch {}
    try {
      const clientsList = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
      for (const client of clientsList) {
        if ('navigate' in client) {
          client.navigate(client.url).catch(() => {});
        }
      }
    } catch {}
  })());
});
`;

    // Force-purge any legacy dev Service Worker (VitePWA devOptions) that may still be pinned in a user's browser
    app.get(['/dev-sw.js', '/sw.js'], (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.send(KILL_SWITCH_SW);
    });

    app.get('/registerSW.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.send(`
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
}
if ('caches' in window) {
  caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
}
`);
    });

    app.use((req: Request, res: Response, next) => {
      const origSetHeader = res.setHeader.bind(res);
      res.setHeader = ((name: string, value: number | string | readonly string[]) => {
        if (name.toLowerCase() === 'cache-control' && !req.url.startsWith('/node_modules/.vite/')) {
          return origSetHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }
        return origSetHeader(name, value);
      }) as typeof res.setHeader;
      origSetHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          }
        },
      }),
    );
    app.get('*', (req: Request, res: Response) => {
      if (
        req.path.startsWith('/assets/') ||
        req.path.startsWith('/api/') ||
        /\.(js|mjs|css|map|png|jpg|jpeg|svg|ico|woff|woff2|json)$/i.test(req.path)
      ) {
        res.status(404).send('Not Found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Viamap server running at http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Viamap server:', err);
  process.exit(1);
});
