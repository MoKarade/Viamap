import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {APIProvider} from '@vis.gl/react-google-maps';
import type {User} from 'firebase/auth';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Compass,
  HardDrive,
  LogOut,
  Map as MapIcon,
  Moon,
  Navigation,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import {clearAccessToken, googleSignIn, initAuth, logout} from './services/firebase';
import {
  createExpenseInFirestore,
  createNoteInFirestore,
  createTrackInFirestore,
  createTripInFirestore,
  createWaypointInFirestore,
  deleteNoteInFirestore,
  deleteTrackInFirestore,
  deleteTripInFirestore,
  deleteWaypointInFirestore,
  subscribeTripSubcollection,
  subscribeUserTrips,
  updateNoteInFirestore,
  updateTripDetailsInFirestore,
  updateTripOfflineFlag,
  updateTripStatus,
  upsertUserProfile,
} from './services/tripStore';
import {
  createCalendarTimedEvent,
  searchTravelEmails,
  WorkspaceAuthError,
} from './services/workspaceApi';
import {
  deleteOfflineTripPack,
  getAllOfflinePacks,
  loadLocalStateSnapshot,
  saveLocalStateSnapshot,
  saveOfflineTripPack,
  type OfflineTripPack,
} from './services/offlineStore';
import {SignedOutLanding} from './components/SignedOutLanding';
import {MapCanvas} from './components/MapCanvas';
import {PlaceAutocompleteInput} from './components/PlaceAutocompleteInput';
import {RoutePanel} from './components/RoutePanel';
import {
  loadTripChecklist,
  saveTripChecklist,
  TripsPanel,
  type TripSectionTab,
} from './components/TripsPanel';
import {TakeoutTracksPanel} from './components/TakeoutTracksPanel';
import {NotesResearchPanel} from './components/NotesResearchPanel';
import type {ConfirmRequest, ExtractedBooking} from './components/WorkspacePanel';
import {
  ConciergePanel,
  DEFAULT_WELCOME_CHAT_MESSAGE,
  type ExternalAssistantRequest,
} from './components/ConciergePanel';
import {StudioAiPage, type StudioViewId} from './components/StudioAiPage';
import {
  FlightTransportFinderModal,
  type FlightFinderContext,
} from './components/FlightTransportFinderModal';
import {OfflinePackPanel} from './components/OfflinePackPanel';
import {BudgetGuardPanel} from './components/BudgetGuardPanel';
import {ConfirmDialog} from './components/ConfirmDialog';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {SpectralSparkleIcon} from './components/GoogleIcons';
import {convertCurrency, FALLBACK_RATES_EUR, formatCad, normalizeCurrencyCode} from './utils/currency';
import {
  applySelectedFlightToSchedule,
  type FlightTransportSearchOption,
} from './utils/flightSchedule';
import {
  buildMapPointTripPrompt,
  buildMultiPointCircuitPrompt,
  optimizeStopsOrder,
  type AgentAppAction,
  type AgentRoleId,
  type CircuitMapPoint,
  type DepartureOrigin,
  type SpecialistAgentId,
  type TripOptionProposal,
} from './utils/travelAgents';
import {
  cloneWorkspaceSnapshot,
  pushAiHistoryEntry,
  removeAiHistoryEntriesThrough,
  type AiChangeHistoryEntry,
  type TripWorkspaceSnapshot,
} from './utils/aiHistory';
import {computePointsCentroid, type TripChecklistItem} from './utils/tripInsights';
import {
  addDaysToIso,
  formatTripDisplayTitle,
  getSeasonLabelFr,
  getTripDurationDays,
} from './utils/tripPlanner';
import {
  computeTripAnchorPoint,
  getTripPrimaryColor,
  type TripMapPinItem,
} from './utils/tripColors';
import {
  buildCalendarTimedEventPayload,
  computeBookingTripDay,
  mapBookingCategoryToWaypoint,
  normalizeTimeHHMM,
  sortWaypointsChronologically,
} from './utils/tripSchedule';
import {buildWeatherSummaryForAi, type TripWeatherPayload} from './utils/weather';
import {buildOutboundAndReturnLegs} from './utils/routeSolver';
import {
  loadTripDocuments,
  saveTripDocuments,
  type TripDocumentItem,
} from './utils/tripDocuments';
import type {
  ChatMessage,
  ComputedRouteSummary,
  Expense,
  ExpenseCategory,
  LatLngPoint,
  NoteCategory,
  RecordedTrack,
  RouteEndpoint,
  TravelMode,
  Trip,
  TripNote,
  TripStatus,
  Waypoint,
  WaypointCategory,
} from './types/travel';

// Dedicated Studio IA (includes Vue complète with full Voyage experience) + Trajets (Workspace runs full-auto)
type SpaceId = 'ai_studio' | 'explore';

interface LocalWorkspaceData {
  trips: Trip[];
  waypoints: Record<string, Waypoint[]>;
  notes: Record<string, TripNote[]>;
  tracks: Record<string, RecordedTrack[]>;
  expenses: Record<string, Expense[]>;
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';
const MAPS_LIBRARIES: Array<'maps3d' | 'marker' | 'places' | 'routes'> = [
  'maps3d',
  'marker',
  'places',
  'routes',
];
const DEFAULT_CENTER: LatLngPoint = {lat: 45.9237, lng: 6.8694}; // Chamonix-Mont-Blanc
const DEPARTURE_STORAGE_KEY = 'viamap_departure_origin_v1';
const STUDIO_PROJECTS_STORAGE_KEY = 'viamap_studio_projects_v1';

function loadSavedStudioProjects(): Record<string, Record<string, ChatMessage[]>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STUDIO_PROJECTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const cleaned: Record<string, Record<string, ChatMessage[]>> = {};
      for (const [projKey, agents] of Object.entries(parsed as Record<string, unknown>)) {
        if (!agents || typeof agents !== 'object' || Array.isArray(agents)) continue;
        const cleanAgents: Record<string, ChatMessage[]> = {};
        for (const [agentKey, msgs] of Object.entries(agents as Record<string, unknown>)) {
          if (Array.isArray(msgs)) {
            cleanAgents[agentKey] = msgs as ChatMessage[];
          }
        }
        cleaned[projKey] = cleanAgents;
      }
      return cleaned;
    }
  } catch {
    // Ignore corrupted or restricted storage
  }
  return {};
}

function loadSavedDepartureOrigin(): DepartureOrigin | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEPARTURE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DepartureOrigin>;
    if (typeof parsed?.label === 'string' && parsed.label.trim()) {
      return {
        label: parsed.label.trim(),
        ...(typeof parsed.lat === 'number' ? {lat: parsed.lat} : {}),
        ...(typeof parsed.lng === 'number' ? {lng: parsed.lng} : {}),
        source:
          parsed.source === 'gps' || parsed.source === 'map' || parsed.source === 'custom'
            ? parsed.source
            : 'custom',
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function createDefaultLocalData(): LocalWorkspaceData {
  // Zero premade trips or drafts — user creates real trips via Studio IA or Draft button
  return {
    trips: [],
    waypoints: {},
    notes: {},
    tracks: {},
    expenses: {},
  };
}

function mapAgentRoleToSpecialist(agent: AgentRoleId): SpecialistAgentId {
  switch (agent) {
    case 'planner':
    case 'lodging':
    case 'flights':
    case 'transit':
    case 'sights':
    case 'avoid':
    case 'food':
    case 'budget':
    case 'practical':
      return agent;
    case 'transport':
      return 'transit';
    case 'scout':
      return 'sights';
    case 'team':
    default:
      return 'planner';
  }
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export default function App() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [isCheckingAuth, setIsCheckingAuth] = useState(!autostart);
  const [user, setUser] = useState<User | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(null);
  const [localMode, setLocalMode] = useState(autostart);
  const [signingIn, setSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // @google (2026) Dark default + Light theme toggle
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    try {
      return window.localStorage.getItem('viamap_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('viamap_theme', theme);
    } catch {
      // Ignore restricted iframe storage
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#0F1012' : '#F6F8FC');
    }
  }, [theme]);

  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  );
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 760 : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setViewportWidth(window.innerWidth);
      setIsDesktopViewport(window.innerWidth >= 760);
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Dedicated Studio IA Split-Screen Navigation State (Earth 3D stays visible on the right)
  const [activeSpace, setActiveSpace] = useState<SpaceId>('ai_studio');
  const [studioView, setStudioView] = useState<StudioViewId>('planner');
  const [tripSectionTab, setTripSectionTab] = useState<TripSectionTab>('plan');
  const [exploreView, setExploreView] = useState<'directions' | 'tracks'>('directions');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [flightFinderContext, setFlightFinderContext] = useState<FlightFinderContext | null>(null);
  const [budgetRailBadge, setBudgetRailBadge] = useState('7 $ CAD');
  const [aiBusy, setAiBusy] = useState(false);
  const [omniboxText, setOmniboxText] = useState('');
  const [externalAiReq, setExternalAiReq] = useState<ExternalAssistantRequest | null>(null);
  const [aiMessages, setAiMessages] = useState<ChatMessage[]>([DEFAULT_WELCOME_CHAT_MESSAGE]);
  const [aiAgentRole, setAiAgentRole] = useState<AgentRoleId>('team');
  const [studioDestination, setStudioDestination] = useState<RouteEndpoint | null>(null);
  const [studioDraftStartDate, setStudioDraftStartDate] = useState<string>('');
  const [studioDraftEndDate, setStudioDraftEndDate] = useState<string>('');
  const [studioSpecialist, setStudioSpecialist] = useState<SpecialistAgentId>('planner');
  const [activeStudioProjectId, setActiveStudioProjectId] = useState<string | null>(null);
  const [studioMessagesByProject, setStudioMessagesByProject] = useState<
    Record<string, Record<string, ChatMessage[]>>
  >(loadSavedStudioProjects);
  const [studioCompactSplit, setStudioCompactSplit] = useState(false);
  const [animateRouteRequest, setAnimateRouteRequest] = useState<{
    id: number;
    dayNumber?: number;
    scope?: 'full' | 'outbound' | 'return' | 'day';
  } | null>(null);
  const [autoDetectedBookings, setAutoDetectedBookings] = useState<ExtractedBooking[]>([]);
  const pendingFlyToTripIdRef = useRef<string | null>(null);

  const currentStudioProjectKey = activeStudioProjectId ?? '__new__';
  const studioMessagesByAgent = studioMessagesByProject[currentStudioProjectKey] ?? {};

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STUDIO_PROJECTS_STORAGE_KEY,
        JSON.stringify(studioMessagesByProject),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [studioMessagesByProject]);

  // Escape key closes right drawer / mobile bottom sheet / offline & budget drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (budgetModalOpen) setBudgetModalOpen(false);
      else if (offlineModalOpen) setOfflineModalOpen(false);
      else if (assistantOpen) setAssistantOpen(false);
      else if (mobileSheetOpen) setMobileSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [budgetModalOpen, offlineModalOpen, assistantOpen, mobileSheetOpen]);

  // Fetch initial monthly API budget badge once (lightweight local JSON read, $0 external cost)
  useEffect(() => {
    fetch('/api/budget')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: {summary?: {estimatedUsd?: number; capUsd?: number}} | null) => {
        if (d?.summary && typeof d.summary.capUsd === 'number') {
          const spentCad = Number(d.summary.estimatedUsd ?? 0) * 1.37;
          const capCad = Math.round(Number(d.summary.capUsd) * 1.37);
          setBudgetRailBadge(
            spentCad >= 0.05 ? `${spentCad.toFixed(2).replace('.', ',')} $` : `${capCad} $ CAD`,
          );
        }
      })
      .catch(() => {});
  }, [budgetModalOpen]);

  // Live Multi-Currency FX, Local Weather & Editable Departure Origin (GPS + custom)
  const [fxRates, setFxRates] = useState<Record<string, number>>(FALLBACK_RATES_EUR);
  const [fxLive, setFxLive] = useState(false);
  const [tripWeather, setTripWeather] = useState<TripWeatherPayload | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [departureOrigin, setDepartureOrigin] = useState<DepartureOrigin | null>(
    loadSavedDepartureOrigin,
  );
  const [gpsLoading, setGpsLoading] = useState(false);
  const [userGpsPos, setUserGpsPos] = useState<LatLngPoint | null>(() => {
    const saved = loadSavedDepartureOrigin();
    if (
      saved?.source === 'gps' &&
      typeof saved.lat === 'number' &&
      typeof saved.lng === 'number' &&
      Number.isFinite(saved.lat) &&
      Number.isFinite(saved.lng)
    ) {
      return {lat: saved.lat, lng: saved.lng};
    }
    return null;
  });
  const userHasFocusedMapRef = useRef(false);

  // Map & Routing state — initialize on user's saved position if available, then auto-center on live GPS on boot
  const [mapCenter, setMapCenter] = useState<LatLngPoint>(() => {
    const saved = loadSavedDepartureOrigin();
    if (
      saved &&
      typeof saved.lat === 'number' &&
      typeof saved.lng === 'number' &&
      Number.isFinite(saved.lat) &&
      Number.isFinite(saved.lng)
    ) {
      return {lat: saved.lat, lng: saved.lng};
    }
    return DEFAULT_CENTER;
  });
  const [mapZoom, setMapZoom] = useState(11);
  const [highlightedWaypointId, setHighlightedWaypointId] = useState<string | null>(null);
  const [activeDayFilter, setActiveDayFilter] = useState<number | 'all'>('all');
  const [travelMode, setTravelMode] = useState<TravelMode>('DRIVING');
  const [originText, setOriginText] = useState('');
  const [destinationText, setDestinationText] = useState('');
  const [routeOrigin, setRouteOrigin] = useState<RouteEndpoint | null>(null);
  const [routeDestination, setRouteDestination] = useState<RouteEndpoint | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<RouteEndpoint | null>(null);
  const [routeTriggerId, setRouteTriggerId] = useState(0);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeSummary, setRouteSummary] = useState<ComputedRouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Data state (Firestore when signed in, IndexedDB when localMode)
  const [localData, setLocalData] = useState<LocalWorkspaceData>(createDefaultLocalData);
  const [aiHistory, setAiHistory] = useState<AiChangeHistoryEntry[]>([]);
  const [fsTrips, setFsTrips] = useState<Trip[]>([]);
  const [fsWaypoints, setFsWaypoints] = useState<Waypoint[]>([]);
  const [fsNotes, setFsNotes] = useState<TripNote[]>([]);
  const [fsTracks, setFsTracks] = useState<RecordedTrack[]>([]);
  const [fsExpenses, setFsExpenses] = useState<Expense[]>([]);
  const [activeTripId, setActiveTripId] = useState<string | null>(null);

  // Takeout / GPX track playback state
  const [activeTrack, setActiveTrack] = useState<RecordedTrack | null>(null);
  const [playbackIndex, setPlaybackIndex] = useState<number | null>(null);

  // Offline packs state
  const [offlinePacks, setOfflinePacks] = useState<OfflineTripPack[]>([]);

  // Confirmation modal & toast
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const persistDepartureOrigin = useCallback((next: DepartureOrigin) => {
    setDepartureOrigin(next);
    try {
      window.localStorage.setItem(DEPARTURE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const reverseGeocodeCoords = useCallback(async (lat: number, lng: number): Promise<string> => {
    try {
      const res = await fetch('/api/maps/reverse-geocode', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({lat, lng}),
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.label === 'string' && data.label.trim()) {
          return data.label.trim();
        }
      }
    } catch {
      // Fallback to coordinates below
    }
    return `Position (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  }, []);

  const handleChangeDepartureOrigin = useCallback(
    (origin: DepartureOrigin) => {
      persistDepartureOrigin(origin);
      showToast(`Point de départ : ${origin.label}`);
      if (
        (typeof origin.lat !== 'number' || typeof origin.lng !== 'number') &&
        origin.label.trim().length >= 2
      ) {
        const targetLabel = origin.label.trim();
        void (async () => {
          try {
            const res = await fetch('/api/maps/geocode', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({query: targetLabel}),
            });
            if (!res.ok) return;
            const geo = (await res.json()) as {
              found?: boolean;
              lat?: number;
              lng?: number;
            };
            if (
              geo?.found &&
              typeof geo.lat === 'number' &&
              typeof geo.lng === 'number' &&
              Number.isFinite(geo.lat) &&
              Number.isFinite(geo.lng)
            ) {
              setDepartureOrigin((curr) => {
                if (!curr || curr.label.trim() !== targetLabel) return curr;
                const enriched: DepartureOrigin = {...curr, lat: geo.lat, lng: geo.lng};
                try {
                  window.localStorage.setItem(DEPARTURE_STORAGE_KEY, JSON.stringify(enriched));
                } catch {
                  // Ignore storage quota errors
                }
                return enriched;
              });
            }
          } catch {
            // Keep label-only departure origin gracefully
          }
        })();
      }
    },
    [persistDepartureOrigin, showToast],
  );

  const handleLocateDepartureGps = useCallback(
    (silent = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        if (!silent) showToast('Géolocalisation indisponible sur ce navigateur.');
        return;
      }
      setGpsLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setUserGpsPos({lat, lng});
          // Center map on user's current position immediately on boot (unless user already focused a trip/place) or when explicitly clicked
          if (!silent || !userHasFocusedMapRef.current) {
            setMapCenter({lat, lng});
            setMapZoom(12);
          }
          void reverseGeocodeCoords(lat, lng).then((label) => {
            const next: DepartureOrigin = {label, lat, lng, source: 'gps'};
            if (!silent || !departureOrigin) {
              persistDepartureOrigin(next);
            }
            setGpsLoading(false);
            if (!silent) {
              showToast(`Position actuelle détectée : ${label}`);
            }
          });
        },
        () => {
          setGpsLoading(false);
          if (!silent) {
            showToast('Autorisez la géolocalisation ou saisissez votre ville de départ.');
          }
        },
        {enableHighAccuracy: false, timeout: 7000, maximumAge: 300_000},
      );
    },
    [departureOrigin, persistDepartureOrigin, reverseGeocodeCoords, showToast],
  );

  // Automatically center map on the user's current GPS position on initial app boot
  const gpsBootAttemptedRef = useRef(false);
  useEffect(() => {
    if (gpsBootAttemptedRef.current) return;
    gpsBootAttemptedRef.current = true;
    handleLocateDepartureGps(true);
  }, [handleLocateDepartureGps]);

  // Load IndexedDB local state & offline packs on mount
  useEffect(() => {
    void (async () => {
      const saved = await loadLocalStateSnapshot<LocalWorkspaceData>('viamap_local_v1');
      if (saved && Array.isArray(saved.trips)) {
        setLocalData(saved);
      }
      const packs = await getAllOfflinePacks();
      setOfflinePacks(packs);
    })();
  }, []);

  const updateLocalData = useCallback(
    (updater: (prev: LocalWorkspaceData) => LocalWorkspaceData) => {
      setLocalData((prev) => {
        const next = updater(prev);
        void saveLocalStateSnapshot('viamap_local_v1', next);
        return next;
      });
    },
    [],
  );

  // Firebase Auth listener with 3.5s fail-safe so slow networks never trap the loading screen
  useEffect(() => {
    const authTimeout = window.setTimeout(() => {
      setIsCheckingAuth(false);
    }, 3500);
    const unsubscribe = initAuth(
      (signedUser, token) => {
        window.clearTimeout(authTimeout);
        setUser(signedUser);
        setWorkspaceToken(token);
        setLocalMode(false);
        setIsCheckingAuth(false);
        void upsertUserProfile({
          uid: signedUser.uid,
          displayName: signedUser.displayName,
          email: signedUser.email,
          photoURL: signedUser.photoURL,
        });
      },
      () => {
        window.clearTimeout(authTimeout);
        setUser(null);
        setWorkspaceToken(null);
        setIsCheckingAuth(false);
      },
    );
    return () => {
      window.clearTimeout(authTimeout);
      unsubscribe();
    };
  }, []);

  const trips = user ? fsTrips : localData.trips;
  const resolvedTripId = useMemo(() => {
    if (activeTripId && trips.some((t) => t.id === activeTripId)) return activeTripId;
    return trips[0]?.id ?? null;
  }, [activeTripId, trips]);

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === resolvedTripId) ?? null,
    [trips, resolvedTripId],
  );

  // Reactive per-trip Prépa checklist shared between Studio Voyage & AI Agents
  const [checklist, setChecklist] = useState<TripChecklistItem[]>([]);

  useEffect(() => {
    if (activeTrip) {
      setChecklist(loadTripChecklist(activeTrip.id, activeTrip.destination));
    } else {
      setChecklist([]);
    }
  }, [activeTrip?.id, activeTrip?.destination]);

  // Persist AI conversation per trip in localStorage (up to 30 most recent messages)
  useEffect(() => {
    if (!activeTrip?.id || aiMessages.length <= 1) return;
    try {
      window.localStorage.setItem(
        `viamap_chat_v1_${activeTrip.id}`,
        JSON.stringify(aiMessages.slice(-30)),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [activeTrip?.id, aiMessages]);

  const handleUpdateChecklist = useCallback(
    (updater: (prev: TripChecklistItem[]) => TripChecklistItem[]) => {
      if (!activeTrip) return;
      setChecklist((prev) => {
        const next = updater(prev);
        saveTripChecklist(activeTrip.id, next);
        return next;
      });
    },
    [activeTrip],
  );

  // Per-project Travel Documents Vault (passeport, billets, réservations, assurances · futur DriveAI)
  const activeDocsKey = activeTrip?.id ?? '__new__';
  const activeDocsDest = activeTrip?.destination || studioDestination?.label || '';
  const [tripDocuments, setTripDocuments] = useState<TripDocumentItem[]>([]);
  const [newProjectDocuments, setNewProjectDocuments] = useState<TripDocumentItem[]>([]);

  useEffect(() => {
    setTripDocuments(loadTripDocuments(activeDocsKey, activeDocsDest));
  }, [activeDocsKey, activeDocsDest]);

  useEffect(() => {
    setNewProjectDocuments(loadTripDocuments('__new__', studioDestination?.label || ''));
  }, [studioDestination?.label]);

  const handleUpdateTripDocuments = useCallback(
    (updater: (prev: TripDocumentItem[]) => TripDocumentItem[]) => {
      setTripDocuments((prev) => {
        const next = updater(prev);
        saveTripDocuments(activeDocsKey, next);
        return next;
      });
    },
    [activeDocsKey],
  );

  const handleUpdateNewProjectDocuments = useCallback(
    (updater: (prev: TripDocumentItem[]) => TripDocumentItem[]) => {
      setNewProjectDocuments((prev) => {
        const next = updater(prev);
        saveTripDocuments('__new__', next);
        return next;
      });
    },
    [],
  );

  const waypoints = user
    ? fsWaypoints
    : resolvedTripId
      ? localData.waypoints[resolvedTripId] ?? []
      : [];
  const notes = user
    ? fsNotes
    : resolvedTripId
      ? localData.notes[resolvedTripId] ?? []
      : [];
  const tracks = user
    ? fsTracks
    : resolvedTripId
      ? localData.tracks[resolvedTripId] ?? []
      : [];
  const expenses = user
    ? fsExpenses
    : resolvedTripId
      ? localData.expenses[resolvedTripId] ?? []
      : [];

  // Synchronous refs so sequential autonomous AI actions & Undo snapshots always reflect latest state
  const resolvedTripIdRef = useRef<string | null>(resolvedTripId);
  const activeTripRef = useRef<Trip | null>(activeTrip);
  const waypointsRef = useRef<Waypoint[]>(waypoints);
  const expensesRef = useRef<Expense[]>(expenses);
  const localDataRef = useRef<LocalWorkspaceData>(localData);
  const checklistRef = useRef<TripChecklistItem[]>(checklist);
  resolvedTripIdRef.current = resolvedTripId;
  activeTripRef.current = activeTrip;
  waypointsRef.current = waypoints;
  expensesRef.current = expenses;
  localDataRef.current = localData;
  checklistRef.current = checklist;

  const captureWorkspaceSnapshot = useCallback((): TripWorkspaceSnapshot => {
    const ld = localDataRef.current;
    const checklistByTrip: Record<string, TripChecklistItem[]> = {};
    for (const t of ld.trips) {
      checklistByTrip[t.id] =
        t.id === resolvedTripIdRef.current
          ? checklistRef.current
          : loadTripChecklist(t.id, t.destination);
    }
    return cloneWorkspaceSnapshot({
      trips: ld.trips,
      waypoints: ld.waypoints,
      notes: ld.notes,
      tracks: ld.tracks,
      expenses: ld.expenses,
      activeTripId: resolvedTripIdRef.current,
      checklistByTrip,
    });
  }, []);

  const handleBeforeAiAutoApply = useCallback(
    (meta: {messageId: string; summary: string}) => {
      const snapshot = captureWorkspaceSnapshot();
      setAiHistory((prev) =>
        pushAiHistoryEntry(
          prev,
          {
            id: `hist_${meta.messageId}`,
            createdAt: new Date().toISOString(),
            summary: meta.summary,
            tripTitle: activeTripRef.current?.title || 'Voyage',
            messageId: meta.messageId,
            before: snapshot,
          },
          10,
        ),
      );
    },
    [captureWorkspaceSnapshot],
  );

  const handleRestoreAiHistoryEntry = useCallback(
    (entryId: string) => {
      const target = aiHistory.find((e) => e.id === entryId);
      if (!target) return;
      const snap = cloneWorkspaceSnapshot(target.before);
      const nextLocal: LocalWorkspaceData = {
        trips: snap.trips,
        waypoints: snap.waypoints,
        notes: snap.notes,
        tracks: snap.tracks,
        expenses: snap.expenses,
      };
      localDataRef.current = nextLocal;
      setLocalData(nextLocal);
      void saveLocalStateSnapshot('viamap_local_v1', nextLocal);

      Object.entries(snap.checklistByTrip).forEach(([tId, items]) => {
        saveTripChecklist(tId, items);
      });

      const restoredTripId = snap.activeTripId ?? snap.trips[0]?.id ?? null;
      resolvedTripIdRef.current = restoredTripId;
      setActiveTripId(restoredTripId);

      const restoredTrip = snap.trips.find((t) => t.id === restoredTripId) ?? null;
      activeTripRef.current = restoredTrip;
      waypointsRef.current = restoredTripId ? snap.waypoints[restoredTripId] ?? [] : [];
      expensesRef.current = restoredTripId ? snap.expenses[restoredTripId] ?? [] : [];
      const restoredChecklist =
        restoredTripId && snap.checklistByTrip[restoredTripId]
          ? snap.checklistByTrip[restoredTripId]
          : restoredTrip
            ? loadTripChecklist(restoredTrip.id, restoredTrip.destination)
            : [];
      checklistRef.current = restoredChecklist;
      setChecklist(restoredChecklist);

      setAiHistory((prev) => removeAiHistoryEntriesThrough(prev, entryId).remaining);
      showToast('Modification IA annulée — état précédent restauré.');
    },
    [aiHistory, showToast],
  );

  const handleUndoLastAiChange = useCallback(() => {
    if (aiHistory.length === 0) return;
    handleRestoreAiHistoryEntry(aiHistory[0].id);
  }, [aiHistory, handleRestoreAiHistoryEntry]);

  // Reset day filter & highlight on trip change
  useEffect(() => {
    setActiveDayFilter('all');
    setHighlightedWaypointId(null);
  }, [resolvedTripId]);

  // Fetch live multi-currency exchange rates once on mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/fx/rates');
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.rates && typeof data.rates === 'object') {
          setFxRates(data.rates);
          setFxLive(Boolean(data.live));
        }
      } catch {
        // Keep deterministic fallback rates
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-frame map whenever user clicks a trip and its Firestore/local waypoints finish loading
  useEffect(() => {
    if (!pendingFlyToTripIdRef.current || pendingFlyToTripIdRef.current !== resolvedTripId) return;
    const valid = waypoints.filter(
      (w) =>
        w.tripId === resolvedTripId &&
        typeof w.lat === 'number' &&
        typeof w.lng === 'number' &&
        Number.isFinite(w.lat) &&
        Number.isFinite(w.lng),
    );
    if (valid.length === 0) return;
    pendingFlyToTripIdRef.current = null;
    const centroid = computePointsCentroid(valid);
    if (centroid) {
      setMapCenter(centroid.center);
      setMapZoom(Math.min(13, Math.max(9, centroid.zoom)));
    }
  }, [resolvedTripId, waypoints]);

  // Fetch real local 5-day weather forecast for active trip OR Studio IA selected destination (future: Meteoscope)
  const isStudioNewDraftMode = activeSpace === 'ai_studio' && activeStudioProjectId === null;
  const hasWeatherTarget = Boolean(
    (!isStudioNewDraftMode && activeTrip) ||
      (studioDestination &&
        typeof studioDestination.lat === 'number' &&
        typeof studioDestination.lng === 'number'),
  );
  const weatherAnchorLat = useMemo(() => {
    const lat =
      isStudioNewDraftMode && typeof studioDestination?.lat === 'number'
        ? studioDestination.lat
        : typeof studioDestination?.lat === 'number' && !activeTrip
          ? studioDestination.lat
          : waypoints[0]?.lat ?? studioDestination?.lat ?? mapCenter.lat;
    return Math.round(lat * 50) / 50;
  }, [isStudioNewDraftMode, activeTrip, studioDestination?.lat, waypoints, mapCenter.lat]);

  const weatherAnchorLng = useMemo(() => {
    const lng =
      isStudioNewDraftMode && typeof studioDestination?.lng === 'number'
        ? studioDestination.lng
        : typeof studioDestination?.lng === 'number' && !activeTrip
          ? studioDestination.lng
          : waypoints[0]?.lng ?? studioDestination?.lng ?? mapCenter.lng;
    return Math.round(lng * 50) / 50;
  }, [isStudioNewDraftMode, activeTrip, studioDestination?.lng, waypoints, mapCenter.lng]);

  useEffect(() => {
    if (!hasWeatherTarget) {
      setTripWeather(null);
      return;
    }
    let cancelled = false;
    setWeatherLoading(true);
    void (async () => {
      try {
        const res = await fetch(
          `/api/weather?lat=${encodeURIComponent(weatherAnchorLat)}&lng=${encodeURIComponent(weatherAnchorLng)}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as TripWeatherPayload;
        if (!cancelled && Array.isArray(data?.days)) {
          setTripWeather(data);
        }
      } catch {
        // Weather strip stays gracefully hidden on network outage
      } finally {
        if (!cancelled) setWeatherLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasWeatherTarget, activeTrip?.id, weatherAnchorLat, weatherAnchorLng]);

  useEffect(() => {
    if (!user) {
      setFsTrips([]);
      return;
    }
    return subscribeUserTrips(user.uid, setFsTrips);
  }, [user]);

  useEffect(() => {
    if (!user || !resolvedTripId) {
      setFsWaypoints([]);
      setFsNotes([]);
      setFsTracks([]);
      setFsExpenses([]);
      return;
    }
    const u1 = subscribeTripSubcollection<Waypoint>(
      user.uid,
      resolvedTripId,
      'waypoints',
      setFsWaypoints,
    );
    const u2 = subscribeTripSubcollection<TripNote>(user.uid, resolvedTripId, 'notes', setFsNotes);
    const u3 = subscribeTripSubcollection<RecordedTrack>(
      user.uid,
      resolvedTripId,
      'tracks',
      setFsTracks,
    );
    const u4 = subscribeTripSubcollection<Expense>(
      user.uid,
      resolvedTripId,
      'expenses',
      setFsExpenses,
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [user, resolvedTripId]);

  // Full-auto read-only Google Workspace Gmail sync (modular for future DriveAI merge)
  const workspaceAutoScannedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || !workspaceToken) {
      setAutoDetectedBookings([]);
      return;
    }
    const scanKey = `${user.uid}::${workspaceToken.slice(0, 12)}`;
    if (workspaceAutoScannedRef.current === scanKey) return;
    workspaceAutoScannedRef.current = scanKey;

    let cancelled = false;
    void (async () => {
      try {
        const emails = await searchTravelEmails(
          workspaceToken,
          '(vol OR flight OR billet OR hotel OR airbnb OR reservation OR train OR SNCF OR booking) newer_than:180d',
        );
        if (cancelled || emails.length === 0) return;
        const res = await fetch('/api/ai/extract-confirmations', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            snippets: emails.map((e) => ({
              id: e.id,
              subject: e.subject,
              from: e.from,
              date: e.date,
              snippet: e.snippet,
            })),
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {bookings?: ExtractedBooking[]};
        if (!cancelled && Array.isArray(data?.bookings) && data.bookings.length > 0) {
          setAutoDetectedBookings(data.bookings.slice(0, 6));
        }
      } catch (err) {
        if (err instanceof WorkspaceAuthError && err.status === 401) {
          clearAccessToken();
          setWorkspaceToken(null);
        }
        // Fail silently in background auto-sync
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, workspaceToken]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthNotice(null);
    try {
      const {user: signedUser, accessToken} = await googleSignIn();
      setUser(signedUser);
      setWorkspaceToken(accessToken);
      setLocalMode(false);
      showToast('Connecté à Google & Google Workspace.');
    } catch (err) {
      setAuthNotice(
        err instanceof Error ? err.message : 'La connexion Google a été annulée ou bloquée.',
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setWorkspaceToken(null);
    setLocalMode(false);
    setActiveTrack(null);
  };

  // Route & Map interactions
  const handleCalculateRoute = async () => {
    let orig: RouteEndpoint =
      routeOrigin && routeOrigin.label === originText
        ? routeOrigin
        : {label: originText.trim()};
    let dest: RouteEndpoint =
      routeDestination && routeDestination.label === destinationText
        ? routeDestination
        : {label: destinationText.trim()};
    if (!orig.label || !dest.label) return;

    setRouteError(null);
    if (typeof orig.lat !== 'number' || typeof orig.lng !== 'number') {
      const pt = await geocodePlaceLabel(orig.label);
      if (pt) orig = {...orig, lat: pt.lat, lng: pt.lng};
    }
    if (typeof dest.lat !== 'number' || typeof dest.lng !== 'number') {
      const pt = await geocodePlaceLabel(dest.label);
      if (pt) dest = {...dest, lat: pt.lat, lng: pt.lng};
    }

    setRouteOrigin(orig);
    setRouteDestination(dest);
    setRouteTriggerId((id) => id + 1);
  };

  const handleSelectRouteOption = useCallback((optionId: string) => {
    setRouteSummary((prev) => {
      if (!prev?.options?.length) return prev;
      const chosen = prev.options.find((o) => o.id === optionId);
      if (!chosen) return prev;
      return {
        ...prev,
        selectedOptionId: chosen.id,
        durationMillis: chosen.durationMillis,
        distanceMeters: chosen.distanceMeters,
        co2Kg: chosen.co2Kg ?? prev.co2Kg,
        stepsSummary: chosen.stepsSummary ?? prev.stepsSummary,
      };
    });
  }, []);

  const handleLoadQuickRoute = (
    origin: RouteEndpoint,
    dest: RouteEndpoint,
    mode: TravelMode,
  ) => {
    setTravelMode(mode);
    setOriginText(origin.label);
    setDestinationText(dest.label);
    setRouteOrigin(origin);
    setRouteDestination(dest);
    setRouteError(null);
    setRouteTriggerId((id) => id + 1);
    setMobileSheetOpen(false);
  };

  const handleRouteToPlace = (place: RouteEndpoint) => {
    setDestinationText(place.label);
    setRouteDestination(place);
    if (!originText.trim()) {
      setOriginText('Chamonix-Mont-Blanc, France');
      setRouteOrigin({label: 'Chamonix-Mont-Blanc, France', lat: 45.9237, lng: 6.8694});
    }
    setActiveSpace('explore');
    setExploreView('directions');
    setDrawerOpen(true);
    setMobileSheetOpen(true);
  };

  const handleSelectStudioDestination = useCallback(
    (dest: RouteEndpoint | null) => {
      setStudioDestination((prev) => {
        if (
          dest &&
          prev &&
          prev.label.trim().toLowerCase() !== dest.label.trim().toLowerCase() &&
          !activeStudioProjectId
        ) {
          setStudioMessagesByProject((map) => ({...map, __new__: {}}));
        }
        return dest;
      });
      if (dest) {
        setSelectedPlace(null);
        if (typeof dest.lat === 'number' && typeof dest.lng === 'number') {
          setMapCenter({lat: dest.lat, lng: dest.lng});
          setMapZoom(11);
        }
      }
    },
    [activeStudioProjectId],
  );

  const handleStudioMessagesChange = useCallback(
    (agent: SpecialistAgentId, updater: React.SetStateAction<ChatMessage[]>) => {
      const projKey = activeStudioProjectId ?? '__new__';
      setStudioMessagesByProject((prev) => {
        const projectAgents = prev[projKey] ?? {};
        const current = projectAgents[agent] ?? [];
        const next = typeof updater === 'function' ? updater(current) : updater;
        return {
          ...prev,
          [projKey]: {...projectAgents, [agent]: next},
        };
      });
    },
    [activeStudioProjectId],
  );

  // Cached anchor coordinates for every trip so ALL user trips can be clicked directly on the map
  const [tripCoordsCache, setTripCoordsCache] = useState<Record<string, LatLngPoint>>(() => {
    try {
      const raw = window.localStorage.getItem('viamap_trip_coords_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed as Record<string, LatLngPoint>;
      }
    } catch {
      // ignore
    }
    return {};
  });

  const focusTripOnMap = useCallback(
    (tripId: string, options?: {openTripPanel?: boolean; syncStudio?: boolean}) => {
      const target = trips.find((t) => t.id === tripId);
      userHasFocusedMapRef.current = true;
      pendingFlyToTripIdRef.current = tripId;
      setActiveTripId(tripId);
      setActiveDayFilter('all');
      setHighlightedWaypointId(null);
      setRouteTriggerId(0);
      setRouteOrigin(null);
      setRouteDestination(null);
      setRouteSummary(null);

      if (options?.openTripPanel) {
        setActiveStudioProjectId(tripId);
        setActiveSpace('ai_studio');
        setStudioView('overview');
        setTripSectionTab('plan');
        setDrawerOpen(true);
        setMobileSheetOpen(true);
      }

      const candidateWps =
        tripId === resolvedTripId && waypoints.length > 0
          ? waypoints
          : localData.waypoints[tripId] ?? [];
      const cachedPt = tripCoordsCache[tripId] ?? null;
      const anchor = computeTripAnchorPoint(candidateWps, cachedPt);

      if ((options?.syncStudio || options?.openTripPanel) && target) {
        setStudioDestination({
          label: target.destination,
          ...(anchor ? {lat: anchor.lat, lng: anchor.lng} : {}),
        });
      }

      if (candidateWps.length > 0) {
        const centroid = computePointsCentroid(candidateWps);
        if (centroid) {
          pendingFlyToTripIdRef.current = null;
          setMapCenter(centroid.center);
          setMapZoom(Math.min(13, Math.max(9, centroid.zoom)));
        }
      } else if (anchor) {
        setMapCenter(anchor);
        setMapZoom(11);
      } else if (target?.destination) {
        void geocodePlaceLabel(target.destination).then((pt) => {
          if (!pt) return;
          setTripCoordsCache((prev) => ({...prev, [tripId]: pt}));
          setMapCenter(pt);
          setMapZoom(11);
          if (options?.syncStudio || options?.openTripPanel) {
            setStudioDestination({label: target.destination, lat: pt.lat, lng: pt.lng});
          }
        });
      }
    },
    [trips, resolvedTripId, waypoints, localData.waypoints, tripCoordsCache],
  );

  const handleSelectStudioProject = useCallback(
    (tripId: string | null) => {
      setActiveStudioProjectId(tripId);
      if (!tripId) {
        setStudioDestination(null);
        setStudioDraftStartDate('');
        setStudioDraftEndDate('');
        setStudioSpecialist('planner');
        setStudioView('planner');
        setStudioMessagesByProject((prev) => ({...prev, __new__: {}}));
        return;
      }
      focusTripOnMap(tripId, {syncStudio: true});
    },
    [focusTripOnMap],
  );

  const handleOpenStudioAi = (
    presetDest?: RouteEndpoint | null,
    specialist?: SpecialistAgentId,
  ) => {
    setOfflineModalOpen(false);
    setBudgetModalOpen(false);
    setAssistantOpen(false);
    setActiveSpace('ai_studio');
    setDrawerOpen(true);
    if (!isDesktopViewport) {
      setMobileSheetOpen(true);
    }
    if (specialist) {
      setStudioSpecialist(specialist);
      setStudioView(specialist);
    }
    if (presetDest !== undefined) {
      handleSelectStudioDestination(presetDest);
    }
  };

  const handleAskAi = (prompt: string, mode: 'maps' | 'planner' | 'search' | 'deep_think' = 'maps') => {
    setOfflineModalOpen(false);
    setBudgetModalOpen(false);
    setAssistantOpen(false);
    const resolvedDest =
      studioDestination ??
      selectedPlace ??
      (activeTrip?.destination
        ? {
            label: activeTrip.destination,
            ...(waypoints[0] ? {lat: waypoints[0].lat, lng: waypoints[0].lng} : {lat: mapCenter.lat, lng: mapCenter.lng}),
          }
        : null);
    const targetSpecialist: SpecialistAgentId =
      mode === 'planner' ? 'planner' : mode === 'maps' ? 'sights' : 'practical';
    setStudioSpecialist(targetSpecialist);
    setActiveSpace('ai_studio');
    setDrawerOpen(true);
    if (!isDesktopViewport) {
      setMobileSheetOpen(true);
    }
    if (resolvedDest) {
      handleSelectStudioDestination(resolvedDest);
      setExternalAiReq({id: Date.now(), prompt, mode, agent: targetSpecialist});
    } else {
      showToast('Choisissez d’abord une destination dans le Studio IA.');
    }
  };

  const handleLaunchAgent = (agent: AgentRoleId, prompt: string) => {
    const specialist = mapAgentRoleToSpecialist(agent);
    setOfflineModalOpen(false);
    setBudgetModalOpen(false);
    setAssistantOpen(false);
    setAiAgentRole(agent);
    setStudioSpecialist(specialist);
    const resolvedDest =
      studioDestination ??
      (activeTrip?.destination
        ? {
            label: activeTrip.destination,
            ...(waypoints[0] ? {lat: waypoints[0].lat, lng: waypoints[0].lng} : {lat: mapCenter.lat, lng: mapCenter.lng}),
          }
        : selectedPlace);
    setActiveSpace('ai_studio');
    setDrawerOpen(true);
    if (!isDesktopViewport) {
      setMobileSheetOpen(true);
    }
    if (resolvedDest) {
      handleSelectStudioDestination(resolvedDest);
      setExternalAiReq({id: Date.now(), prompt, agent: specialist});
    } else {
      showToast('Choisissez d’abord une destination dans le Studio IA.');
    }
  };

  const handlePlanTripFromMapPoint = async (dest: RouteEndpoint) => {
    handleSelectStudioDestination(dest);
    setStudioSpecialist('planner');
    setOfflineModalOpen(false);
    setBudgetModalOpen(false);
    setAssistantOpen(false);
    setActiveSpace('ai_studio');
    setDrawerOpen(true);
    if (!isDesktopViewport) {
      setMobileSheetOpen(true);
    }
    const prompt = buildMapPointTripPrompt(dest, departureOrigin);
    setExternalAiReq({id: Date.now(), prompt, agent: 'planner'});
  };

  const handlePlanCircuitFromMapPoints = async (points: CircuitMapPoint[]) => {
    if (points.length === 0) return;
    if (points.length === 1) {
      await handlePlanTripFromMapPoint(points[0]);
      return;
    }

    const shortStops = points.map((p) => p.label.split(',')[0].trim() || 'Étape');
    const circuitDest: RouteEndpoint = {
      label: shortStops.join(' · '),
      lat: points[0].lat,
      lng: points[0].lng,
    };
    handleSelectStudioDestination(circuitDest);
    setStudioSpecialist('planner');
    setOfflineModalOpen(false);
    setBudgetModalOpen(false);
    setAssistantOpen(false);
    setActiveSpace('ai_studio');
    setDrawerOpen(true);
    if (!isDesktopViewport) {
      setMobileSheetOpen(true);
    }
    const prompt = buildMultiPointCircuitPrompt(points, departureOrigin);
    setExternalAiReq({id: Date.now(), prompt, agent: 'planner'});
  };

  const handleTraceDoorToDoor = (mode: TravelMode) => {
    if (
      !departureOrigin ||
      typeof departureOrigin.lat !== 'number' ||
      typeof departureOrigin.lng !== 'number'
    ) {
      showToast('Définissez d’abord votre point de départ.');
      return;
    }
    const targetStop = waypoints[0];
    const destLat = targetStop?.lat ?? mapCenter.lat;
    const destLng = targetStop?.lng ?? mapCenter.lng;
    const destLabel = activeTrip?.destination || targetStop?.name || activeTrip?.title || 'Destination';
    if (typeof destLat !== 'number' || typeof destLng !== 'number') return;

    handleLoadQuickRoute(
      {label: departureOrigin.label, lat: departureOrigin.lat, lng: departureOrigin.lng},
      {label: destLabel, lat: destLat, lng: destLng},
      mode,
    );
    showToast(`Trajet ${departureOrigin.label.split(',')[0]} → ${destLabel.split(',')[0]} tracé.`);
  };

  const handleStartNewTripWithAi = () => {
    setStudioSpecialist('planner');
    handleSelectStudioDestination(null);
    handleOpenStudioAi(null, 'planner');
  };

  const geocodePlaceLabel = async (query: string): Promise<LatLngPoint | null> => {
    try {
      const gm = (window as unknown as {google?: typeof google}).google;
      if (!gm?.maps?.Geocoder) return null;
      const geocoder = new gm.maps.Geocoder();
      return await new Promise<LatLngPoint | null>((resolve) => {
        geocoder.geocode({address: query}, (results, status) => {
          if (status === 'OK' && results && results[0]?.geometry?.location) {
            resolve({
              lat: results[0].geometry.location.lat(),
              lng: results[0].geometry.location.lng(),
            });
          } else {
            resolve(null);
          }
        });
      });
    } catch {
      return null;
    }
  };

  const handleExecuteAgentAction = async (action: AgentAppAction) => {
    if (action.type === 'create_trip') {
      const currentTrip = activeTripRef.current;
      const currentStops = waypointsRef.current;
      const sameDest =
        currentTrip &&
        currentStops.length === 0 &&
        (currentTrip.destination.toLowerCase().includes(action.payload.destination.toLowerCase()) ||
          action.payload.destination.toLowerCase().includes(currentTrip.destination.toLowerCase()));
      if (sameDest && currentTrip) {
        await handleUpdateTripDetails(currentTrip.id, {
          title: action.payload.title || currentTrip.title,
          destination: action.payload.destination || currentTrip.destination,
          startDate: action.payload.startDate || currentTrip.startDate,
          endDate: action.payload.endDate || currentTrip.endDate,
          budgetTarget:
            typeof action.payload.budgetTarget === 'number' && action.payload.budgetTarget > 0
              ? action.payload.budgetTarget
              : currentTrip.budgetTarget,
          budgetCurrency: action.payload.budgetCurrency || currentTrip.budgetCurrency,
        });
      } else {
        await handleCreateTrip(action.payload);
      }
      setActiveSpace('ai_studio');
      setStudioView('overview');
      setDrawerOpen(true);
      return;
    }

    if (action.type === 'update_trip') {
      const currentTrip = activeTripRef.current;
      if (!currentTrip) {
        showToast('Créez ou sélectionnez d’abord un voyage.');
        return;
      }
      await handleUpdateTripDetails(currentTrip.id, {
        title: action.payload.title || currentTrip.title,
        destination: action.payload.destination || currentTrip.destination,
        startDate: action.payload.startDate || currentTrip.startDate,
        endDate: action.payload.endDate || currentTrip.endDate,
        budgetTarget:
          typeof action.payload.budgetTarget === 'number'
            ? action.payload.budgetTarget
            : currentTrip.budgetTarget,
        budgetCurrency: action.payload.budgetCurrency || currentTrip.budgetCurrency,
      });
      return;
    }

    if (action.type === 'replace_day_stops') {
      const tripId = await ensureActiveTripId();
      const targetDay = Math.max(1, Math.min(365, Math.round(action.payload.dayNumber || 1)));
      const existingOnDay = waypointsRef.current.filter(
        (w) => w.tripId === tripId && w.dayNumber === targetDay,
      );
      for (const wp of existingOnDay) {
        if (user) {
          await deleteWaypointInFirestore(tripId, wp.id);
        }
      }
      const addedPoints: LatLngPoint[] = [];
      const newLocalStops: Waypoint[] = [];
      let baseLat = mapCenter.lat;
      let baseLng = mapCenter.lng;

      for (let i = 0; i < action.payload.stops.length; i++) {
        const stop = action.payload.stops[i];
        let lat = stop.lat;
        let lng = stop.lng;
        if (typeof lat !== 'number' || typeof lng !== 'number') {
          const query = activeTrip?.destination
            ? `${stop.name}, ${activeTrip.destination}`
            : stop.name;
          const geo = await geocodePlaceLabel(query);
          if (geo) {
            lat = geo.lat;
            lng = geo.lng;
          } else {
            lat = baseLat + (i + 1) * 0.005;
            lng = baseLng + (i + 1) * 0.005;
          }
        }
        addedPoints.push({lat, lng});
        const normTime = normalizeTimeHHMM(stop.startTime);
        const payload = {
          name: stop.name,
          category: stop.category,
          lat,
          lng,
          dayNumber: targetDay,
          travelMode: stop.travelMode,
          ...(stop.notes ? {notes: stop.notes} : {}),
          ...(normTime ? {startTime: normTime} : {}),
          ...(typeof stop.durationMin === 'number' && stop.durationMin >= 15
            ? {durationMin: Math.min(720, Math.round(stop.durationMin))}
            : {}),
        };
        if (user) {
          await createWaypointInFirestore(user.uid, tripId, payload);
        } else {
          newLocalStops.push({
            id: makeLocalId('wp'),
            ownerId: 'local',
            tripId,
            ...payload,
          });
        }
      }
      if (!user) {
        updateLocalData((prev) => ({
          ...prev,
          waypoints: {
            ...prev.waypoints,
            [tripId]: [
              ...(prev.waypoints[tripId] ?? []).filter((w) => w.dayNumber !== targetDay),
              ...newLocalStops,
            ],
          },
        }));
      }
      if (addedPoints[0]) {
        setMapCenter(addedPoints[0]);
        setMapZoom(12);
      }
      setActiveSpace('ai_studio');
      setStudioView('overview');
      setDrawerOpen(true);
      showToast(`Jour ${targetDay} remplacé (${action.payload.stops.length} étapes).`);
      return;
    }

    if (action.type === 'remove_stop') {
      const needle = action.payload.stopName.trim().toLowerCase();
      const match = waypoints.find(
        (w) =>
          w.name.toLowerCase() === needle ||
          w.name.toLowerCase().includes(needle) ||
          needle.includes(w.name.toLowerCase()),
      );
      if (!match) {
        showToast(`Étape « ${action.payload.stopName} » introuvable dans ce voyage.`);
        return;
      }
      await handleDeleteWaypoint(match.id);
      showToast(`Étape « ${match.name} » retirée du programme.`);
      return;
    }

    if (action.type === 'optimize_itinerary') {
      if (!resolvedTripId || waypoints.length < 3) {
        showToast('Ajoutez au moins 3 étapes dans une journée pour optimiser l’ordre.');
        return;
      }
      const targetDay = action.payload.dayNumber;
      const dayBuckets = new Map<number, Waypoint[]>();
      for (const wp of waypoints) {
        const list = dayBuckets.get(wp.dayNumber) ?? [];
        list.push(wp);
        dayBuckets.set(wp.dayNumber, list);
      }

      let totalSavedKm = 0;
      const reorderedAll: Waypoint[] = [];
      let bestDayToRoute: Waypoint[] | null = null;
      const sortedDays = Array.from(dayBuckets.keys()).sort((a, b) => a - b);

      for (const d of sortedDays) {
        const list = dayBuckets.get(d) ?? [];
        if (targetDay && d !== targetDay) {
          reorderedAll.push(...list);
          continue;
        }
        const opt = optimizeStopsOrder(list);
        totalSavedKm += opt.savedKm;
        reorderedAll.push(...opt.ordered);
        if (opt.ordered.length >= 2 && (!bestDayToRoute || opt.savedKm > 0)) {
          bestDayToRoute = opt.ordered;
        }
      }

      if (!user) {
        updateLocalData((prev) => ({
          ...prev,
          waypoints: {
            ...prev.waypoints,
            [resolvedTripId]: reorderedAll,
          },
        }));
      }
      if (bestDayToRoute && bestDayToRoute.length >= 2) {
        const view = computePointsCentroid(bestDayToRoute.map((w) => ({lat: w.lat, lng: w.lng})));
        if (view) {
          setMapCenter(view.center);
          setMapZoom(view.zoom);
        }
      }
      showToast(
        totalSavedKm > 0
          ? `Itinéraire optimisé : -${totalSavedKm.toFixed(1)} km économisés !`
          : 'L’ordre actuel de vos étapes est déjà optimal.',
      );
      return;
    }

    if (action.type === 'add_checklist_items') {
      const tripId = await ensureActiveTripId();
      const targetDest = activeTrip?.destination || 'Voyage';
      const baseList =
        activeTrip && activeTrip.id === tripId
          ? checklist
          : loadTripChecklist(tripId, targetDest);
      const existingLabels = new Set(baseList.map((i) => i.label.trim().toLowerCase()));
      const additions: TripChecklistItem[] = [];
      for (let idx = 0; idx < action.payload.items.length; idx++) {
        const it = action.payload.items[idx];
        const clean = it.label.trim().slice(0, 140);
        if (!clean || existingLabels.has(clean.toLowerCase())) continue;
        existingLabels.add(clean.toLowerCase());
        additions.push({
          id: `chk_ai_${Date.now()}_${idx}`,
          label: clean,
          group: it.group,
          done: false,
        });
      }
      if (additions.length === 0) {
        showToast('Ces tâches sont déjà présentes dans Prépa.');
        return;
      }
      const nextList = [...baseList, ...additions];
      saveTripChecklist(tripId, nextList);
      setChecklist(nextList);
      showToast(
        additions.length === 1
          ? `1 tâche ajoutée dans Prépa.`
          : `${additions.length} tâches ajoutées dans Prépa.`,
      );
      return;
    }

    if (action.type === 'add_stops') {
      const tripId = await ensureActiveTripId();
      const existingForTrip = waypointsRef.current.filter((w) => w.tripId === tripId);
      const seenKeys = new Set(
        existingForTrip.map((w) => `${w.dayNumber}::${w.name.trim().toLowerCase()}`),
      );
      const addedPoints: LatLngPoint[] = [];
      let baseLat = mapCenter.lat;
      let baseLng = mapCenter.lng;
      if (existingForTrip.length > 0) {
        baseLat = existingForTrip[existingForTrip.length - 1].lat;
        baseLng = existingForTrip[existingForTrip.length - 1].lng;
      }

      const newLocalStops: Waypoint[] = [];
      for (let i = 0; i < action.payload.stops.length; i++) {
        const stop = action.payload.stops[i];
        const dayNum = Math.max(1, Math.min(365, Math.round(stop.dayNumber || 1)));
        const dedupKey = `${dayNum}::${stop.name.trim().toLowerCase()}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        let lat = stop.lat;
        let lng = stop.lng;
        if (typeof lat !== 'number' || typeof lng !== 'number') {
          const destHint = activeTripRef.current?.destination;
          const query = destHint ? `${stop.name}, ${destHint}` : stop.name;
          const geo = await geocodePlaceLabel(query);
          if (geo) {
            lat = geo.lat;
            lng = geo.lng;
          } else {
            lat = baseLat + (i + 1) * 0.006;
            lng = baseLng + (i + 1) * 0.006;
          }
        }
        addedPoints.push({lat, lng});
        const normTime = normalizeTimeHHMM(stop.startTime);
        const payload = {
          name: stop.name,
          category: stop.category,
          lat,
          lng,
          dayNumber: dayNum,
          travelMode: stop.travelMode,
          ...(stop.notes ? {notes: stop.notes} : {}),
          ...(normTime ? {startTime: normTime} : {}),
          ...(typeof stop.durationMin === 'number' && stop.durationMin >= 15
            ? {durationMin: Math.min(720, Math.round(stop.durationMin))}
            : {}),
        };
        if (user) {
          await createWaypointInFirestore(user.uid, tripId, payload);
        } else {
          newLocalStops.push({
            id: makeLocalId('wp'),
            ownerId: 'local',
            tripId,
            ...payload,
          });
        }
      }

      if (!user && newLocalStops.length > 0) {
        waypointsRef.current = [...existingForTrip, ...newLocalStops];
        updateLocalData((prev) => ({
          ...prev,
          waypoints: {
            ...prev.waypoints,
            [tripId]: [...(prev.waypoints[tripId] ?? []), ...newLocalStops],
          },
        }));
      }

      if (addedPoints[0]) {
        setMapCenter(addedPoints[0]);
        setMapZoom(12);
      }
      return;
    }

    if (action.type === 'add_expenses') {
      const tripId = await ensureActiveTripId();
      const existingTitles = new Set(
        expensesRef.current
          .filter((e) => e.tripId === tripId)
          .map((e) => e.title.trim().toLowerCase()),
      );
      const today = new Date().toISOString().slice(0, 10);
      for (const exp of action.payload.expenses) {
        const key = exp.title.trim().toLowerCase();
        if (!key || existingTitles.has(key)) continue;
        existingTitles.add(key);
        await handleCreateExpense(
          {
            title: exp.title,
            category: exp.category,
            amount: exp.amount,
            currency: exp.currency || activeTripRef.current?.budgetCurrency || 'CAD',
            date: today,
          },
          true,
        );
      }
      return;
    }

    if (action.type === 'trace_route') {
      const {originLabel, destinationLabel, travelMode: mode} = action.payload;
      let oLat = action.payload.originLat;
      let oLng = action.payload.originLng;
      let dLat = action.payload.destinationLat;
      let dLng = action.payload.destinationLng;
      if (typeof oLat !== 'number' || typeof oLng !== 'number') {
        const g = await geocodePlaceLabel(originLabel);
        if (g) {
          oLat = g.lat;
          oLng = g.lng;
        }
      }
      if (typeof dLat !== 'number' || typeof dLng !== 'number') {
        const g = await geocodePlaceLabel(destinationLabel);
        if (g) {
          dLat = g.lat;
          dLng = g.lng;
        }
      }
      handleLoadQuickRoute(
        {label: originLabel, ...(oLat !== undefined && oLng !== undefined ? {lat: oLat, lng: oLng} : {})},
        {
          label: destinationLabel,
          ...(dLat !== undefined && dLng !== undefined ? {lat: dLat, lng: dLng} : {}),
        },
        mode,
      );
      setAssistantOpen(false);
      setActiveSpace('explore');
      setExploreView('directions');
      showToast(`Itinéraire tracé : ${originLabel} → ${destinationLabel}.`);
      return;
    }

    if (action.type === 'focus_map') {
      setMapCenter({lat: action.payload.lat, lng: action.payload.lng});
      setMapZoom(action.payload.zoom ?? 13);
      if (!isDesktopViewport) {
        setAssistantOpen(false);
        setMobileSheetOpen(false);
      }
      showToast(`Carte centrée sur ${action.payload.label}.`);
      return;
    }

    if (action.type === 'save_note') {
      await handleCreateNote(action.payload);
      return;
    }

    if (action.type === 'cache_offline') {
      await handleCacheActiveTrip();
    }
  };

  const handleSwapRoute = () => {
    setOriginText(destinationText);
    setDestinationText(originText);
    setRouteOrigin(routeDestination);
    setRouteDestination(routeOrigin);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setRouteError('La géolocalisation est indisponible sur ce navigateur.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ep: RouteEndpoint = {
          label: `Ma position (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setOriginText(ep.label);
        setRouteOrigin(ep);
        setMapCenter({lat: ep.lat!, lng: ep.lng!});
        setMapZoom(13);
      },
      () => setRouteError('Autorisez la géolocalisation dans votre navigateur.'),
      {enableHighAccuracy: true, timeout: 8000},
    );
  };

  // Trip & subcollection helpers (used by autonomous AI actions & Workspace import)
  const ensureActiveTripId = async (): Promise<string> => {
    const creatingFromNewStudio = activeSpace === 'ai_studio' && activeStudioProjectId === null;
    if (resolvedTripIdRef.current && !creatingFromNewStudio) return resolvedTripIdRef.current;
    const today = studioDraftStartDate || new Date().toISOString().slice(0, 10);
    const nextWeek = studioDraftEndDate || addDaysToIso(today, 6);
    const resolvedDest = studioDestination?.label?.trim() || destinationText.trim() || 'Destination';
    const resolvedTitle = formatTripDisplayTitle(resolvedDest, today, nextWeek);
    if (user) {
      const id = await createTripInFirestore(user.uid, {
        title: resolvedTitle,
        destination: resolvedDest,
        startDate: today,
        endDate: nextWeek,
        budgetCurrency: 'CAD',
        budgetTarget: 1800,
      });
      resolvedTripIdRef.current = id;
      setActiveTripId(id);
      if (creatingFromNewStudio) setActiveStudioProjectId(id);
      return id;
    }
    const id = makeLocalId('trip');
    const newTrip: Trip = {
      id,
      ownerId: 'local',
      title: resolvedTitle,
      destination: resolvedDest,
      startDate: today,
      endDate: nextWeek,
      status: 'planned',
      budgetCurrency: 'CAD',
      budgetTarget: 1800,
      offlineCached: false,
    };
    resolvedTripIdRef.current = id;
    activeTripRef.current = newTrip;
    waypointsRef.current = [];
    expensesRef.current = [];
    updateLocalData((prev) => ({
      ...prev,
      trips: [newTrip, ...prev.trips],
      waypoints: {...prev.waypoints, [id]: []},
      notes: {...prev.notes, [id]: []},
      tracks: {...prev.tracks, [id]: []},
      expenses: {...prev.expenses, [id]: []},
    }));
    setActiveTripId(id);
    if (creatingFromNewStudio) setActiveStudioProjectId(id);
    return id;
  };

  const handleCreateTrip = async (data: {
    title: string;
    destination: string;
    startDate: string;
    endDate: string;
    budgetCurrency: string;
    budgetTarget: number;
    status?: TripStatus;
    summary?: string;
    center?: LatLngPoint;
  }): Promise<string> => {
    const {center, status = 'planned', ...tripPayload} = data;
    let id: string;
    if (user) {
      id = await createTripInFirestore(user.uid, {...tripPayload, status});
      resolvedTripIdRef.current = id;
      activeTripRef.current = {
        id,
        ownerId: user.uid,
        ...tripPayload,
        status,
        offlineCached: false,
      };
      waypointsRef.current = [];
      expensesRef.current = [];
      setActiveTripId(id);
    } else {
      id = makeLocalId('trip');
      const trip: Trip = {
        id,
        ownerId: 'local',
        ...tripPayload,
        status,
        offlineCached: false,
      };
      resolvedTripIdRef.current = id;
      activeTripRef.current = trip;
      waypointsRef.current = [];
      expensesRef.current = [];
      updateLocalData((prev) => ({
        ...prev,
        trips: [trip, ...prev.trips],
        waypoints: {...prev.waypoints, [id]: []},
        notes: {...prev.notes, [id]: []},
        tracks: {...prev.tracks, [id]: []},
        expenses: {...prev.expenses, [id]: []},
      }));
      setActiveTripId(id);
    }
    if (center) {
      setMapCenter(center);
      setMapZoom(11);
    }
    showToast(
      status === 'draft'
        ? `Brouillon « ${tripPayload.title} » créé.`
        : `Voyage « ${tripPayload.title} » prêt.`,
    );
    return id;
  };

  const handleCreateDraftTrip = async () => {
    const startDate = studioDraftStartDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const endDate = studioDraftEndDate || addDaysToIso(startDate, 4);
    const dest = studioDestination?.label || 'Destination à définir';
    await handleCreateTrip({
      title: formatTripDisplayTitle(dest, startDate, endDate),
      destination: dest,
      startDate,
      endDate,
      budgetCurrency: 'CAD',
      budgetTarget: 1200,
      status: 'draft',
    });
    setActiveSpace('ai_studio');
    setStudioView('overview');
    setTripSectionTab('plan');
    setAiMessages([DEFAULT_WELCOME_CHAT_MESSAGE]);
  };

  const handleToggleTripStatus = async (tripId: string, nextStatus: 'draft' | 'planned') => {
    if (user) {
      await updateTripStatus(tripId, nextStatus);
    } else {
      updateLocalData((prev) => ({
        ...prev,
        trips: prev.trips.map((t) => (t.id === tripId ? {...t, status: nextStatus} : t)),
      }));
    }
    showToast(
      nextStatus === 'draft' ? 'Voyage passé en brouillon.' : 'Voyage validé et planifié.',
    );
  };

  const handleDeleteTrip = async (tripId: string) => {
    const remaining = trips.filter((t) => t.id !== tripId);
    const nextTripId = remaining[0]?.id ?? '';
    if (user) {
      await deleteTripInFirestore(tripId);
    } else {
      updateLocalData((prev) => {
        const nextWaypoints = {...prev.waypoints};
        const nextNotes = {...prev.notes};
        const nextTracks = {...prev.tracks};
        const nextExpenses = {...prev.expenses};
        delete nextWaypoints[tripId];
        delete nextNotes[tripId];
        delete nextTracks[tripId];
        delete nextExpenses[tripId];
        return {
          ...prev,
          trips: prev.trips.filter((t) => t.id !== tripId),
          waypoints: nextWaypoints,
          notes: nextNotes,
          tracks: nextTracks,
          expenses: nextExpenses,
        };
      });
    }
    deleteOfflineTripPack(tripId).catch(() => {});
    try {
      window.localStorage.removeItem(`viamap_chat_v1_${tripId}`);
    } catch {
      // ignore storage quota errors
    }
    setActiveTripId(nextTripId);
    setStudioMessagesByProject((prev) => {
      const copy = {...prev};
      delete copy[tripId];
      return copy;
    });
    if (activeStudioProjectId === tripId) {
      setActiveStudioProjectId(nextTripId || null);
    }
    setAiMessages([DEFAULT_WELCOME_CHAT_MESSAGE]);
    setRouteOrigin(null);
    setRouteDestination(null);
    setRouteSummary(null);
    showToast('Voyage supprimé.');
  };

  const handleChooseTripOption = async (option: TripOptionProposal, asDraft: boolean) => {
    const startDate =
      studioDraftStartDate ||
      (activeStudioProjectId ? activeTrip?.startDate : undefined) ||
      new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const endDate =
      studioDraftEndDate && studioDraftEndDate >= startDate
        ? studioDraftEndDate
        : addDaysToIso(startDate, Math.max(0, option.durationDays - 1));

    let fallbackCenter = option.center;
    if (!fallbackCenter) {
      const firstCoordStop = option.days
        .flatMap((d) => d.stops)
        .find((s) => typeof s.lat === 'number' && typeof s.lng === 'number');
      if (firstCoordStop && typeof firstCoordStop.lat === 'number' && typeof firstCoordStop.lng === 'number') {
        fallbackCenter = {lat: firstCoordStop.lat, lng: firstCoordStop.lng};
      } else {
        fallbackCenter = (await geocodePlaceLabel(option.destination)) ?? mapCenter;
      }
    }

    const formattedTitle = formatTripDisplayTitle(option.destination, startDate, endDate);

    const tripId = await handleCreateTrip({
      title: formattedTitle,
      destination: option.destination,
      startDate,
      endDate,
      budgetCurrency: 'CAD',
      budgetTarget: option.totalBudgetCad,
      status: asDraft ? 'draft' : 'planned',
      summary: option.whyItFits,
      center: fallbackCenter,
    });

    const createdWaypoints: Waypoint[] = [];
    for (const day of option.days) {
      for (const stop of day.stops) {
        const lat = typeof stop.lat === 'number' ? stop.lat : fallbackCenter.lat;
        const lng = typeof stop.lng === 'number' ? stop.lng : fallbackCenter.lng;
        const payload = {
          name: stop.name,
          category: stop.category,
          lat,
          lng,
          dayNumber: day.dayNumber,
          travelMode: stop.travelMode,
          ...(stop.startTime ? {startTime: stop.startTime} : {}),
          ...(typeof stop.durationMin === 'number' ? {durationMin: stop.durationMin} : {}),
          ...(stop.tip ? {notes: stop.tip} : {}),
        };
        if (user) {
          const wpId = await createWaypointInFirestore(user.uid, tripId, payload);
          createdWaypoints.push({id: wpId, ownerId: user.uid, tripId, ...payload});
        } else {
          createdWaypoints.push({
            id: makeLocalId('wp'),
            ownerId: 'local',
            tripId,
            ...payload,
          });
        }
      }
    }

    const today = new Date().toISOString().slice(0, 10);
    const rawExpenseSeeds: Array<{title: string; category: ExpenseCategory; amount: number}> = [
      {title: `Transport (${option.angle})`, category: 'transport', amount: option.budgetBreakdown.transport},
      {title: 'Hébergement estimé', category: 'lodging', amount: option.budgetBreakdown.lodging},
      {title: 'Repas & cafés', category: 'food', amount: option.budgetBreakdown.food},
      {title: 'Activités & visites', category: 'activity', amount: option.budgetBreakdown.activities},
    ];
    const expenseSeeds = rawExpenseSeeds.filter((e) => e.amount > 0);

    const createdExpenses: Expense[] = [];
    for (const exp of expenseSeeds) {
      if (user) {
        const expId = await createExpenseInFirestore(user.uid, tripId, {
          ...exp,
          currency: 'CAD',
          date: today,
        });
        createdExpenses.push({
          id: expId,
          ownerId: user.uid,
          tripId,
          ...exp,
          currency: 'CAD',
          date: today,
        });
      } else {
        createdExpenses.push({
          id: makeLocalId('exp'),
          ownerId: 'local',
          tripId,
          ...exp,
          currency: 'CAD',
          date: today,
        });
      }
    }

    if (!user) {
      updateLocalData((prev) => ({
        ...prev,
        waypoints: {...prev.waypoints, [tripId]: createdWaypoints},
        expenses: {...prev.expenses, [tripId]: createdExpenses},
      }));
    }

    if (option.checklist.length > 0) {
      const items: TripChecklistItem[] = option.checklist.map((label, idx) => ({
        id: `opt_chk_${Date.now()}_${idx}`,
        label,
        done: false,
        group: idx < 2 ? 'booking' : 'packing',
      }));
      setChecklist(items);
      saveTripChecklist(tripId, items);
    }

    // Bind this newly created draft/trip as an active Studio IA project and preserve brainstorm context
    setActiveStudioProjectId(tripId);
    setStudioDestination({
      label: option.destination,
      lat: fallbackCenter.lat,
      lng: fallbackCenter.lng,
    });
    setStudioMessagesByProject((prev) => {
      const seedHistory = prev[currentStudioProjectKey] ?? {};
      return {
        ...prev,
        [tripId]: {...seedHistory, ...(prev[tripId] ?? {})},
      };
    });

    setMapCenter(fallbackCenter);
    setMapZoom(11);
    setActiveDayFilter('all');
    setAssistantOpen(false);
    if (asDraft) {
      // Stay in Studio IA so user can customize Lodging, Flights, Sights, etc. per project at will
      setActiveSpace('ai_studio');
    } else {
      // Validated plan opens the Studio IA Vue complète (full Voyage summary)
      setActiveSpace('ai_studio');
      setStudioView('overview');
      setTripSectionTab('plan');
    }
    setAiMessages((prev) => [
      ...prev,
      {
        id: `a_chosen_${Date.now()}`,
        role: 'assistant',
        stage: 'refine',
        content: `**${option.title}** est prêt (${option.durationDays} jours · ~${formatCad(option.totalBudgetCad)} · ${createdWaypoints.length} étapes). Demandez-moi n’importe quel ajustement sur le rythme, les restos ou le budget.`,
        createdAt: new Date().toISOString(),
      },
    ]);

    // Clear any stale manual route so the new trip's road geometry & 3D flight arcs show cleanly
    setRouteTriggerId(0);
    setRouteOrigin(null);
    setRouteDestination(null);
    setRouteSummary(null);
    if (fallbackCenter) {
      setTripCoordsCache((prev) => ({...prev, [tripId]: fallbackCenter!}));
    }
    showToast(
      asDraft
        ? `Brouillon « ${formattedTitle} » créé.`
        : `Voyage « ${formattedTitle} » validé (${formatCad(option.totalBudgetCad)}).`,
    );
  };

  const handleDeleteWaypoint = async (waypointId: string) => {
    if (!resolvedTripId) return;
    if (user) {
      await deleteWaypointInFirestore(resolvedTripId, waypointId);
    } else {
      updateLocalData((prev) => ({
        ...prev,
        waypoints: {
          ...prev.waypoints,
          [resolvedTripId]: (prev.waypoints[resolvedTripId] ?? []).filter(
            (w) => w.id !== waypointId,
          ),
        },
      }));
    }
  };

  const handleUpdateTripDetails = async (
    tripId: string,
    updates: {
      title: string;
      destination: string;
      startDate: string;
      endDate: string;
      budgetTarget: number;
      budgetCurrency: string;
    },
  ) => {
    if (user) {
      await updateTripDetailsInFirestore(tripId, updates);
    } else {
      updateLocalData((prev) => ({
        ...prev,
        trips: prev.trips.map((t) => (t.id === tripId ? {...t, ...updates} : t)),
      }));
    }
    showToast('Voyage mis à jour.');
  };

  const handleQuickAddWaypoint = async (
    name: string,
    dayNumber: number,
    options?: {
      category?: WaypointCategory;
      travelMode?: TravelMode;
      lat?: number;
      lng?: number;
      address?: string;
      placeId?: string;
      startTime?: string;
      durationMin?: number;
      notes?: string;
    },
  ) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const tripId = await ensureActiveTripId();
    const clampedDay = Math.max(1, Math.min(365, Math.round(dayNumber || 1)));

    let lat = typeof options?.lat === 'number' ? options.lat : mapCenter.lat;
    let lng = typeof options?.lng === 'number' ? options.lng : mapCenter.lng;
    let placeId = options?.placeId;

    if (typeof options?.lat !== 'number' || typeof options?.lng !== 'number') {
      if (waypoints.length > 0) {
        const last = waypoints[waypoints.length - 1];
        lat = last.lat + 0.008;
        lng = last.lng + 0.008;
      }

      try {
        const gm = (window as unknown as {google?: typeof google}).google;
        if (gm?.maps?.Geocoder) {
          const geocoder = new gm.maps.Geocoder();
          const query = activeTrip?.destination
            ? `${cleanName}, ${activeTrip.destination}`
            : cleanName;
          const result = await new Promise<google.maps.GeocoderResult | null>((resolve) => {
            geocoder.geocode({address: query}, (results, status) => {
              if (status === 'OK' && results && results[0]) {
                resolve(results[0]);
              } else {
                resolve(null);
              }
            });
          });
          if (result?.geometry?.location) {
            lat = result.geometry.location.lat();
            lng = result.geometry.location.lng();
            placeId = result.place_id;
          }
        }
      } catch {
        // Fallback coordinates already set cleanly
      }
    }

    const resolvedMode = options?.travelMode ?? travelMode;
    const resolvedCategory: WaypointCategory =
      options?.category ??
      (resolvedMode === 'HIKING' ? 'hike' : resolvedMode === 'FLIGHT' ? 'flight' : 'sight');
    const normTime = normalizeTimeHHMM(options?.startTime);

    const wpPayload = {
      name: cleanName,
      category: resolvedCategory,
      lat,
      lng,
      dayNumber: clampedDay,
      travelMode: resolvedMode,
      ...(options?.address ? {address: options.address} : {}),
      ...(options?.notes ? {notes: options.notes} : {}),
      ...(normTime ? {startTime: normTime} : {}),
      ...(typeof options?.durationMin === 'number' && options.durationMin >= 15
        ? {durationMin: Math.min(720, Math.round(options.durationMin))}
        : {}),
      ...(placeId ? {placeId} : {}),
    };

    if (user) {
      await createWaypointInFirestore(user.uid, tripId, wpPayload);
    } else {
      const wp: Waypoint = {
        id: makeLocalId('wp'),
        ownerId: 'local',
        tripId,
        ...wpPayload,
      };
      updateLocalData((prev) => ({
        ...prev,
        waypoints: {...prev.waypoints, [tripId]: [...(prev.waypoints[tripId] ?? []), wp]},
      }));
    }
    setMapCenter({lat, lng});
    setMapZoom(13);
    showToast(`Étape « ${cleanName} » ajoutée au jour ${clampedDay}.`);
  };



  const handleOptimizeDay = (dayNumber: number) => {
    void handleExecuteAgentAction({
      id: `opt_day_${dayNumber}_${Date.now()}`,
      type: 'optimize_itinerary',
      label: `Optimiser J${dayNumber}`,
      payload: {dayNumber},
    });
  };

  const handleSyncCalendarItinerary = () => {
    if (!activeTrip || waypoints.length === 0) {
      showToast('Ajoutez au moins une étape pour synchroniser avec Google Calendar.');
      return;
    }
    if (!workspaceToken) {
      setConfirmReq({
        title: 'Connecter Google Calendar ?',
        description:
          'Activez votre compte Google Workspace pour envoyer votre programme horodaté dans Google Calendar.',
        details: [
          `Voyage : ${activeTrip.title}`,
          `Étapes à synchroniser : ${Math.min(15, waypoints.length)}`,
        ],
        confirmLabel: 'Connecter Google',
        action: async () => {
          await handleGoogleSignIn();
        },
      });
      return;
    }
    const orderedStops = [...waypoints]
      .sort((a, b) => a.dayNumber - b.dayNumber)
      .reduce<Waypoint[]>((acc, wp) => {
        acc.push(wp);
        return acc;
      }, []);
    const byDaySorted = Array.from(
      orderedStops.reduce((m, w) => {
        const list = m.get(w.dayNumber) ?? [];
        list.push(w);
        m.set(w.dayNumber, list);
        return m;
      }, new Map<number, Waypoint[]>()),
    )
      .sort(([a], [b]) => a - b)
      .flatMap(([, list]) => sortWaypointsChronologically(list))
      .slice(0, 15);

    setConfirmReq({
      title: 'Synchroniser le programme dans Google Calendar ?',
      description: `Crée ${byDaySorted.length} événement${byDaySorted.length > 1 ? 's' : ''} horodaté${byDaySorted.length > 1 ? 's' : ''} dans votre calendrier principal.`,
      details: byDaySorted
        .slice(0, 5)
        .map((w) => `J${w.dayNumber}${w.startTime ? ` · ${w.startTime}` : ''} — ${w.name}`),
      confirmLabel: `Créer (${byDaySorted.length})`,
      action: async () => {
        let createdCount = 0;
        try {
          for (const wp of byDaySorted) {
            const payload = buildCalendarTimedEventPayload(activeTrip, wp);
            await createCalendarTimedEvent(workspaceToken, payload);
            createdCount++;
          }
          showToast(
            `${createdCount} étape${createdCount > 1 ? 's' : ''} synchronisée${createdCount > 1 ? 's' : ''} dans Google Calendar.`,
          );
        } catch (err) {
          if (err instanceof WorkspaceAuthError && err.status === 401) {
            clearAccessToken();
            setWorkspaceToken(null);
            showToast('Session Google expirée. Reconnectez Workspace.');
          } else {
            showToast(
              err instanceof Error ? err.message : 'Erreur lors de la synchronisation Calendar.',
            );
          }
        }
      },
    });
  };

  const handleImportBookingToPlan = async (booking: ExtractedBooking) => {
    const durationDays = activeTrip
      ? getTripDurationDays(activeTrip.startDate, activeTrip.endDate)
      : 5;
    const dayNumber = computeBookingTripDay(booking.date, activeTrip?.startDate, durationDays);
    const {category, travelMode: mappedMode} = mapBookingCategoryToWaypoint(booking.category);
    const stopLabel = booking.location ? `${booking.title} — ${booking.location}` : booking.title;
    await handleQuickAddWaypoint(stopLabel, dayNumber, {
      category,
      travelMode: mappedMode,
      address: booking.location,
      notes: [
        booking.confirmationCode ? `Réf ${booking.confirmationCode}` : '',
        booking.date ? `Date ${booking.date}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
    if (typeof booking.amount === 'number' && booking.amount > 0) {
      await handleCreateExpense(
        {
          title: booking.title,
          category: booking.category,
          amount: booking.amount,
          currency: booking.currency || activeTrip?.budgetCurrency || 'CAD',
          date: booking.date || new Date().toISOString().slice(0, 10),
        },
        true,
      );
    }
    setAutoDetectedBookings((prev) =>
      prev.filter(
        (b) =>
          !(
            b.title === booking.title &&
            b.date === booking.date &&
            b.confirmationCode === booking.confirmationCode
          ),
      ),
    );
  };

  const handleFitTripOnMap = () => {
    const view = computePointsCentroid(waypoints.map((w) => ({lat: w.lat, lng: w.lng})));
    if (!view) return;
    setMapCenter(view.center);
    setMapZoom(view.zoom);
    setMobileSheetOpen(false);
    showToast('Vue globale du voyage sur la carte.');
  };

  const handleRouteDay = (dayWaypoints: Waypoint[]) => {
    if (dayWaypoints.length < 2) return;
    const first = dayWaypoints[0];
    const last = dayWaypoints[dayWaypoints.length - 1];
    handleLoadQuickRoute(
      {label: first.name, lat: first.lat, lng: first.lng, placeId: first.placeId},
      {label: last.name, lat: last.lat, lng: last.lng, placeId: last.placeId},
      first.travelMode || travelMode,
    );
    showToast(`Itinéraire tracé : ${first.name} → ${last.name}.`);
  };

  const handleRouteLeg = (fromWp: Waypoint, toWp: Waypoint, mode: TravelMode) => {
    handleLoadQuickRoute(
      {label: fromWp.name, lat: fromWp.lat, lng: fromWp.lng, placeId: fromWp.placeId},
      {label: toWp.name, lat: toWp.lat, lng: toWp.lng, placeId: toWp.placeId},
      mode,
    );
    showToast(`Trajet tracé : ${fromWp.name} → ${toWp.name}.`);
  };

  const handleRouteOutbound = () => {
    const {outbound} = buildOutboundAndReturnLegs(waypoints, departureOrigin);
    if (!outbound) {
      showToast('Définissez votre point de départ et au moins une étape pour tracer l’aller.');
      return;
    }
    handleLoadQuickRoute(
      {label: outbound.fromLabel, lat: outbound.from.lat, lng: outbound.from.lng},
      {label: outbound.toLabel, lat: outbound.to.lat, lng: outbound.to.lng},
      outbound.travelMode,
    );
    showToast(`Trajet aller tracé : ${outbound.fromLabel.split(',')[0]} → ${outbound.toLabel.split(',')[0]}.`);
  };

  const handleRouteReturn = () => {
    const {returnLeg} = buildOutboundAndReturnLegs(waypoints, departureOrigin);
    if (!returnLeg) {
      showToast('Ajoutez au moins 2 étapes ou un point de départ pour tracer le retour.');
      return;
    }
    handleLoadQuickRoute(
      {label: returnLeg.fromLabel, lat: returnLeg.from.lat, lng: returnLeg.from.lng},
      {label: returnLeg.toLabel, lat: returnLeg.to.lat, lng: returnLeg.to.lng},
      returnLeg.travelMode,
    );
    showToast(`Trajet retour tracé : ${returnLeg.fromLabel.split(',')[0]} → ${returnLeg.toLabel.split(',')[0]}.`);
  };

  // Update cached anchor whenever active trip has valid waypoints
  useEffect(() => {
    if (!activeTrip || waypoints.length === 0) return;
    const anchor = computeTripAnchorPoint(waypoints);
    if (!anchor) return;
    setTripCoordsCache((prev) => {
      const existing = prev[activeTrip.id];
      if (
        existing &&
        Math.abs(existing.lat - anchor.lat) < 0.001 &&
        Math.abs(existing.lng - anchor.lng) < 0.001
      ) {
        return prev;
      }
      const next = {...prev, [activeTrip.id]: anchor};
      try {
        window.localStorage.setItem('viamap_trip_coords_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [activeTrip, waypoints]);

  // Quietly geocode any trip without waypoints/cached coords so it still shows a clickable pin on the map
  const geocodedTripIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const missing = trips.filter((t) => {
      if (geocodedTripIdsRef.current.has(t.id)) return false;
      const localWps = localData.waypoints[t.id];
      if (localWps && localWps.length > 0) return false;
      if (t.id === activeTrip?.id && waypoints.length > 0) return false;
      if (tripCoordsCache[t.id]) return false;
      return Boolean(t.destination && t.destination.trim().length >= 2);
    });
    if (missing.length === 0) return;
    let cancelled = false;
    void (async () => {
      for (const t of missing.slice(0, 6)) {
        geocodedTripIdsRef.current.add(t.id);
        try {
          const res = await fetch('/api/maps/geocode', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({query: t.destination}),
          });
          if (!res.ok || cancelled) continue;
          const geo = (await res.json()) as {found?: boolean; lat?: number; lng?: number};
          if (
            geo?.found &&
            typeof geo.lat === 'number' &&
            typeof geo.lng === 'number' &&
            Number.isFinite(geo.lat) &&
            Number.isFinite(geo.lng)
          ) {
            setTripCoordsCache((prev) => {
              const next = {...prev, [t.id]: {lat: geo.lat!, lng: geo.lng!}};
              try {
                window.localStorage.setItem('viamap_trip_coords_v1', JSON.stringify(next));
              } catch {
                // ignore
              }
              return next;
            });
          }
        } catch {
          // ignore
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [trips, localData.waypoints, activeTrip?.id, waypoints.length, tripCoordsCache]);

  const tripMapPins = useMemo<TripMapPinItem[]>(() => {
    const out: TripMapPinItem[] = [];
    for (const t of trips) {
      const wps = t.id === activeTrip?.id ? waypoints : (localData.waypoints[t.id] ?? []);
      const anchor = computeTripAnchorPoint(wps, tripCoordsCache[t.id] ?? null);
      if (!anchor) continue;
      out.push({
        trip: t,
        position: anchor,
        color: getTripPrimaryColor(t.id, trips, theme),
        isActive: t.id === activeTrip?.id,
        stopCount: wps.length,
      });
    }
    return out;
  }, [trips, activeTrip?.id, waypoints, localData.waypoints, tripCoordsCache, theme]);

  const handleSelectTripFromMap = useCallback(
    (tripId: string) => {
      const target = trips.find((t) => t.id === tripId);
      focusTripOnMap(tripId, {openTripPanel: true, syncStudio: true});
      if (target) {
        showToast(`Voyage ouvert : ${target.title}`);
      }
    },
    [trips, focusTripOnMap, showToast],
  );

  const handleApplySelectedFlight = useCallback(
    async (
      option: FlightTransportSearchOption,
      legScope: 'roundtrip' | 'outbound' | 'return',
    ) => {
      const targetTrip = activeTripRef.current;
      if (!targetTrip) {
        showToast('Créez ou sélectionnez d’abord un voyage pour appliquer ce transport.');
        setFlightFinderContext(null);
        return;
      }

      const destAnchor =
        computeTripAnchorPoint(waypointsRef.current, tripCoordsCache[targetTrip.id] ?? null) ??
        (studioDestination &&
        typeof studioDestination.lat === 'number' &&
        typeof studioDestination.lng === 'number'
          ? {lat: studioDestination.lat, lng: studioDestination.lng}
          : mapCenter);

      const originAnchor =
        departureOrigin &&
        typeof departureOrigin.lat === 'number' &&
        typeof departureOrigin.lng === 'number'
          ? {lat: departureOrigin.lat, lng: departureOrigin.lng}
          : undefined;

      const applied = applySelectedFlightToSchedule({
        trip: targetTrip,
        waypoints: waypointsRef.current,
        expenses: expensesRef.current,
        option,
        legScope,
        destinationCoords: destAnchor,
        originCoords: originAnchor,
      });

      const nextTitle = formatTripDisplayTitle(
        targetTrip.destination,
        applied.startDate,
        applied.endDate,
      );

      if (user) {
        await updateTripDetailsInFirestore(targetTrip.id, {
          title: nextTitle,
          destination: targetTrip.destination,
          startDate: applied.startDate,
          endDate: applied.endDate,
          budgetTarget: targetTrip.budgetTarget,
          budgetCurrency: targetTrip.budgetCurrency || 'CAD',
        });
        for (const existingWp of waypointsRef.current) {
          await deleteWaypointInFirestore(targetTrip.id, existingWp.id);
        }
        for (const nextWp of applied.waypoints) {
          await createWaypointInFirestore(user.uid, targetTrip.id, {
            name: nextWp.name,
            category: nextWp.category,
            lat: nextWp.lat,
            lng: nextWp.lng,
            dayNumber: nextWp.dayNumber,
            travelMode: nextWp.travelMode,
            ...(nextWp.notes ? {notes: nextWp.notes} : {}),
            ...(nextWp.startTime ? {startTime: nextWp.startTime} : {}),
            ...(typeof nextWp.durationMin === 'number' ? {durationMin: nextWp.durationMin} : {}),
            ...(typeof nextWp.estimatedCost === 'number' ? {estimatedCost: nextWp.estimatedCost} : {}),
            ...(nextWp.placeId ? {placeId: nextWp.placeId} : {}),
          });
        }
        const transportExp = applied.expenses.find(
          (e) =>
            e.category === 'transport' &&
            !expensesRef.current.some((old) => old.id === e.id && old.amount === e.amount),
        );
        if (transportExp) {
          await createExpenseInFirestore(user.uid, targetTrip.id, {
            title: transportExp.title,
            category: 'transport',
            amount: transportExp.amount,
            currency: 'CAD',
            date: transportExp.date,
          });
        }
      } else {
        updateLocalData((prev) => ({
          ...prev,
          trips: prev.trips.map((t) =>
            t.id === targetTrip.id
              ? {
                  ...t,
                  title: nextTitle,
                  startDate: applied.startDate,
                  endDate: applied.endDate,
                }
              : t,
          ),
          waypoints: {
            ...prev.waypoints,
            [targetTrip.id]: applied.waypoints,
          },
          expenses: {
            ...prev.expenses,
            [targetTrip.id]: applied.expenses,
          },
        }));
      }

      setFlightFinderContext(null);
      setActiveStudioProjectId(targetTrip.id);
      setActiveSpace('ai_studio');
      setStudioView('overview');
      setTripSectionTab('plan');
      setDrawerOpen(true);
      showToast(applied.summaryText);
    },
    [
      user,
      tripCoordsCache,
      studioDestination,
      mapCenter,
      departureOrigin,
      updateLocalData,
      showToast,
    ],
  );

  const handleCreateNote = async (data: {
    title: string;
    content: string;
    category: NoteCategory;
    tags: string[];
  }) => {
    const tripId = await ensureActiveTripId();
    if (user) {
      await createNoteInFirestore(user.uid, tripId, data);
    } else {
      const note: TripNote = {id: makeLocalId('note'), ownerId: 'local', tripId, ...data};
      updateLocalData((prev) => ({
        ...prev,
        notes: {...prev.notes, [tripId]: [note, ...(prev.notes[tripId] ?? [])]},
      }));
    }
    showToast('Note synchronisée.');
  };

  const handleUpdateNote = async (
    noteId: string,
    data: Pick<TripNote, 'title' | 'content' | 'category' | 'tags'>,
  ) => {
    if (!resolvedTripId) return;
    if (user) {
      await updateNoteInFirestore(resolvedTripId, noteId, data);
    } else {
      updateLocalData((prev) => ({
        ...prev,
        notes: {
          ...prev.notes,
          [resolvedTripId]: (prev.notes[resolvedTripId] ?? []).map((n) =>
            n.id === noteId ? {...n, ...data} : n,
          ),
        },
      }));
    }
    showToast('Note mise à jour.');
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!resolvedTripId) return;
    if (user) {
      await deleteNoteInFirestore(resolvedTripId, noteId);
    } else {
      updateLocalData((prev) => ({
        ...prev,
        notes: {
          ...prev.notes,
          [resolvedTripId]: (prev.notes[resolvedTripId] ?? []).filter((n) => n.id !== noteId),
        },
      }));
    }
  };

  const handleSaveTrack = async (
    trackInput: Omit<RecordedTrack, 'id' | 'ownerId' | 'tripId' | 'createdAt'>,
  ) => {
    const tripId = await ensureActiveTripId();
    let savedTrack: RecordedTrack;
    if (user) {
      const id = await createTrackInFirestore(user.uid, tripId, trackInput);
      savedTrack = {id, ownerId: user.uid, tripId, ...trackInput};
    } else {
      savedTrack = {id: makeLocalId('trk'), ownerId: 'local', tripId, ...trackInput};
      updateLocalData((prev) => ({
        ...prev,
        tracks: {...prev.tracks, [tripId]: [savedTrack, ...(prev.tracks[tripId] ?? [])]},
      }));
    }
    setActiveTrack(savedTrack);
    setPlaybackIndex(0);
    showToast(`Tracé « ${savedTrack.name} » affiché sur la carte.`);
  };

  const handleDeleteTrack = async (trackId: string) => {
    if (!resolvedTripId) return;
    if (activeTrack?.id === trackId) {
      setActiveTrack(null);
      setPlaybackIndex(null);
    }
    if (user) {
      await deleteTrackInFirestore(resolvedTripId, trackId);
    } else {
      updateLocalData((prev) => ({
        ...prev,
        tracks: {
          ...prev.tracks,
          [resolvedTripId]: (prev.tracks[resolvedTripId] ?? []).filter((t) => t.id !== trackId),
        },
      }));
    }
  };

  const handleCreateExpense = async (
    data: {
      title: string;
      category: ExpenseCategory;
      amount: number;
      currency: string;
      date: string;
      sourceRef?: string;
    },
    silent = false,
  ) => {
    const tripId = await ensureActiveTripId();
    if (user) {
      await createExpenseInFirestore(user.uid, tripId, data);
    } else {
      const exp: Expense = {id: makeLocalId('exp'), ownerId: 'local', tripId, ...data};
      expensesRef.current = [exp, ...expensesRef.current];
      updateLocalData((prev) => ({
        ...prev,
        expenses: {...prev.expenses, [tripId]: [exp, ...(prev.expenses[tripId] ?? [])]},
      }));
    }
    if (!silent) showToast('Dépense ajoutée au budget.');
  };

  const handleCacheActiveTrip = async () => {
    if (!activeTrip) return;
    await saveOfflineTripPack({
      tripId: activeTrip.id,
      trip: {...activeTrip, offlineCached: true},
      waypoints,
      notes,
      tracks,
      expenses,
    });
    if (user) {
      await updateTripOfflineFlag(activeTrip.id, true).catch(() => {});
    } else {
      updateLocalData((prev) => ({
        ...prev,
        trips: prev.trips.map((t) =>
          t.id === activeTrip.id ? {...t, offlineCached: true} : t,
        ),
      }));
    }
    setOfflinePacks(await getAllOfflinePacks());
    showToast('Voyage enregistré hors-ligne dans IndexedDB.');
  };

  const handleDeleteOfflinePack = async (tripId: string) => {
    await deleteOfflineTripPack(tripId);
    setOfflinePacks(await getAllOfflinePacks());
    showToast('Pack hors-ligne supprimé.');
  };

  const handleExportBackup = () => {
    if (!activeTrip) return;
    const payload = {
      format: 'viamap-offline-pack',
      version: 1,
      exportedAt: new Date().toISOString(),
      trip: activeTrip,
      waypoints,
      notes,
      tracks,
      expenses,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTrip.title.replace(/\s+/g, '_')}.viamap.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Sauvegarde .viamap.json téléchargée.');
  };

  const handleImportBackup = async (jsonText: string) => {
    const parsed = JSON.parse(jsonText);
    if (!parsed?.trip?.title) throw new Error('Format .viamap.json non reconnu.');
    await handleCreateTrip({
      title: String(parsed.trip.title),
      destination: String(parsed.trip.destination || 'Voyage importé'),
      startDate: String(parsed.trip.startDate || new Date().toISOString().slice(0, 10)),
      endDate: String(parsed.trip.endDate || new Date().toISOString().slice(0, 10)),
      budgetCurrency: String(parsed.trip.budgetCurrency || 'CAD'),
      budgetTarget: Number(parsed.trip.budgetTarget) || 0,
    });
  };

  const weatherContext = useMemo(() => {
    const label = activeTrip?.destination || studioDestination?.label;
    if (!label || !tripWeather?.days?.length) return '';
    return buildWeatherSummaryForAi(label, tripWeather.days);
  }, [activeTrip?.destination, studioDestination?.label, tripWeather]);

  const tripContextSummary = useMemo(() => {
    const originLine = departureOrigin
      ? `Point de départ du voyageur : ${departureOrigin.label}${
          typeof departureOrigin.lat === 'number' && typeof departureOrigin.lng === 'number'
            ? ` (${departureOrigin.lat.toFixed(4)}, ${departureOrigin.lng.toFixed(4)})`
            : ''
        }`
      : 'Point de départ du voyageur : non défini';
    if (!activeTrip) return `${originLine}\nAucun voyage actif sélectionné.`;
    const targetCurr = normalizeCurrencyCode(activeTrip.budgetCurrency || 'CAD');
    const total = expenses.reduce(
      (s, e) => s + convertCurrency(Number(e.amount) || 0, e.currency || targetCurr, targetCurr, fxRates),
      0,
    );
    const doneChecks = checklist.filter((c) => c.done).length;
    const remainingChecks = checklist
      .filter((c) => !c.done)
      .slice(0, 5)
      .map((c) => c.label);
    return [
      originLine,
      `Voyage actif : ${activeTrip.title} (${activeTrip.destination})`,
      `Dates : ${activeTrip.startDate} au ${activeTrip.endDate}`,
      `Budget : ${total.toFixed(0)} / ${activeTrip.budgetTarget} ${targetCurr}`,
      weatherContext,
      expenses.length > 0
        ? `Dépenses (${expenses.length}) : ${expenses
            .slice(0, 6)
            .map((e) => `${e.title} (${e.amount} ${e.currency})`)
            .join(', ')}`
        : '',
      `Étapes (${waypoints.length}) : ${waypoints
        .slice(0, 14)
        .map(
          (w) =>
            `J${w.dayNumber}${w.startTime ? ` ${w.startTime}` : ''} ${w.name} [${w.travelMode}${w.notes ? `, ${w.notes.slice(0, 40)}` : ''}]`,
        )
        .join(' ; ')}`,
      `Prépa (${doneChecks}/${checklist.length} faits)${
        remainingChecks.length > 0 ? ` — À faire : ${remainingChecks.join(', ')}` : ''
      }`,
      `Notes (${notes.length}) : ${notes
        .slice(0, 5)
        .map((n) => n.title)
        .join(', ')}`,
      routeSummary
        ? `Itinéraire affiché : ${routeSummary.originLabel} → ${routeSummary.destinationLabel} (${routeSummary.travelMode}, ${(routeSummary.distanceMeters / 1000).toFixed(1)} km)`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [
    departureOrigin,
    activeTrip,
    waypoints,
    notes,
    expenses,
    checklist,
    routeSummary,
    fxRates,
    weatherContext,
  ]);

  const activeTripIsCached = !!activeTrip && offlinePacks.some((p) => p.tripId === activeTrip.id);

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--tx)] flex items-center justify-center">
        <div className="g-spectral-bar" />
        <div className="flex items-center gap-3 text-[14px] font-medium text-[var(--tx-2)]">
          <Compass className="w-5 h-5 text-[var(--blue)] animate-spin" />
          <span>Chargement de Viamap...</span>
        </div>
      </div>
    );
  }

  if (!user && !localMode) {
    return (
      <SignedOutLanding
        onSignIn={() => void handleGoogleSignIn()}
        onEnterOfflinePreview={() => setLocalMode(true)}
        isSigningIn={signingIn}
        notice={authNotice}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const openSpace = (space: SpaceId, openMobile = false) => {
    setActiveSpace(space);
    setDrawerOpen(true);
    if (openMobile) {
      setAssistantOpen(false);
      setOfflineModalOpen(false);
      setMobileSheetOpen(true);
    }
  };

  const drawerContent = (
    <div className="flex-1 overflow-y-auto overflow-x-hidden panel-scroll px-4 pb-6 pt-3 space-y-4 min-w-0 bg-[var(--bg)]">
      {activeSpace === 'explore' && (
        <>
          <div className="grid grid-cols-2 gap-1 bg-[var(--surface)] p-1 rounded-full">
            <button
              type="button"
              onClick={() => setExploreView('directions')}
              className={`py-1.5 px-3 text-[12.5px] font-semibold rounded-full flex items-center justify-center gap-1.5 g-tap g-focus ${
                exploreView === 'directions'
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              Itinéraires
            </button>
            <button
              type="button"
              onClick={() => setExploreView('tracks')}
              className={`py-1.5 px-3 text-[12.5px] font-semibold rounded-full flex items-center justify-center gap-1.5 g-tap g-focus ${
                exploreView === 'tracks'
                  ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                  : 'text-[var(--tx-2)] hover:bg-[var(--surface-elevated)] hover:text-[var(--tx)]'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Takeout &amp; GPS
            </button>
          </div>

          {exploreView === 'directions' ? (
            <RoutePanel
              theme={theme}
              travelMode={travelMode}
              onChangeMode={setTravelMode}
              originText={originText}
              destinationText={destinationText}
              onChangeOriginText={setOriginText}
              onChangeDestinationText={setDestinationText}
              onSelectOrigin={(ep) => {
                setRouteOrigin(ep);
                setOriginText(ep.label);
                if (typeof ep.lat === 'number' && typeof ep.lng === 'number') {
                  userHasFocusedMapRef.current = true;
                  setSelectedPlace(ep);
                  setMapCenter({lat: ep.lat, lng: ep.lng});
                  setMapZoom(12);
                }
              }}
              onSelectDestination={(ep) => {
                setRouteDestination(ep);
                setDestinationText(ep.label);
                if (typeof ep.lat === 'number' && typeof ep.lng === 'number') {
                  userHasFocusedMapRef.current = true;
                  setSelectedPlace(ep);
                  setMapCenter({lat: ep.lat, lng: ep.lng});
                  setMapZoom(12);
                }
              }}
              onSwap={handleSwapRoute}
              onCalculate={() => {
                void handleCalculateRoute();
              }}
              onUseCurrentLocation={handleUseCurrentLocation}
              isLoading={routeLoading}
              routeSummary={routeSummary}
              routeError={routeError}
              onSelectRouteOption={handleSelectRouteOption}
              onSaveDestinationToTrip={() => {
                if (routeDestination) void handlePlanTripFromMapPoint(routeDestination);
              }}
              onAnimateRoute={() => {
                setAnimateRouteRequest({id: Date.now()});
                if (!isDesktopViewport) setMobileSheetOpen(false);
              }}
              routeOriginEndpoint={routeOrigin}
              routeDestinationEndpoint={routeDestination}
              trips={trips}
              activeTrip={activeTrip}
              waypoints={waypoints}
              departureOrigin={departureOrigin}
              weather={tripWeather}
              activeDayFilter={activeDayFilter}
              onSelectTrip={(id) => {
                focusTripOnMap(id, {openTripPanel: false});
              }}
              onOpenTripPage={(id) => {
                if (id) {
                  handleSelectTripFromMap(id);
                } else {
                  if (activeTrip) setActiveStudioProjectId(activeTrip.id);
                  setActiveSpace('ai_studio');
                  setStudioView('overview');
                  setTripSectionTab('plan');
                  setDrawerOpen(true);
                  if (!isDesktopViewport) setMobileSheetOpen(true);
                }
              }}
              onOpenStudioAi={() => handleOpenStudioAi()}
              onFitTripOnMap={handleFitTripOnMap}
              onFocusDayFilter={setActiveDayFilter}
              onFocusLocation={(pt, z) => {
                userHasFocusedMapRef.current = true;
                setMapCenter(pt);
                if (z) setMapZoom(z);
                if (!isDesktopViewport) setMobileSheetOpen(false);
              }}
              onRouteDay={handleRouteDay}
              onRouteOutbound={handleRouteOutbound}
              onRouteReturn={handleRouteReturn}
              onAnimateDay={(dayNumber) => {
                setActiveDayFilter(dayNumber);
                setAnimateRouteRequest({id: Date.now(), dayNumber, scope: 'day'});
                if (!isDesktopViewport) setMobileSheetOpen(false);
              }}
              onAnimateOutbound={() => {
                setActiveDayFilter('all');
                setAnimateRouteRequest({id: Date.now(), scope: 'outbound'});
                if (!isDesktopViewport) setMobileSheetOpen(false);
              }}
              onAnimateReturn={() => {
                setActiveDayFilter('all');
                setAnimateRouteRequest({id: Date.now(), scope: 'return'});
                if (!isDesktopViewport) setMobileSheetOpen(false);
              }}
              onOpenFlightFinder={setFlightFinderContext}
              onLocateDepartureGps={() => handleLocateDepartureGps(false)}
            />
          ) : (
            <TakeoutTracksPanel
              tracks={tracks}
              activeTrack={activeTrack}
              playbackIndex={playbackIndex}
              onSelectTrack={setActiveTrack}
              onSetPlaybackIndex={setPlaybackIndex}
              onSaveTrack={handleSaveTrack}
              onDeleteTrack={handleDeleteTrack}
            />
          )}
        </>
      )}
    </div>
  );

  // Full Voyage experience embedded directly into Studio IA -> Vue complète (exact same styling & tabs)
  const tripsPanelNode = (
    <TripsPanel
      theme={theme}
      embeddedInStudio
      trips={trips}
      activeTrip={activeTrip}
      waypoints={waypoints}
      expenses={expenses}
      notesCount={notes.length}
      activeTripIsCached={activeTripIsCached}
      checklist={checklist}
      onUpdateChecklist={handleUpdateChecklist}
      fxRates={fxRates}
      fxLive={fxLive}
      weather={tripWeather}
      weatherLoading={weatherLoading}
      departureOrigin={departureOrigin}
      gpsLoading={gpsLoading}
      onChangeDepartureOrigin={handleChangeDepartureOrigin}
      onLocateDepartureGps={() => handleLocateDepartureGps(false)}
      highlightedWaypointId={highlightedWaypointId}
      onHoverWaypoint={setHighlightedWaypointId}
      activeDayFilter={activeDayFilter}
      onChangeDayFilter={setActiveDayFilter}
      hideTopTitle
      activeTab={tripSectionTab}
      onChangeTab={(nextTab) => {
        setTripSectionTab(nextTab);
        if (nextTab === 'agents' && assistantOpen) {
          setAssistantOpen(false);
        }
      }}
      onSelectTrip={(id) => {
        setActiveStudioProjectId(id);
        focusTripOnMap(id, {openTripPanel: false, syncStudio: true});
        try {
          const raw = window.localStorage.getItem(`viamap_chat_v1_${id}`);
          if (raw) {
            const parsed = JSON.parse(raw) as ChatMessage[];
            if (Array.isArray(parsed) && parsed.length > 0) {
              setAiMessages(parsed);
              return;
            }
          }
        } catch {
          // fallback to welcome message
        }
        setAiMessages([DEFAULT_WELCOME_CHAT_MESSAGE]);
      }}
      onStartNewTripWithAi={handleStartNewTripWithAi}
      onCreateDraftTrip={() => void handleCreateDraftTrip()}
      onToggleTripStatus={(tripId, nextStatus) => void handleToggleTripStatus(tripId, nextStatus)}
      onDeleteTrip={(tripId) => void handleDeleteTrip(tripId)}
      onFocusLocation={(pt, z) => {
        userHasFocusedMapRef.current = true;
        setMapCenter(pt);
        if (z) setMapZoom(z);
        if (!isDesktopViewport) setMobileSheetOpen(false);
      }}
      onFitTripOnMap={handleFitTripOnMap}
      onSyncCalendarItinerary={handleSyncCalendarItinerary}
      onRouteDay={handleRouteDay}
      onRouteLeg={handleRouteLeg}
      onRouteOutbound={handleRouteOutbound}
      onRouteReturn={handleRouteReturn}
      onAnimateDay={(dayNumber) => {
        setActiveDayFilter(dayNumber);
        setAnimateRouteRequest({id: Date.now(), dayNumber, scope: 'day'});
        if (!isDesktopViewport) setMobileSheetOpen(false);
      }}
      onAnimateOutbound={() => {
        setActiveDayFilter('all');
        setAnimateRouteRequest({id: Date.now(), scope: 'outbound'});
        if (!isDesktopViewport) setMobileSheetOpen(false);
      }}
      onAnimateReturn={() => {
        setActiveDayFilter('all');
        setAnimateRouteRequest({id: Date.now(), scope: 'return'});
        if (!isDesktopViewport) setMobileSheetOpen(false);
      }}
      onOpenFlightFinder={setFlightFinderContext}
      tripDocuments={tripDocuments}
      onChangeTripDocuments={handleUpdateTripDocuments}
      autoDetectedBookings={autoDetectedBookings}
      onImportAutoBooking={(bk) => void handleImportBookingToPlan(bk)}
      onDismissAutoBookings={() => setAutoDetectedBookings([])}
      onCacheActiveTrip={handleCacheActiveTrip}
      onOpenOfflineManager={() => {
        setAssistantOpen(false);
        setBudgetModalOpen(false);
        setMobileSheetOpen(false);
        setOfflineModalOpen(true);
      }}
      onLaunchAgent={handleLaunchAgent}
      aiHistory={aiHistory}
      onUndoLastAiChange={handleUndoLastAiChange}
      onRestoreAiHistoryEntry={handleRestoreAiHistoryEntry}
      onTraceDoorToDoor={handleTraceDoorToDoor}
      notesSlot={
        <NotesResearchPanel
          tripTitle={activeTrip?.title || 'Mon voyage'}
          tripDestination={activeTrip?.destination || 'France'}
          notes={notes}
          waypoints={waypoints}
          aiManagedOnly
          onAskAi={(prompt) => handleLaunchAgent('team', prompt)}
          onCreateNote={handleCreateNote}
          onUpdateNote={handleUpdateNote}
          onDeleteNote={handleDeleteNote}
        />
      }
    />
  );

  const activeTripCenter: LatLngPoint | undefined =
    waypoints[0] && typeof waypoints[0].lat === 'number' && typeof waypoints[0].lng === 'number'
      ? {lat: waypoints[0].lat, lng: waypoints[0].lng}
      : undefined;

  const studioProjectIsolated = activeStudioProjectId !== null;
  const studioActiveProject = studioProjectIsolated
    ? trips.find((t) => t.id === activeStudioProjectId) ?? activeTrip
    : null;

  // Strictly isolated context for "+ Nouveau projet" (ZERO bleed from other trips like Toronto!)
  const studioNewProjectContextSummary = [
    departureOrigin
      ? `Point de départ du voyageur : ${departureOrigin.label}${
          typeof departureOrigin.lat === 'number' && typeof departureOrigin.lng === 'number'
            ? ` (${departureOrigin.lat.toFixed(4)}, ${departureOrigin.lng.toFixed(4)})`
            : ''
        }`
      : 'Point de départ du voyageur : non défini',
    studioDestination ? `Nouveau projet · Destination : ${studioDestination.label}` : 'Nouveau projet : destination non choisie',
    studioDraftStartDate && studioDraftEndDate
      ? `Dates choisies : ${studioDraftStartDate} au ${studioDraftEndDate} (${getTripDurationDays(studioDraftStartDate, studioDraftEndDate)} jours · Saison : ${getSeasonLabelFr(studioDraftStartDate)})`
      : 'Dates choisies : non définies',
    studioDestination && weatherContext ? weatherContext : '',
  ]
    .filter(Boolean)
    .join('\n');

  const handleUpdateStudioProjectDates = (startDate: string, endDate: string) => {
    if (studioProjectIsolated && studioActiveProject) {
      const nextTitle = formatTripDisplayTitle(studioActiveProject.destination, startDate, endDate);
      void handleUpdateTripDetails(studioActiveProject.id, {
        title: nextTitle,
        destination: studioActiveProject.destination,
        startDate,
        endDate,
        budgetTarget: studioActiveProject.budgetTarget,
        budgetCurrency: studioActiveProject.budgetCurrency || 'CAD',
      });
    } else {
      setStudioDraftStartDate(startDate);
      setStudioDraftEndDate(endDate);
    }
  };

  const studioAiNode = (
    <StudioAiPage
      projects={trips}
      activeProjectId={activeStudioProjectId}
      onSelectProject={handleSelectStudioProject}
      onCreateNewProject={() => handleSelectStudioProject(null)}
      selectedDestination={studioDestination}
      onSelectDestination={handleSelectStudioDestination}
      onUpdateProjectDates={handleUpdateStudioProjectDates}
      activeTripDestination={studioProjectIsolated ? studioActiveProject?.destination : undefined}
      activeTripCenter={studioProjectIsolated ? activeTripCenter : undefined}
      activeSpecialist={studioSpecialist}
      onChangeSpecialist={setStudioSpecialist}
      controlledStudioView={studioView}
      onChangeStudioView={setStudioView}
      overviewTripsPanelSlot={studioProjectIsolated ? tripsPanelNode : undefined}
      onOpenFlightFinder={setFlightFinderContext}
      messagesBySpecialist={studioMessagesByAgent}
      onMessagesChangeForSpecialist={handleStudioMessagesChange}
      tripContextSummary={studioProjectIsolated ? tripContextSummary : studioNewProjectContextSummary}
      tripCurrency={studioProjectIsolated ? studioActiveProject?.budgetCurrency || 'CAD' : 'CAD'}
      tripStartDate={studioProjectIsolated ? studioActiveProject?.startDate : studioDraftStartDate || undefined}
      tripEndDate={studioProjectIsolated ? studioActiveProject?.endDate : studioDraftEndDate || undefined}
      weather={studioProjectIsolated || studioDestination ? tripWeather : null}
      weatherContext={studioProjectIsolated || studioDestination ? weatherContext : ''}
      waypoints={studioProjectIsolated ? waypoints : []}
      expenses={studioProjectIsolated ? expenses : []}
      notes={studioProjectIsolated ? notes : []}
      checklist={studioProjectIsolated ? checklist : []}
      tripDocuments={studioProjectIsolated ? tripDocuments : newProjectDocuments}
      onChangeTripDocuments={
        studioProjectIsolated ? handleUpdateTripDocuments : handleUpdateNewProjectDocuments
      }
      autoDetectedBookings={studioProjectIsolated ? autoDetectedBookings : []}
      onRouteReturn={studioProjectIsolated ? handleRouteReturn : undefined}
      onFocusLocation={(pt, z) => {
        userHasFocusedMapRef.current = true;
        setMapCenter(pt);
        if (z) setMapZoom(z);
        if (!isDesktopViewport) setMobileSheetOpen(false);
      }}
      mapCenter={mapCenter}
      departureOrigin={departureOrigin}
      gpsLoading={gpsLoading}
      onChangeDepartureOrigin={handleChangeDepartureOrigin}
      onLocateDepartureGps={() => handleLocateDepartureGps(false)}
      externalRequest={externalAiReq}
      onClearExternalRequest={() => setExternalAiReq(null)}
      onBusyChange={setAiBusy}
      onBeforeAutoApply={handleBeforeAiAutoApply}
      canUndo={aiHistory.length > 0}
      onUndoLastAiChange={handleUndoLastAiChange}
      onChooseTripOption={handleChooseTripOption}
      onExecuteAction={handleExecuteAgentAction}
      onFocusDestinationOnMap={() => {
        if (
          studioDestination &&
          typeof studioDestination.lat === 'number' &&
          typeof studioDestination.lng === 'number'
        ) {
          userHasFocusedMapRef.current = true;
          setSelectedPlace(studioDestination);
          setMapCenter({lat: studioDestination.lat, lng: studioDestination.lng});
          setMapZoom(12);
          if (!isDesktopViewport) setMobileSheetOpen(false);
        }
      }}
      onOpenPlan={() => {
        setActiveSpace('ai_studio');
        setStudioView('overview');
        setTripSectionTab('plan');
        setDrawerOpen(true);
        if (!isDesktopViewport) setMobileSheetOpen(true);
      }}
      onOpenBudget={() => {
        setActiveSpace('ai_studio');
        setStudioView('overview');
        setTripSectionTab('budget');
        setDrawerOpen(true);
        if (!isDesktopViewport) setMobileSheetOpen(true);
      }}
      onFitTripOnMap={() => {
        handleFitTripOnMap();
        if (!isDesktopViewport) setMobileSheetOpen(false);
      }}
      onSyncCalendar={handleSyncCalendarItinerary}
      compactMapSplit={studioCompactSplit}
      onToggleMapSplit={isDesktopViewport ? () => setStudioCompactSplit((v) => !v) : undefined}
      onCloseMobileToMap={!isDesktopViewport ? () => setMobileSheetOpen(false) : undefined}
    />
  );

  const isDesktopStudioOpen = isDesktopViewport && drawerOpen && activeSpace === 'ai_studio';
  const studioMapLeftDockClass = isDesktopStudioOpen
    ? studioCompactSplit
      ? 'left-3 min-[760px]:left-[516px] xl:left-[576px]'
      : 'left-3 min-[760px]:left-[636px] lg:left-[816px] xl:left-[936px]'
    : undefined;

  // Exact pixel width occluded on the left side of the viewport so destinations center in the VISIBLE map area
  const mapLeftInsetPx = !isDesktopViewport
    ? 0
    : !drawerOpen
      ? 64
      : activeSpace === 'ai_studio'
        ? studioCompactSplit
          ? viewportWidth >= 1280
            ? 564
            : 504
          : viewportWidth >= 1280
            ? 924
            : viewportWidth >= 1024
              ? 804
              : 624
        : 400;

  const showSpectralProgress = routeLoading || confirmBusy || aiBusy;
  const activeRightDrawer: 'assistant' | 'offline' | 'budget' | null = budgetModalOpen
    ? 'budget'
    : offlineModalOpen
      ? 'offline'
      : assistantOpen
        ? 'assistant'
        : null;

  const appShell = (
    <div className="relative h-screen w-screen overflow-hidden bg-[var(--bg)] text-[var(--tx)]">
        {/* Spectral 2.5px AI/Route progress bar (only while active) */}
        {showSpectralProgress && <div className="g-spectral-bar" />}

        {/* 100% Full-Bleed Google Maps Canvas */}
        <main className="absolute inset-0">
          <MapCanvas
            theme={theme}
            center={mapCenter}
            zoom={mapZoom}
            activeTripId={activeTrip?.id ?? null}
            allTrips={trips}
            tripMapPins={tripMapPins}
            onSelectTripFromMap={handleSelectTripFromMap}
            userGpsPos={userGpsPos}
            waypoints={waypoints}
            highlightedWaypointId={highlightedWaypointId}
            activeDayFilter={activeDayFilter}
            selectedPlace={selectedPlace}
            departureOrigin={departureOrigin}
            routeOrigin={routeOrigin}
            routeDestination={routeDestination}
            travelMode={travelMode}
            routeTriggerId={routeTriggerId}
            routeOptions={routeSummary?.options}
            selectedRouteOptionId={routeSummary?.selectedOptionId ?? null}
            onSelectRouteOption={handleSelectRouteOption}
            animateRouteRequest={animateRouteRequest}
            activeTrack={activeTrack}
            playbackIndex={playbackIndex}
            drawerOpenDesktop={drawerOpen}
            drawerWideDesktop={false}
            leftInsetPx={mapLeftInsetPx}
            desktopLeftDockClass={studioMapLeftDockClass}
            onSelectWaypoint={(wpId) => {
              setHighlightedWaypointId(wpId);
              if (wpId) {
                const clickedWp = waypoints.find((w) => w.id === wpId);
                if (activeTrip) {
                  setActiveStudioProjectId(activeTrip.id);
                }
                setActiveSpace('ai_studio');
                setStudioView('overview');
                setTripSectionTab('plan');
                setDrawerOpen(true);
                if (!isDesktopViewport) setMobileSheetOpen(true);
                if (clickedWp) {
                  userHasFocusedMapRef.current = true;
                  setMapCenter({lat: clickedWp.lat, lng: clickedWp.lng});
                  setMapZoom(14);
                }
              }
            }}
            onRouteComputed={(summary, err) => {
              setRouteSummary(summary);
              setRouteError(err ?? null);
            }}
            onRouteLoadingChange={setRouteLoading}
            onPlanTripFromPoint={(place) => void handlePlanTripFromMapPoint(place)}
            onPlanCircuitFromPoints={(pts) => void handlePlanCircuitFromMapPoints(pts)}
            onSetDepartureOrigin={(place) =>
              handleChangeDepartureOrigin({
                label: place.label,
                ...(typeof place.lat === 'number' ? {lat: place.lat} : {}),
                ...(typeof place.lng === 'number' ? {lng: place.lng} : {}),
                source: 'map',
              })
            }
            onLocateDepartureGps={() => handleLocateDepartureGps(false)}
            onRouteToPlace={handleRouteToPlace}
            onAskAiAboutPoint={(pt) =>
              handleAskAi(
                `Que peux-tu me dire sur ce lieu précis (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}) : accès, randonnées, restaurants, hébergements et conseils pratiques ?`,
                'maps',
              )
            }
          />
        </main>

        {/* Desktop Slim Left Icon Rail (>= 760px) */}
        <aside
          aria-label="Navigation Viamap"
          className="hidden min-[760px]:flex flex-col items-center justify-between w-[64px] h-full bg-[var(--surface)] border-r border-[var(--divider)] py-3 z-30 absolute left-0 top-0 bottom-0"
        >
          <div className="flex flex-col items-center gap-2 w-full px-1.5">
            <button
              type="button"
              onClick={() => openSpace('ai_studio')}
              title="Viamap — Studio IA"
              className="w-10 h-10 rounded-[12px] bg-[var(--accent-tint)] text-[var(--accent)] flex items-center justify-center mb-2 g-tap g-focus g-compass-btn"
            >
              <Compass className="w-5 h-5" />
            </button>

            <button
              type="button"
              data-testid="rail-studio-ai-btn"
              onClick={() => openSpace('ai_studio')}
              aria-current={activeSpace === 'ai_studio' && drawerOpen ? 'page' : undefined}
              className={`w-full py-2 rounded-[12px] flex flex-col items-center gap-1 g-tap g-focus ${
                activeSpace === 'ai_studio' && drawerOpen
                  ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                  : 'text-[var(--tx-2)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
              }`}
            >
              <SpectralSparkleIcon className="w-4 h-4" />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">
                Studio IA
              </span>
            </button>

            <button
              type="button"
              data-testid="rail-explore-btn"
              onClick={() => openSpace('explore')}
              aria-current={activeSpace === 'explore' && drawerOpen ? 'page' : undefined}
              className={`w-full py-2 rounded-[12px] flex flex-col items-center gap-1 g-tap g-focus ${
                activeSpace === 'explore' && drawerOpen
                  ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                  : 'text-[var(--tx-2)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
              }`}
            >
              <Navigation className="w-4 h-4" />
              <span className="text-[10px] font-medium leading-none">Trajets</span>
            </button>
          </div>

          <div className="flex flex-col items-center gap-2 w-full px-1.5">
            <button
              type="button"
              data-testid="rail-budget-guard-btn"
              onClick={() => {
                setAssistantOpen(false);
                setOfflineModalOpen(false);
                setBudgetModalOpen(true);
              }}
              title="Plafond Budget API (≤ 7 $ CAD/mois)"
              className={`w-full py-2 rounded-[12px] flex flex-col items-center gap-1 g-tap g-focus ${
                budgetModalOpen
                  ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                  : 'text-[var(--green)] hover:bg-[var(--green-bg)]'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span className="text-[9.5px] font-semibold leading-none tabular-nums">
                {budgetRailBadge}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAssistantOpen(false);
                setBudgetModalOpen(false);
                setOfflineModalOpen(true);
              }}
              title="Packs hors-ligne & sauvegarde"
              className={`w-full py-2 rounded-[12px] flex flex-col items-center gap-1 g-tap g-focus ${
                activeTripIsCached
                  ? 'text-[var(--green)] bg-[var(--green-bg)]'
                  : 'text-[var(--tx-2)] hover:bg-[var(--surface-2)] hover:text-[var(--tx)]'
              }`}
            >
              <HardDrive className="w-4 h-4" />
              <span className="text-[10px] font-medium leading-none">Hors-ligne</span>
            </button>
          </div>
        </aside>

        {/* Desktop Collapsible Left Panel (>= 760px) — Spacious Studio IA split-screen (~64% width) while keeping Earth 3D visible */}
        {isDesktopViewport && drawerOpen && (
          <section
            aria-label={activeSpace === 'ai_studio' ? 'Studio IA Viamap' : 'Panneau latéral Viamap'}
            className={`hidden min-[760px]:flex flex-col bg-[var(--bg)] border-r border-[var(--divider)] z-20 absolute left-[64px] top-0 bottom-0 overflow-hidden g-panel-in ${
              activeSpace === 'ai_studio'
                ? studioCompactSplit
                  ? 'pt-0 w-[440px] xl:w-[500px]'
                  : 'pt-0 w-[560px] lg:w-[740px] xl:w-[860px]'
                : 'pt-[68px] w-[340px]'
            }`}
          >
            <div key={activeSpace} className="flex-1 min-h-0 flex flex-col g-view-enter">
              {activeSpace === 'ai_studio' ? studioAiNode : drawerContent}
            </div>
          </section>
        )}

        {/* Desktop Drawer Collapse Handle */}
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          aria-label={drawerOpen ? 'Masquer le panneau latéral' : 'Afficher le panneau latéral'}
          className={`hidden min-[760px]:flex items-center justify-center w-6 h-12 bg-[var(--surface)] hover:bg-[var(--surface-elevated)] border border-l-0 border-[var(--divider)] rounded-r-[12px] shadow-[var(--shadow)] text-[var(--tx-2)] hover:text-[var(--tx)] z-20 absolute top-1/2 -translate-y-1/2 g-tap ${
            !drawerOpen
              ? 'left-[64px]'
              : activeSpace === 'ai_studio'
                ? studioCompactSplit
                  ? 'left-[504px] xl:left-[564px]'
                  : 'left-[624px] lg:left-[804px] xl:left-[924px]'
                : 'left-[404px]'
          }`}
        >
          {drawerOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>

        {/* Top Floating Omnibox + Category Chips + Theme Toggle + Account Pill */}
        <div
          className={`pointer-events-none absolute top-3 right-3 z-30 flex items-center justify-between gap-2 min-w-0 ${
            isDesktopStudioOpen
              ? studioCompactSplit
                ? 'left-3 min-[760px]:left-[516px] xl:left-[576px]'
                : 'left-3 min-[760px]:left-[636px] lg:left-[816px] xl:left-[936px]'
              : 'left-3 min-[760px]:left-[76px]'
          }`}
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div
              className={`pointer-events-auto flex items-center bg-[var(--surface)] rounded-full shadow-[var(--shadow)] border border-[var(--border)] pl-1 pr-1.5 flex-1 min-w-0 min-[760px]:flex-none transition-[width] duration-200 ${
                isDesktopStudioOpen
                  ? 'min-[760px]:w-[250px] xl:w-[290px]'
                  : 'min-[760px]:w-[312px]'
              }`}
            >
              <PlaceAutocompleteInput
                id="google-maps-omnibox"
                label="Rechercher un lieu sur Viamap"
                placeholder={isDesktopStudioOpen ? 'Explorer sur Earth 3D...' : 'Rechercher sur Viamap...'}
                value={omniboxText}
                variant="omnibox"
                onChangeText={setOmniboxText}
                onSelectPlace={(ep) => {
                  setSelectedPlace(ep);
                  if (typeof ep.lat === 'number' && typeof ep.lng === 'number') {
                    setMapCenter({lat: ep.lat, lng: ep.lng});
                    setMapZoom(13);
                  }
                  if (activeSpace === 'ai_studio' && !studioDestination) {
                    handleSelectStudioDestination(ep);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setActiveSpace('explore');
                  setExploreView('directions');
                  setDrawerOpen(true);
                  setMobileSheetOpen(true);
                }}
                title="Itinéraires"
                aria-label="Ouvrir les itinéraires"
                className="w-8 h-8 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] flex items-center justify-center shrink-0 g-tap g-focus"
              >
                <Navigation className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={() => {
                setAssistantOpen(false);
                setOfflineModalOpen(false);
                setMobileSheetOpen(false);
                setBudgetModalOpen(true);
              }}
              aria-label="Ouvrir le plafond budget API 7 $ CAD max"
              title="Budget API ≤ 7 $ CAD/mois"
              className="min-[760px]:hidden w-9 h-9 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--green)] shadow-[var(--shadow)] flex items-center justify-center g-tap g-focus shrink-0"
            >
              <ShieldCheck className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
              title={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
              data-testid="theme-toggle"
              className="w-9 h-9 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--tx)] shadow-[var(--shadow)] flex items-center justify-center g-float-btn g-focus shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-1 bg-[var(--surface)] rounded-full shadow-[var(--shadow)] border border-[var(--border)] pl-1 pr-1.5 py-1">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Profil'}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full"
                  />
                ) : (
                  <span className="w-7 h-7 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-bold flex items-center justify-center">
                    {(user.displayName || 'V')[0]}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  aria-label="Se déconnecter"
                  title="Se déconnecter"
                  className="p-1 text-[var(--tx-3)] hover:text-[var(--tx)] rounded-full g-tap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={signingIn}
                className="h-9 px-3.5 text-[12px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full shadow-[var(--shadow)] g-float-btn g-focus whitespace-nowrap shrink-0"
              >
                {signingIn ? '...' : 'Connexion'}
              </button>
            )}
          </div>
        </div>

        {/* Floating AI Studio Trigger — shown when Studio IA isn't already open on desktop */}
        {!activeRightDrawer && (
          <>
            {!isDesktopStudioOpen && (
              <button
                type="button"
                onClick={() => handleOpenStudioAi()}
                data-testid="open-assistant-desktop"
                className="hidden min-[760px]:inline-flex items-center gap-2 h-11 px-4 bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--tx)] border border-[var(--border)] hover:border-[var(--border-hi)] rounded-full shadow-[var(--shadow)] z-30 absolute bottom-7 right-16 text-[13px] font-semibold g-float-btn g-focus"
              >
                <SpectralSparkleIcon className="w-4 h-4" />
                <span>Studio IA</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleOpenStudioAi()}
              aria-label="Ouvrir le Studio IA Viamap"
              data-testid="open-assistant-mobile"
              className="min-[760px]:hidden fixed bottom-[134px] right-3 z-30 w-12 h-12 bg-[var(--surface)] border border-[var(--border-hi)] rounded-full shadow-[var(--shadow)] flex items-center justify-center g-float-btn g-focus"
            >
              <SpectralSparkleIcon className="w-5 h-5" />
            </button>
          </>
        )}

        {/* Desktop 440px Right Drawer (>= 760px) for Assistant, Budget Guard & Offline */}
        {activeRightDrawer && isDesktopViewport && (
          <div
            className="hidden min-[760px]:block fixed inset-0 z-40 bg-black/35 backdrop-blur-[2px] g-backdrop-in"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setAssistantOpen(false);
                setOfflineModalOpen(false);
                setBudgetModalOpen(false);
              }
            }}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-label={
                activeRightDrawer === 'assistant'
                  ? 'Assistant IA Viamap'
                  : activeRightDrawer === 'budget'
                    ? 'Budget API mensuel Viamap'
                    : 'Mode hors-ligne et sauvegardes'
              }
              data-testid="desktop-right-drawer"
              className="fixed inset-y-0 right-0 w-[440px] max-w-full bg-[var(--bg)] border-l border-[var(--divider)] shadow-[var(--shadow)] flex flex-col g-drawer-anim"
            >
              <div className="h-[58px] px-5 bg-[var(--surface)] border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0">
                <span className="font-head text-[15px] font-bold text-[var(--tx)] flex items-center gap-2 truncate">
                  {activeRightDrawer === 'assistant' ? (
                    <>
                      <SpectralSparkleIcon className="w-4 h-4" />
                      <span className="truncate">
                        Assistant IA · {activeTrip?.title || 'Voyage'}
                      </span>
                    </>
                  ) : activeRightDrawer === 'budget' ? (
                    <>
                      <ShieldCheck className="w-4 h-4 text-[var(--green)] shrink-0" />
                      <span>Plafond Budget API (≤ 7 $ CAD/mois)</span>
                    </>
                  ) : (
                    <>
                      <HardDrive className="w-4 h-4 text-[var(--blue)] shrink-0" />
                      <span>Hors-ligne &amp; sauvegardes</span>
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAssistantOpen(false);
                    setOfflineModalOpen(false);
                    setBudgetModalOpen(false);
                  }}
                  aria-label="Fermer le tiroir"
                  className="w-8 h-8 rounded-full text-[var(--tx-3)] hover:text-[var(--tx)] hover:bg-[var(--surface-elevated)] inline-flex items-center justify-center g-tap g-focus shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0 p-4 overflow-y-auto panel-scroll flex flex-col">
                {activeRightDrawer === 'assistant' ? (
                  <ConciergePanel
                    tripContextSummary={tripContextSummary}
                    tripCurrency={activeTrip?.budgetCurrency || 'CAD'}
                    tripDestination={activeTrip?.destination}
                    tripStartDate={activeTrip?.startDate}
                    tripEndDate={activeTrip?.endDate}
                    weatherContext={weatherContext}
                    mapCenter={mapCenter}
                    departureOrigin={departureOrigin}
                    gpsLoading={gpsLoading}
                    onChangeDepartureOrigin={handleChangeDepartureOrigin}
                    onLocateDepartureGps={() => handleLocateDepartureGps(false)}
                    showDepartureBar
                    externalRequest={externalAiReq}
                    onClearExternalRequest={() => setExternalAiReq(null)}
                    messages={aiMessages}
                    onMessagesChange={setAiMessages}
                    activeAgent={aiAgentRole}
                    onActiveAgentChange={setAiAgentRole}
                    hideTitle
                    onBusyChange={setAiBusy}
                    onBeforeAutoApply={handleBeforeAiAutoApply}
                    canUndo={aiHistory.length > 0}
                    onUndoLastAiChange={handleUndoLastAiChange}
                    onChooseTripOption={handleChooseTripOption}
                    onExecuteAction={handleExecuteAgentAction}
                    onOpenPlan={() => {
                      setAssistantOpen(false);
                      setActiveSpace('ai_studio');
                      setStudioView('overview');
                      setTripSectionTab('plan');
                      setDrawerOpen(true);
                    }}
                    onOpenBudget={() => {
                      setAssistantOpen(false);
                      setActiveSpace('ai_studio');
                      setStudioView('overview');
                      setTripSectionTab('budget');
                      setDrawerOpen(true);
                    }}
                    onFitTripOnMap={() => {
                      setAssistantOpen(false);
                      handleFitTripOnMap();
                    }}
                    onSyncCalendar={handleSyncCalendarItinerary}
                  />
                ) : activeRightDrawer === 'budget' ? (
                  <BudgetGuardPanel />
                ) : (
                  <OfflinePackPanel
                    activeTrip={activeTrip}
                    packs={offlinePacks}
                    onCacheActiveTrip={handleCacheActiveTrip}
                    onDeletePack={handleDeleteOfflinePack}
                    onExportBackup={handleExportBackup}
                    onImportBackup={handleImportBackup}
                  />
                )}
              </div>
            </aside>
          </div>
        )}

        {/* Mobile Bottom Sheet (< 760px): max-h-[88dvh], 36x4px grab handle, rounded-t-[28px] */}
        {!isDesktopViewport && (mobileSheetOpen || activeRightDrawer) && (
          <div
            className="min-[760px]:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] flex flex-col justify-end g-backdrop-in"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setMobileSheetOpen(false);
                setAssistantOpen(false);
                setOfflineModalOpen(false);
                setBudgetModalOpen(false);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              data-testid="mobile-bottom-sheet"
              className="w-full max-h-[88dvh] bg-[var(--bg)] border-t border-[var(--divider)] rounded-t-[20px] shadow-[var(--shadow)] flex flex-col overflow-hidden pb-[calc(68px+env(safe-area-inset-bottom))] g-sheet-anim"
            >
              <div className="pt-2.5 pb-1 flex justify-center shrink-0 bg-[var(--surface)]">
                <span className="w-9 h-1 rounded-full bg-[var(--border-hi)]" />
              </div>
              {activeSpace === 'ai_studio' && !activeRightDrawer ? (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{studioAiNode}</div>
              ) : (
                <>
                  <div className="px-4 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
                    <span className="font-head text-[15px] font-bold text-[var(--tx)] flex items-center gap-2 truncate">
                      {activeRightDrawer === 'assistant' ? (
                        <>
                          <SpectralSparkleIcon className="w-4 h-4" />
                          Assistant IA Viamap
                        </>
                      ) : activeRightDrawer === 'budget' ? (
                        <>
                          <ShieldCheck className="w-4 h-4 text-[var(--green)]" />
                          Budget API ≤ 7 $ CAD/mois
                        </>
                      ) : activeRightDrawer === 'offline' ? (
                        <>
                          <HardDrive className="w-4 h-4 text-[var(--blue)]" />
                          Hors-ligne
                        </>
                      ) : activeSpace === 'explore' ? (
                        'Itinéraires & Takeout GPS'
                      ) : (
                        'Résumé Voyage'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheetOpen(false);
                        setAssistantOpen(false);
                        setOfflineModalOpen(false);
                        setBudgetModalOpen(false);
                      }}
                      className="inline-flex items-center gap-1 h-8 px-3 bg-[var(--surface-2)] text-[var(--tx)] text-[12px] font-medium rounded-full g-tap shrink-0"
                    >
                      <MapIcon className="w-3.5 h-3.5" />
                      Carte
                    </button>
                  </div>
                  {activeRightDrawer === 'assistant' ? (
                    <div className="flex-1 min-h-0 p-4 overflow-hidden flex flex-col">
                      <ConciergePanel
                        tripContextSummary={tripContextSummary}
                        tripCurrency={activeTrip?.budgetCurrency || 'CAD'}
                        tripDestination={activeTrip?.destination}
                        tripStartDate={activeTrip?.startDate}
                        tripEndDate={activeTrip?.endDate}
                        weatherContext={weatherContext}
                        mapCenter={mapCenter}
                        departureOrigin={departureOrigin}
                        gpsLoading={gpsLoading}
                        onChangeDepartureOrigin={handleChangeDepartureOrigin}
                        onLocateDepartureGps={() => handleLocateDepartureGps(false)}
                        showDepartureBar
                        externalRequest={externalAiReq}
                        onClearExternalRequest={() => setExternalAiReq(null)}
                        messages={aiMessages}
                        onMessagesChange={setAiMessages}
                        activeAgent={aiAgentRole}
                        onActiveAgentChange={setAiAgentRole}
                        hideTitle
                        onBusyChange={setAiBusy}
                        onBeforeAutoApply={handleBeforeAiAutoApply}
                        canUndo={aiHistory.length > 0}
                        onUndoLastAiChange={handleUndoLastAiChange}
                        onChooseTripOption={handleChooseTripOption}
                        onExecuteAction={handleExecuteAgentAction}
                        onOpenPlan={() => {
                          setAssistantOpen(false);
                          setActiveSpace('ai_studio');
                          setStudioView('overview');
                          setTripSectionTab('plan');
                          setMobileSheetOpen(true);
                        }}
                        onOpenBudget={() => {
                          setAssistantOpen(false);
                          setActiveSpace('ai_studio');
                          setStudioView('overview');
                          setTripSectionTab('budget');
                          setMobileSheetOpen(true);
                        }}
                        onFitTripOnMap={() => {
                          setAssistantOpen(false);
                          setMobileSheetOpen(false);
                          handleFitTripOnMap();
                        }}
                        onSyncCalendar={handleSyncCalendarItinerary}
                      />
                    </div>
                  ) : activeRightDrawer === 'budget' ? (
                    <div className="flex-1 overflow-y-auto panel-scroll p-4">
                      <BudgetGuardPanel />
                    </div>
                  ) : activeRightDrawer === 'offline' ? (
                    <div className="flex-1 overflow-y-auto panel-scroll p-4">
                      <OfflinePackPanel
                        activeTrip={activeTrip}
                        packs={offlinePacks}
                        onCacheActiveTrip={handleCacheActiveTrip}
                        onDeletePack={handleDeleteOfflinePack}
                        onExportBackup={handleExportBackup}
                        onImportBackup={handleImportBackup}
                      />
                    </div>
                  ) : (
                    drawerContent
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Fixed Mobile Bottom Bar (< 760px): 2 crisp tabs (Studio IA / Trajets) — Voyage lives inside Studio IA -> Vue complète */}
        <nav
          aria-label="Navigation mobile"
          data-testid="mobile-bottom-bar"
          className="min-[760px]:hidden fixed bottom-0 inset-x-0 bg-[var(--surface)] border-t border-[var(--border)] grid grid-cols-2 z-50 px-1.5"
          style={{
            height: 'calc(68px + env(safe-area-inset-bottom))',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <button
            type="button"
            data-testid="mobile-nav-studio-ai"
            onClick={() => {
              if (activeSpace === 'ai_studio' && mobileSheetOpen && !activeRightDrawer) {
                setMobileSheetOpen(false);
              } else {
                openSpace('ai_studio', true);
              }
            }}
            className="min-h-[56px] flex flex-col items-center justify-center gap-1 g-tap g-focus"
          >
            <span
              className={`px-3.5 py-1 rounded-full flex items-center justify-center transition-colors ${
                activeSpace === 'ai_studio' && mobileSheetOpen && !activeRightDrawer
                  ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                  : 'text-[var(--tx-2)]'
              }`}
            >
              <SpectralSparkleIcon className="w-4 h-4" />
            </span>
            <span
              className={`text-[10.5px] font-semibold leading-none whitespace-nowrap ${
                activeSpace === 'ai_studio' && mobileSheetOpen && !activeRightDrawer
                  ? 'text-[var(--blue)]'
                  : 'text-[var(--tx-2)]'
              }`}
            >
              Studio IA
            </span>
          </button>

          <button
            type="button"
            data-testid="mobile-nav-explore"
            onClick={() => {
              if (activeSpace === 'explore' && mobileSheetOpen && !activeRightDrawer) {
                setMobileSheetOpen(false);
              } else {
                openSpace('explore', true);
              }
            }}
            className="min-h-[56px] flex flex-col items-center justify-center gap-1 g-tap g-focus"
          >
            <span
              className={`px-3.5 py-1 rounded-full flex items-center justify-center transition-colors ${
                activeSpace === 'explore' && mobileSheetOpen && !activeRightDrawer
                  ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                  : 'text-[var(--tx-2)]'
              }`}
            >
              <Navigation className="w-4 h-4" />
            </span>
            <span
              className={`text-[10.5px] font-medium leading-none whitespace-nowrap ${
                activeSpace === 'explore' && mobileSheetOpen && !activeRightDrawer
                  ? 'text-[var(--blue)]'
                  : 'text-[var(--tx-2)]'
              }`}
            >
              Trajets
            </span>
          </button>
        </nav>

        {/* Centered Non-blocking Toast */}
        {toast && (
          <div
            role="status"
            className="fixed bottom-[82px] min-[760px]:bottom-7 left-1/2 z-50 bg-[var(--surface-3)] text-[var(--tx)] border border-[var(--border-hi)] text-[12px] font-medium px-4 py-2.5 rounded-full shadow-[var(--shadow)] whitespace-nowrap max-w-[90vw] truncate g-toast-in"
          >
            {toast}
          </div>
        )}

        <OfflineIndicator />

        <FlightTransportFinderModal
          open={Boolean(flightFinderContext)}
          context={flightFinderContext}
          onClose={() => setFlightFinderContext(null)}
          onSelectOption={(option, legScope) => void handleApplySelectedFlight(option, legScope)}
        />

        <ConfirmDialog
          open={!!confirmReq}
          title={confirmReq?.title ?? ''}
          description={confirmReq?.description ?? ''}
          details={confirmReq?.details}
          confirmLabel={confirmReq?.confirmLabel}
          tone={confirmReq?.tone}
          busy={confirmBusy}
          onCancel={() => {
            if (!confirmBusy) setConfirmReq(null);
          }}
          onConfirm={() => {
            if (!confirmReq) return;
            setConfirmBusy(true);
            void confirmReq
              .action()
              .finally(() => {
                setConfirmBusy(false);
                setConfirmReq(null);
              });
          }}
        />
      </div>
  );

  if (!MAPS_API_KEY.trim()) {
    return appShell;
  }

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      version="beta"
      libraries={MAPS_LIBRARIES}
      language="fr"
      region="FR"
    >
      {appShell}
    </APIProvider>
  );
}
