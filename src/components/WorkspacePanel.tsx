import React, {useState} from 'react';
import {
  Calendar,
  CheckSquare,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Users,
  Video,
} from 'lucide-react';
import type {
  Expense,
  ExpenseCategory,
  NoteCategory,
  Trip,
  TripNote,
  Waypoint,
} from '../types/travel';
import {
  createCalendarTripEvent,
  createGoogleTask,
  createTripMeetSpace,
  exportBudgetToGoogleSheet,
  exportTripToGoogleDoc,
  getGoogleFormSummary,
  listGoogleChatSpaces,
  listGoogleTasks,
  listTravelContacts,
  listUpcomingCalendarEvents,
  searchTravelDriveFiles,
  searchTravelEmails,
  WorkspaceAuthError,
  type CalendarTravelEvent,
  type ChatSpaceItem,
  type ContactItem,
  type DriveTravelFile,
  type GmailTravelMessage,
  type TaskItem,
} from '../services/workspaceApi';
import {SpectralSparkleIcon, VerifiedCheckIcon} from './GoogleIcons';

export interface ConfirmRequest {
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
  action: () => Promise<void>;
}

export interface ExtractedBooking {
  sourceId: string;
  title: string;
  category: 'flight' | 'lodging' | 'transport' | 'activity' | 'food' | 'other';
  date?: string;
  location?: string;
  confirmationCode?: string;
  amount?: number;
  currency?: string;
}

interface WorkspacePanelProps {
  workspaceToken: string | null;
  isSignedIn: boolean;
  activeTrip: Trip | null;
  waypoints: Waypoint[];
  notes: TripNote[];
  expenses: Expense[];
  onConnectGoogle: () => void;
  onTokenExpired: () => void;
  onRequestConfirm: (req: ConfirmRequest) => void;
  onAddExpense: (data: {
    title: string;
    category: ExpenseCategory;
    amount: number;
    currency: string;
    date: string;
    sourceRef?: string;
  }) => Promise<void>;
  onAddNote: (data: {
    title: string;
    content: string;
    category: NoteCategory;
    tags: string[];
  }) => Promise<void>;
  onImportBookingToPlan?: (booking: ExtractedBooking) => Promise<void>;
  onSyncDetailedCalendar?: () => void;
}

const CHAT_CONSOLE_URL =
  'https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=gen-lang-client-0199744885';

export const WorkspacePanel: React.FC<WorkspacePanelProps> = ({
  workspaceToken,
  isSignedIn,
  activeTrip,
  waypoints,
  notes,
  expenses,
  onConnectGoogle,
  onTokenExpired,
  onRequestConfirm,
  onAddExpense,
  onAddNote,
  onImportBookingToPlan,
  onSyncDetailedCalendar,
}) => {
  const [subTab, setSubTab] = useState<'gmail' | 'drive' | 'calendar'>('gmail');
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [successBanner, setSuccessBanner] = useState<{text: string; url?: string} | null>(null);

  const [gmailQuery, setGmailQuery] = useState('');
  const [emails, setEmails] = useState<GmailTravelMessage[]>([]);
  const [loadingGmail, setLoadingGmail] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [bookings, setBookings] = useState<ExtractedBooking[]>([]);
  const [importedPlanKeys, setImportedPlanKeys] = useState<Record<string, boolean>>({});
  const [importingAll, setImportingAll] = useState(false);

  const [driveFilter, setDriveFilter] = useState<
    'all' | 'docs' | 'sheets' | 'slides' | 'forms' | 'pdf'
  >('all');
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveTravelFile[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [formIdInput, setFormIdInput] = useState('');
  const [formSummary, setFormSummary] = useState<{
    title: string;
    questionCount: number;
    responseCount: number;
  } | null>(null);
  const [loadingForm, setLoadingForm] = useState(false);

  const [events, setEvents] = useState<CalendarTravelEvent[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [chatSpaces, setChatSpaces] = useState<ChatSpaceItem[]>([]);
  const [chatConfigHint, setChatConfigHint] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [loadingAgenda, setLoadingAgenda] = useState(false);
  const [meetLink, setMeetLink] = useState<string | null>(null);

  const handleWsError = (err: unknown) => {
    if (err instanceof WorkspaceAuthError && err.status === 401) {
      setAuthExpired(true);
      onTokenExpired();
      setError('Session Workspace expirée. Reconnectez-vous.');
      return;
    }
    setError(err instanceof Error ? err.message : 'Erreur Google Workspace.');
  };

  if (!workspaceToken) {
    return (
      <div className="space-y-4 min-w-0">
        <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-5 space-y-3.5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-[var(--blue-bg)] text-[var(--blue)] flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-head text-[15px] font-bold text-[var(--tx)]">
                Google Workspace
              </h2>
              <p className="text-[12px] text-[var(--tx-3)]">
                {isSignedIn
                  ? 'Activez la session OAuth pour synchroniser vos services.'
                  : 'Connectez Google pour retrouver billets, factures et agenda.'}
              </p>
            </div>
          </div>

          <ul className="text-[12px] text-[var(--tx-2)] space-y-1.5 bg-[var(--surface)] border border-[var(--border)] rounded-[12px] p-3">
            <li>• Gmail : billets, confirmations &amp; factures</li>
            <li>• Drive, Docs, Sheets, Slides &amp; Forms</li>
            <li>• Calendar, Tasks, Meet, Contacts &amp; Chat</li>
          </ul>

          <button
            type="button"
            onClick={onConnectGoogle}
            className="w-full h-10 px-4 bg-[var(--blue-solid)] text-[var(--on-blue)] text-[13px] font-semibold rounded-full g-tap g-focus"
          >
            {isSignedIn ? 'Activer Google Workspace' : 'Se connecter avec Google'}
          </button>
        </div>

        <details className="tech-details">
          <summary>Notes &amp; compatibilité Google Keep</summary>
          <p className="mt-2 text-[12px] text-[var(--tx-2)] leading-relaxed">
            L&apos;API Google Keep est réservée aux comptes Entreprise. Vos notes Viamap se
            synchronisent en temps réel et s&apos;exportent vers Google Docs ou Tasks.
          </p>
        </details>
      </div>
    );
  }

  const handleLoadGmail = async () => {
    setError(null);
    setAuthExpired(false);
    setLoadingGmail(true);
    try {
      const results = await searchTravelEmails(workspaceToken, gmailQuery);
      setEmails(results);
    } catch (err) {
      handleWsError(err);
    } finally {
      setLoadingGmail(false);
    }
  };

  const handleExtractBookings = async () => {
    if (emails.length === 0) return;
    setError(null);
    setExtracting(true);
    try {
      const res = await fetch('/api/ai/extract-confirmations', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({snippets: emails}),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Échec de l'extraction IA.");
        return;
      }
      setBookings(data.bookings ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      setExtracting(false);
    }
  };

  const handleLoadDrive = async (filter = driveFilter) => {
    setError(null);
    setAuthExpired(false);
    setLoadingDrive(true);
    try {
      const files = await searchTravelDriveFiles(workspaceToken, filter, driveQuery);
      setDriveFiles(files);
    } catch (err) {
      handleWsError(err);
    } finally {
      setLoadingDrive(false);
    }
  };

  const handleInspectForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formIdInput.trim()) return;
    setError(null);
    setLoadingForm(true);
    try {
      const summary = await getGoogleFormSummary(workspaceToken, formIdInput.trim());
      setFormSummary(summary);
    } catch (err) {
      handleWsError(err);
    } finally {
      setLoadingForm(false);
    }
  };

  const handleExportDoc = () => {
    if (!activeTrip) {
      setError('Sélectionnez un voyage avant de lancer un export Docs.');
      return;
    }
    const title = `Viamap — ${activeTrip.title} (${activeTrip.destination})`;
    const bodyLines = [
      `${activeTrip.title}`,
      `Destination : ${activeTrip.destination}`,
      `Dates : ${activeTrip.startDate} → ${activeTrip.endDate}`,
      `Budget cible : ${activeTrip.budgetTarget} ${activeTrip.budgetCurrency}`,
      '',
      '=== ÉTAPES ===',
      ...(waypoints.length
        ? waypoints.map((w) => `- Jour ${w.dayNumber} : ${w.name} (${w.travelMode}) ${w.notes || ''}`)
        : ['Aucune étape enregistrée.']),
      '',
      '=== NOTES ===',
      ...(notes.length
        ? notes.map((n) => `\n## ${n.title}\n${n.content}`)
        : ['Aucune note enregistrée.']),
    ].join('\n');

    onRequestConfirm({
      title: 'Créer un Google Doc ?',
      description: 'Crée un document Google Docs avec votre itinéraire et vos notes.',
      details: [`Titre : ${title}`, `Étapes : ${waypoints.length}`, `Notes : ${notes.length}`],
      confirmLabel: 'Exporter Docs',
      action: async () => {
        try {
          const doc = await exportTripToGoogleDoc(workspaceToken, title, bodyLines);
          setSuccessBanner({text: 'Exporté vers Google Docs.', url: doc.url});
        } catch (err) {
          handleWsError(err);
        }
      },
    });
  };

  const handleExportSheet = () => {
    if (!activeTrip) {
      setError('Sélectionnez un voyage avant de lancer un export Sheets.');
      return;
    }
    const title = `Viamap Budget — ${activeTrip.title}`;
    const rows: string[][] = [
      ['Date', 'Libellé', 'Catégorie', 'Montant', 'Devise', 'Référence'],
      ...expenses.map((ex) => [
        ex.date,
        ex.title,
        ex.category,
        String(ex.amount),
        ex.currency,
        ex.sourceRef || '',
      ]),
    ];

    onRequestConfirm({
      title: 'Créer un Google Sheet ?',
      description: 'Crée une feuille budgétaire dans votre Drive.',
      details: [`Feuille : ${title}`, `Dépenses : ${expenses.length}`],
      confirmLabel: 'Exporter Sheets',
      action: async () => {
        try {
          const sheet = await exportBudgetToGoogleSheet(workspaceToken, title, rows);
          setSuccessBanner({text: 'Budget exporté vers Sheets.', url: sheet.url});
        } catch (err) {
          handleWsError(err);
        }
      },
    });
  };

  const handleLoadAgendaSuite = async () => {
    setError(null);
    setChatConfigHint(null);
    setAuthExpired(false);
    setLoadingAgenda(true);
    try {
      const [cal, tsk, cts] = await Promise.all([
        listUpcomingCalendarEvents(workspaceToken).catch(() => []),
        listGoogleTasks(workspaceToken).catch(() => []),
        listTravelContacts(workspaceToken).catch(() => []),
      ]);
      setEvents(cal);
      setTasks(tsk);
      setContacts(cts);

      try {
        const spaces = await listGoogleChatSpaces(workspaceToken);
        setChatSpaces(spaces);
      } catch (chatErr) {
        if (
          chatErr instanceof WorkspaceAuthError &&
          (chatErr.status === 404 || chatErr.status === 403)
        ) {
          setChatConfigHint(
            'Google Chat requiert un compte Workspace professionnel configuré dans Cloud Console.',
          );
        }
      }
    } catch (err) {
      handleWsError(err);
    } finally {
      setLoadingAgenda(false);
    }
  };

  const handleSyncCalendar = () => {
    if (!activeTrip) {
      setError('Sélectionnez un voyage pour synchroniser Calendar.');
      return;
    }
    onRequestConfirm({
      title: 'Ajouter à Google Calendar ?',
      description: 'Crée un événement couvrant les dates de votre séjour.',
      details: [
        `Événement : ${activeTrip.title}`,
        `Lieu : ${activeTrip.destination}`,
        `Dates : ${activeTrip.startDate} → ${activeTrip.endDate}`,
      ],
      confirmLabel: 'Ajouter',
      action: async () => {
        try {
          const created = await createCalendarTripEvent(workspaceToken, {
            summary: `Voyage : ${activeTrip.title}`,
            location: activeTrip.destination,
            startDate: activeTrip.startDate,
            endDate: activeTrip.endDate,
            description: `Viamap (${waypoints.length} étapes, budget ${activeTrip.budgetTarget} ${activeTrip.budgetCurrency}).`,
          });
          setEvents((prev) => [created, ...prev]);
          setSuccessBanner({text: 'Ajouté à Google Calendar.', url: created.htmlLink});
        } catch (err) {
          handleWsError(err);
        }
      },
    });
  };

  const handleAddGoogleTask = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTaskTitle.trim();
    if (!clean) return;
    onRequestConfirm({
      title: 'Ajouter à Google Tasks ?',
      description: 'Ajoute cette tâche à votre liste par défaut.',
      details: [`Tâche : ${clean}`],
      confirmLabel: 'Ajouter',
      action: async () => {
        try {
          const created = await createGoogleTask(
            workspaceToken,
            clean,
            activeTrip ? `Voyage Viamap : ${activeTrip.title}` : undefined,
          );
          setTasks((prev) => [created, ...prev]);
          setNewTaskTitle('');
          setSuccessBanner({text: 'Tâche ajoutée à Google Tasks.'});
        } catch (err) {
          handleWsError(err);
        }
      },
    });
  };

  const handleCreateMeet = () => {
    onRequestConfirm({
      title: 'Créer un salon Google Meet ?',
      description: 'Génère un lien de visio pour préparer le séjour en groupe.',
      details: [activeTrip ? `Séjour : ${activeTrip.title}` : 'Réunion Viamap'],
      confirmLabel: 'Créer Meet',
      action: async () => {
        try {
          const space = await createTripMeetSpace(workspaceToken);
          setMeetLink(space.meetingUri);
          setSuccessBanner({text: 'Salon Google Meet prêt.', url: space.meetingUri});
        } catch (err) {
          handleWsError(err);
        }
      },
    });
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="grid grid-cols-3 gap-1 bg-[var(--surface-2)] border border-[var(--border)] p-1 rounded-[16px]">
        <button
          type="button"
          onClick={() => setSubTab('gmail')}
          className={`px-2 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap g-tap ${
            subTab === 'gmail'
              ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
              : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
          }`}
        >
          Gmail
        </button>
        <button
          type="button"
          onClick={() => setSubTab('drive')}
          className={`px-2 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap g-tap ${
            subTab === 'drive'
              ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
              : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
          }`}
        >
          Drive &amp; Docs
        </button>
        <button
          type="button"
          onClick={() => setSubTab('calendar')}
          className={`px-2 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap g-tap ${
            subTab === 'calendar'
              ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
              : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
          }`}
        >
          Agenda
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-[var(--red-bg)] border border-[var(--border)] rounded-[12px] text-[13px] text-[var(--red)] space-y-2"
        >
          <p>{error}</p>
          {authExpired && (
            <button
              type="button"
              onClick={onConnectGoogle}
              className="h-8 px-3 bg-[var(--red)] text-[#0F1012] text-[12px] font-semibold rounded-full g-tap"
            >
              Reconnecter Workspace
            </button>
          )}
        </div>
      )}

      {successBanner && (
        <div className="p-3 bg-[var(--green-bg)] border border-[var(--border)] rounded-[12px] text-[13px] text-[var(--green)] flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <VerifiedCheckIcon tone="green" className="w-4 h-4" />
            <span className="truncate">{successBanner.text}</span>
          </span>
          {successBanner.url && (
            <a
              href={successBanner.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold hover:underline shrink-0"
            >
              Ouvrir
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {subTab === 'gmail' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Recherche Gmail voyage"
              value={gmailQuery}
              onChange={(e) => setGmailQuery(e.target.value)}
              placeholder="Air France, SNCF, Booking..."
              className="flex-1 min-w-0 px-3 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] g-input"
            />
            <button
              type="button"
              onClick={() => void handleLoadGmail()}
              disabled={loadingGmail}
              className="h-9 px-3.5 bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold rounded-full inline-flex items-center gap-1 shrink-0 g-tap"
            >
              {loadingGmail ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              Scanner
            </button>
          </div>

          {emails.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExtractBookings()}
              disabled={extracting}
              className="w-full h-9 px-3 bg-[var(--surface-2)] border border-[var(--border-hi)] hover:bg-[var(--surface-3)] text-[var(--tx)] text-[12px] font-semibold rounded-full inline-flex items-center justify-center gap-1.5 g-tap"
            >
              {extracting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--blue)]" />
              ) : (
                <SpectralSparkleIcon className="w-3.5 h-3.5" />
              )}
              Extraire réservations &amp; factures
            </button>
          )}

          {bookings.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-medium text-[var(--tx-3)] tabular-nums">
                  Réservations extraites ({bookings.length})
                </p>
                {onImportBookingToPlan && (
                  <button
                    type="button"
                    disabled={importingAll}
                    onClick={() => {
                      setImportingAll(true);
                      void (async () => {
                        try {
                          for (let i = 0; i < bookings.length; i++) {
                            const b = bookings[i];
                            const key = `${b.sourceId}-${i}`;
                            if (!importedPlanKeys[key]) {
                              await onImportBookingToPlan(b);
                              setImportedPlanKeys((prev) => ({...prev, [key]: true}));
                            }
                            if (typeof b.amount === 'number' && b.amount > 0) {
                              await onAddExpense({
                                title: b.title,
                                category: b.category,
                                amount: b.amount,
                                currency: b.currency || activeTrip?.budgetCurrency || 'CAD',
                                date: b.date || new Date().toISOString().slice(0, 10),
                                sourceRef: b.confirmationCode || `gmail:${b.sourceId}`,
                              });
                            }
                          }
                          setSuccessBanner({
                            text: `${bookings.length} billets importés dans Planning & Budget.`,
                          });
                        } finally {
                          setImportingAll(false);
                        }
                      })();
                    }}
                    className="h-7 px-2.5 text-[11px] font-semibold rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] inline-flex items-center gap-1 g-tap disabled:opacity-50 whitespace-nowrap"
                  >
                    {importingAll ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Plus className="w-3 h-3" />
                    )}
                    Tout importer
                  </button>
                )}
              </div>
              {bookings.map((b, idx) => {
                const planKey = `${b.sourceId}-${idx}`;
                const planAdded = !!importedPlanKeys[planKey];
                return (
                  <div
                    key={planKey}
                    className="bg-[var(--blue-bg)] border border-[var(--blue)]/30 rounded-[16px] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-[var(--tx)] line-clamp-2">
                          {b.title}
                        </p>
                        <p className="text-[11px] text-[var(--tx-2)] tabular-nums mt-0.5">
                          {b.category}
                          {b.date ? ` · ${b.date}` : ''}
                          {b.confirmationCode ? ` · Réf ${b.confirmationCode}` : ''}
                        </p>
                      </div>
                      {typeof b.amount === 'number' && b.amount > 0 && (
                        <span className="text-[13px] font-bold text-[var(--tx)] shrink-0 tabular-nums">
                          {b.amount} {b.currency || 'CAD'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {onImportBookingToPlan && (
                        <button
                          type="button"
                          onClick={() =>
                            void onImportBookingToPlan(b).then(() =>
                              setImportedPlanKeys((prev) => ({...prev, [planKey]: true})),
                            )
                          }
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-full inline-flex items-center gap-1 g-tap ${
                            planAdded
                              ? 'bg-[var(--green-bg)] text-[var(--green)]'
                              : 'bg-[var(--blue-solid)] text-[var(--on-blue)]'
                          }`}
                        >
                          {planAdded ? (
                            <VerifiedCheckIcon tone="green" className="w-3 h-3" />
                          ) : (
                            <Calendar className="w-3 h-3" />
                          )}
                          {planAdded ? 'Dans le planning' : '+ Planning'}
                        </button>
                      )}
                      {typeof b.amount === 'number' && b.amount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void onAddExpense({
                              title: b.title,
                              category: b.category,
                              amount: b.amount!,
                              currency: b.currency || activeTrip?.budgetCurrency || 'CAD',
                              date: b.date || new Date().toISOString().slice(0, 10),
                              sourceRef: b.confirmationCode || `gmail:${b.sourceId}`,
                            })
                          }
                          className="px-2.5 py-1 text-[11px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--blue)] rounded-full inline-flex items-center gap-1 g-tap"
                        >
                          <Plus className="w-3 h-3" />
                          Budget
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void onAddNote({
                            title: `Confirmation : ${b.title}`,
                            content: [
                              b.date ? `Date : ${b.date}` : '',
                              b.location ? `Lieu : ${b.location}` : '',
                              b.confirmationCode ? `Référence : ${b.confirmationCode}` : '',
                              typeof b.amount === 'number'
                                ? `Montant : ${b.amount} ${b.currency || 'CAD'}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join('\n'),
                            category: 'booking',
                            tags: ['gmail', b.category],
                          })
                        }
                        className="px-2.5 py-1 text-[11px] font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--tx)] rounded-full inline-flex items-center gap-1 g-tap"
                      >
                        <Plus className="w-3 h-3" />
                        Note
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {emails.length > 0 ? (
            <ul className="space-y-2">
              {emails.map((m) => (
                <li
                  key={m.id}
                  className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[16px] p-3 space-y-1"
                >
                  <p className="text-[13px] font-semibold text-[var(--tx)] line-clamp-2">
                    {m.subject}
                  </p>
                  <p className="text-[11px] text-[var(--tx-3)] truncate tabular-nums">
                    {m.from} · {m.date}
                  </p>
                  <p className="text-[12px] text-[var(--tx-2)] line-clamp-2">{m.snippet}</p>
                </li>
              ))}
            </ul>
          ) : (
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 text-center text-[13px] text-[var(--tx-3)]">
              Lancez <strong className="text-[var(--tx)]">Scanner</strong> pour retrouver vos
              billets d&apos;avion, hôtels, trains et factures.
            </div>
          )}
        </div>
      )}

      {subTab === 'drive' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 safe-grid">
            <button
              type="button"
              onClick={handleExportDoc}
              className="h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium text-[var(--tx)] rounded-full g-tap"
            >
              <FileText className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
              Export Doc
            </button>
            <button
              type="button"
              onClick={handleExportSheet}
              className="h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium text-[var(--tx)] rounded-full g-tap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
              Export Sheet
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(['all', 'docs', 'sheets', 'slides', 'forms', 'pdf'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    setDriveFilter(f);
                    void handleLoadDrive(f);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-full border g-tap ${
                    driveFilter === f
                      ? 'bg-[var(--blue-bg)] text-[var(--blue)] border-[var(--blue)]/40'
                      : 'bg-[var(--surface-2)] text-[var(--tx-2)] border-[var(--border)] hover:text-[var(--tx)]'
                  }`}
                >
                  {f === 'all' ? 'Tous' : f.toUpperCase()}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                aria-label="Filtrer les fichiers Drive"
                value={driveQuery}
                onChange={(e) => setDriveQuery(e.target.value)}
                placeholder="Facture, billet, itinéraire..."
                className="flex-1 min-w-0 px-3 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] g-input"
              />
              <button
                type="button"
                onClick={() => void handleLoadDrive()}
                disabled={loadingDrive}
                className="h-9 px-3.5 bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold rounded-full inline-flex items-center gap-1 shrink-0 g-tap"
              >
                {loadingDrive ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5" />
                )}
                Lister
              </button>
            </div>

            {driveFiles.length > 0 && (
              <ul className="space-y-1.5 max-h-52 overflow-y-auto panel-scroll">
                {driveFiles.map((file) => (
                  <li
                    key={file.id}
                    className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--tx)] truncate">
                        {file.name}
                      </p>
                      <p className="text-[11px] text-[var(--tx-3)] tabular-nums">
                        {file.modifiedTime
                          ? new Date(file.modifiedTime).toLocaleDateString('fr-FR')
                          : ''}
                      </p>
                    </div>
                    {file.webViewLink && (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--blue)] shrink-0"
                        aria-label={`Ouvrir ${file.name}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form
            onSubmit={handleInspectForm}
            className="pt-3 border-t border-[var(--border)] space-y-2"
          >
            <p className="text-[12px] font-medium text-[var(--tx-3)]">
              Google Forms · Sondage groupe
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                aria-label="ID Google Form"
                value={formIdInput}
                onChange={(e) => setFormIdInput(e.target.value)}
                placeholder="ID du Google Form..."
                className="flex-1 min-w-0 px-3 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] g-input"
              />
              <button
                type="submit"
                disabled={loadingForm || !formIdInput.trim()}
                className="h-9 px-3.5 bg-[var(--surface-2)] border border-[var(--border-hi)] text-[var(--tx)] text-[12px] font-semibold rounded-full shrink-0 g-tap"
              >
                {loadingForm ? '...' : 'Lire'}
              </button>
            </div>
            {formSummary && (
              <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-2.5 text-[12px] text-[var(--tx-2)] tabular-nums">
                <strong className="text-[var(--tx)]">{formSummary.title}</strong> —{' '}
                {formSummary.questionCount} questions · {formSummary.responseCount} réponses
              </div>
            )}
          </form>
        </div>
      )}

      {subTab === 'calendar' && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => void handleLoadAgendaSuite()}
            disabled={loadingAgenda}
            className="w-full h-9 px-3 bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold rounded-full inline-flex items-center justify-center gap-1.5 g-tap"
          >
            {loadingAgenda ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Synchroniser Calendar, Tasks &amp; Contacts
          </button>

          <div className="grid grid-cols-2 gap-2 safe-grid">
            <button
              type="button"
              onClick={handleSyncCalendar}
              className="h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium text-[var(--tx)] rounded-full g-tap"
            >
              <Calendar className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
              Séjour global
            </button>
            <button
              type="button"
              onClick={handleCreateMeet}
              className="h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium text-[var(--tx)] rounded-full g-tap"
            >
              <Video className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
              Google Meet
            </button>
          </div>

          {onSyncDetailedCalendar && activeTrip && waypoints.length > 0 && (
            <button
              type="button"
              onClick={onSyncDetailedCalendar}
              className="w-full h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--blue-bg)] border border-[var(--blue)]/30 text-[12px] font-semibold text-[var(--blue)] rounded-full g-tap tabular-nums"
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              Sync programme détaillé ({waypoints.length} étapes)
            </button>
          )}

          {meetLink && (
            <div className="bg-[var(--green-bg)] border border-[var(--border)] rounded-[12px] p-3 flex items-center justify-between gap-2 text-[12px]">
              <span className="truncate text-[var(--tx)]">{meetLink}</span>
              <a
                href={meetLink}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--green)] font-semibold hover:underline shrink-0"
              >
                Rejoindre
              </a>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[12px] font-medium text-[var(--tx-3)] flex items-center gap-1.5 tabular-nums">
              <CheckSquare className="w-3.5 h-3.5 text-[var(--blue)]" />
              Google Tasks ({tasks.length})
            </p>
            <form onSubmit={handleAddGoogleTask} className="flex items-center gap-2">
              <input
                type="text"
                aria-label="Nouvelle tâche"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Ex: Carte topo hors-ligne..."
                className="flex-1 min-w-0 px-3 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] g-input"
              />
              <button
                type="submit"
                disabled={!newTaskTitle.trim()}
                className="h-9 px-3.5 bg-[var(--surface-2)] border border-[var(--border-hi)] text-[var(--tx)] text-[12px] font-semibold rounded-full shrink-0 g-tap"
              >
                Ajouter
              </button>
            </form>
            {tasks.length > 0 && (
              <ul className="space-y-1 max-h-32 overflow-y-auto panel-scroll">
                {tasks.slice(0, 8).map((t) => (
                  <li
                    key={t.id}
                    className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] px-3 py-1.5 text-[12px] text-[var(--tx-2)] truncate"
                  >
                    {t.status === 'completed' ? '✓ ' : '○ '}
                    {t.title}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {events.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-[var(--tx-3)] tabular-nums">
                Prochains événements ({events.length})
              </p>
              <ul className="space-y-1 max-h-36 overflow-y-auto panel-scroll">
                {events.slice(0, 6).map((ev) => (
                  <li
                    key={ev.id}
                    className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] px-3 py-2 text-[12px]"
                  >
                    <p className="font-medium text-[var(--tx)] truncate">{ev.summary}</p>
                    <p className="text-[11px] text-[var(--tx-3)] tabular-nums">{ev.start}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {contacts.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-[var(--tx-3)] flex items-center gap-1.5 tabular-nums">
                <Users className="w-3.5 h-3.5" />
                Contacts ({contacts.length})
              </p>
              <ul className="space-y-1 max-h-28 overflow-y-auto panel-scroll">
                {contacts.slice(0, 6).map((c) => (
                  <li
                    key={c.resourceName}
                    className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] px-3 py-1.5 text-[12px] flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-[var(--tx)] truncate">{c.name}</span>
                    <span className="text-[11px] text-[var(--tx-3)] truncate">
                      {c.email || c.phone || ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border)] space-y-1.5">
            <p className="text-[12px] font-medium text-[var(--tx-3)] flex items-center gap-1.5 tabular-nums">
              <MessageSquare className="w-3.5 h-3.5" />
              Google Chat ({chatSpaces.length})
            </p>
            {chatConfigHint ? (
              <div className="bg-[var(--amber-bg)] border border-[var(--border)] rounded-[12px] p-2.5 text-[12px] text-[var(--amber)] space-y-1">
                <p>{chatConfigHint}</p>
                <a
                  href={CHAT_CONSOLE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline"
                >
                  Configurer Chat
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ) : chatSpaces.length > 0 ? (
              <ul className="space-y-1">
                {chatSpaces.map((sp) => (
                  <li
                    key={sp.name}
                    className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] px-3 py-1.5 text-[12px] text-[var(--tx-2)] truncate"
                  >
                    {sp.displayName || sp.name}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-[var(--tx-3)]">
                Synchronisez ci-dessus pour lister vos espaces Chat.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
