import React, {useEffect, useRef, useState} from 'react';
import ReactMarkdown from 'react-markdown';
import {
  BookOpen,
  ExternalLink,
  FileText,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type {CitationLink, NoteCategory, SemanticMatch, TripNote, Waypoint} from '../types/travel';
import {SpectralSparkleIcon, VerifiedCheckIcon} from './GoogleIcons';

interface NotesResearchPanelProps {
  tripTitle: string;
  tripDestination: string;
  notes: TripNote[];
  waypoints: Waypoint[];
  aiManagedOnly?: boolean;
  onAskAi?: (prompt: string) => void;
  onCreateNote: (data: {
    title: string;
    content: string;
    category: NoteCategory;
    tags: string[];
  }) => Promise<void>;
  onUpdateNote: (
    noteId: string,
    data: Pick<TripNote, 'title' | 'content' | 'category' | 'tags'>,
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
}

export const NotesResearchPanel: React.FC<NotesResearchPanelProps> = ({
  tripTitle,
  tripDestination,
  notes,
  waypoints,
  aiManagedOnly = false,
  onAskAi,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [subTab, setSubTab] = useState<'notes' | 'research' | 'semantic'>('notes');

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftCategory, setDraftCategory] = useState<NoteCategory>('note');
  const [draftTags, setDraftTags] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [researchTopic, setResearchTopic] = useState('');
  const [researchStyle, setResearchStyle] = useState('Randonnée & transports locaux');
  const [researchId, setResearchId] = useState<string | null>(null);
  const [researchStatus, setResearchStatus] = useState<string | null>(null);
  const [researchThoughts, setResearchThoughts] = useState<string[]>([]);
  const [researchQueries, setResearchQueries] = useState<string[]>([]);
  const [researchCitations, setResearchCitations] = useState<CitationLink[]>([]);
  const [researchReport, setResearchReport] = useState('');
  const [researchError, setResearchError] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticMatches, setSemanticMatches] = useState<SemanticMatch[]>([]);
  const [semanticError, setSemanticError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, []);

  const openNote = (note: TripNote) => {
    setSelectedNoteId(note.id);
    setDraftTitle(note.title);
    setDraftContent(note.content);
    setDraftCategory(note.category);
    setDraftTags((note.tags ?? []).join(', '));
  };

  const startNewNote = () => {
    setSelectedNoteId(null);
    setDraftTitle('');
    setDraftContent('');
    setDraftCategory('note');
    setDraftTags('');
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    setSavingNote(true);
    const parsedTags = draftTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    try {
      if (selectedNoteId) {
        await onUpdateNote(selectedNoteId, {
          title: draftTitle.trim(),
          content: draftContent,
          category: draftCategory,
          tags: parsedTags,
        });
      } else {
        await onCreateNote({
          title: draftTitle.trim(),
          content: draftContent,
          category: draftCategory,
          tags: parsedTags,
        });
        startNewNote();
      }
    } finally {
      setSavingNote(false);
    }
  };

  const pollResearch = async (id: string) => {
    try {
      const res = await fetch(`/api/ai/research/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok) {
        setResearchError(data.error || 'Erreur de suivi.');
        setResearchStatus('failed');
        return;
      }
      setResearchStatus(data.status);
      if (Array.isArray(data.thoughts)) setResearchThoughts(data.thoughts);
      if (Array.isArray(data.searchQueries)) setResearchQueries(data.searchQueries);
      if (Array.isArray(data.citations)) setResearchCitations(data.citations);
      if (typeof data.reportText === 'string' && data.reportText) {
        setResearchReport(data.reportText);
      }

      if (data.status === 'completed') return;
      if (data.status === 'failed') {
        setResearchError(data.error || 'La recherche approfondie a échoué.');
        return;
      }

      pollTimerRef.current = window.setTimeout(() => void pollResearch(id), 4500);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Erreur réseau');
      setResearchStatus('failed');
    }
  };

  const handleStartDeepResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const topic = researchTopic.trim();
    if (!topic) return;
    if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);

    setResearchError(null);
    setResearchReport('');
    setResearchThoughts([]);
    setResearchQueries([]);
    setResearchCitations([]);
    setResearchStatus('starting');

    try {
      const res = await fetch('/api/ai/research/start', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          topic,
          destination: tripDestination,
          travelStyle: researchStyle,
          extraContext: `Voyage : ${tripTitle}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResearchError(data.error || 'Impossible de lancer Deep Research.');
        setResearchStatus('failed');
        return;
      }
      setResearchId(data.interactionId);
      setResearchStatus(data.status || 'in_progress');
      pollTimerRef.current = window.setTimeout(() => void pollResearch(data.interactionId), 3500);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Erreur réseau');
      setResearchStatus('failed');
    }
  };

  const handleSaveResearchAsNote = async () => {
    if (!researchReport.trim()) return;
    const sourcesBlock =
      researchCitations.length > 0
        ? `\n\n### Sources\n${researchCitations.map((c) => `- [${c.title}](${c.url})`).join('\n')}`
        : '';
    await onCreateNote({
      title: `Dossier : ${researchTopic.trim().slice(0, 140)}`,
      content: `${researchReport}${sourcesBlock}`,
      category: 'research',
      tags: ['deep-research', tripDestination.slice(0, 30)].filter(Boolean),
    });
    setSubTab('notes');
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!semanticQuery.trim()) return;
    setSemanticLoading(true);
    setSemanticError(null);
    try {
      const corpus = [
        ...notes.map((n) => ({
          id: `note:${n.id}`,
          title: n.title,
          text: `${n.content} ${(n.tags ?? []).join(' ')}`,
          type: 'Note',
        })),
        ...waypoints.map((w) => ({
          id: `wp:${w.id}`,
          title: w.name,
          text: `${w.address || ''} ${w.notes || ''} Jour ${w.dayNumber} ${w.travelMode}`,
          type: 'Étape',
        })),
      ];
      if (corpus.length === 0) {
        setSemanticMatches([]);
        setSemanticError('Ajoutez une note ou une étape pour lancer une recherche.');
        return;
      }
      const res = await fetch('/api/ai/semantic-search', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({query: semanticQuery.trim(), items: corpus}),
      });
      const data = await res.json();
      if (!res.ok) {
        setSemanticError(data.error || 'Erreur de recherche sémantique.');
        return;
      }
      setSemanticMatches(data.matches ?? []);
    } catch (err) {
      setSemanticError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      setSemanticLoading(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="grid grid-cols-3 gap-1 bg-[var(--surface-2)] border border-[var(--border)] p-1 rounded-[16px]">
        <button
          type="button"
          onClick={() => setSubTab('notes')}
          className={`px-2 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap g-tap tabular-nums ${
            subTab === 'notes'
              ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
              : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
          }`}
        >
          Notes ({notes.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('research')}
          className={`px-2 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap g-tap ${
            subTab === 'research'
              ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
              : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
          }`}
        >
          Deep Research
        </button>
        <button
          type="button"
          onClick={() => setSubTab('semantic')}
          className={`px-2 py-1.5 text-[12px] font-medium rounded-[12px] whitespace-nowrap g-tap ${
            subTab === 'semantic'
              ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
              : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
          }`}
        >
          Recherche IA
        </button>
      </div>

      {subTab === 'notes' && (
        <div className="space-y-4">
          {aiManagedOnly ? (
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[18px] p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[var(--tx)]">
                  Notes gérées par l’IA
                </p>
                <p className="text-[11px] text-[var(--tx-3)]">
                  L’assistant enregistre vos synthèses et dossiers ici.
                </p>
              </div>
              {onAskAi && (
                <button
                  type="button"
                  onClick={() =>
                    onAskAi(
                      `Rédige et enregistre une note de synthèse pratique (accès, astuces locales, essentiels) pour ${tripDestination}.`,
                    )
                  }
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[11px] font-semibold whitespace-nowrap shrink-0 g-tap"
                >
                  <SpectralSparkleIcon className="w-3 h-3" />
                  Créer via IA
                </button>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleSaveNote}
              className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-head text-[13px] font-bold text-[var(--tx)]">
                  {selectedNoteId ? 'Modifier la note' : 'Nouvelle note'}
                </span>
                {selectedNoteId && (
                  <button
                    type="button"
                    onClick={startNewNote}
                    className="text-[12px] text-[var(--blue)] hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    Nouvelle
                  </button>
                )}
              </div>

              <input
                type="text"
                aria-label="Titre de la note"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Ex: Points d'eau refuge, ferry, check-list..."
                className="w-full px-3 py-2 text-[14px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface)] border border-[var(--border)] rounded-[12px] g-input"
              />

              <textarea
                aria-label="Contenu de la note"
                rows={4}
                value={draftContent}
                onChange={(e) => setDraftContent(e.target.value)}
                placeholder="Notes de terrain ou préparatifs (sync instantanée)..."
                className="w-full px-3 py-2 text-[13px] leading-relaxed text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface)] border border-[var(--border)] rounded-[12px] g-input resize-y"
              />

              <div className="grid grid-cols-2 gap-2 safe-grid">
                <select
                  aria-label="Catégorie"
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value as NoteCategory)}
                  className="px-2.5 py-2 text-[13px] text-[var(--tx)] bg-[var(--surface)] border border-[var(--border)] rounded-[12px] g-input"
                >
                  <option value="note">Note</option>
                  <option value="research">Dossier lieu</option>
                  <option value="booking">Confirmation</option>
                  <option value="checklist">Check-list</option>
                </select>
                <input
                  type="text"
                  aria-label="Mots-clés"
                  value={draftTags}
                  onChange={(e) => setDraftTags(e.target.value)}
                  placeholder="Tags : rando, train"
                  className="px-2.5 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface)] border border-[var(--border)] rounded-[12px] g-input"
                />
              </div>

              <button
                type="submit"
                disabled={savingNote || !draftTitle.trim()}
                className="w-full h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--blue-solid)] text-[var(--on-blue)] disabled:opacity-40 text-[13px] font-semibold rounded-full g-tap g-focus"
              >
                <Save className="w-3.5 h-3.5" />
                {savingNote ? 'Synchronisation...' : 'Enregistrer'}
              </button>
            </form>
          )}

          {notes.length === 0 ? (
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 text-center text-[13px] text-[var(--tx-3)]">
              <FileText className="w-5 h-5 text-[var(--tx-3)] mx-auto mb-1.5" />
              Les notes et dossiers générés par l’IA apparaîtront ici.
            </div>
          ) : (
            <ul className="space-y-2">
              {notes.map((n) => {
                const isExpanded = aiManagedOnly && selectedNoteId === n.id;
                return (
                  <li
                    key={n.id}
                    className={`border rounded-[16px] p-3.5 transition-colors ${
                      selectedNoteId === n.id
                        ? 'border-[var(--blue)]/40 bg-[var(--blue-bg)]'
                        : 'border-[var(--border)] bg-[var(--surface-2)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          aiManagedOnly
                            ? setSelectedNoteId(isExpanded ? null : n.id)
                            : openNote(n)
                        }
                        className="text-left flex-1 min-w-0"
                      >
                        <p className="text-[13px] font-semibold text-[var(--tx)] line-clamp-2">
                          {n.title}
                        </p>
                        <p className="text-[11px] text-[var(--tx-3)] mt-0.5">
                          {n.category}
                          {n.tags?.length ? ` · ${n.tags.join(' · ')}` : ''}
                        </p>
                        {isExpanded ? (
                          <div className="text-[12px] text-[var(--tx-2)] mt-2 leading-relaxed space-y-1.5">
                            <ReactMarkdown>{n.content}</ReactMarkdown>
                          </div>
                        ) : (
                          <p className="text-[12px] text-[var(--tx-2)] line-clamp-2 mt-1 leading-snug">
                            {n.content}
                          </p>
                        )}
                      </button>
                      {!aiManagedOnly && (
                        <button
                          type="button"
                          onClick={() => void onDeleteNote(n.id)}
                          aria-label={`Supprimer ${n.title}`}
                          className="p-1 text-[var(--tx-3)] hover:text-[var(--red)] shrink-0 g-tap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {subTab === 'research' && (
        <div className="space-y-4">
          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[var(--blue)] shrink-0" />
              <h3 className="font-head text-[14px] font-bold text-[var(--tx)]">
                Préparation avant départ
              </h3>
            </div>
            <p className="text-[13px] text-[var(--tx-3)] leading-snug">
              Dossier web sourcé sur vos sentiers, transports, visas ou refuges.
            </p>
            <form onSubmit={handleStartDeepResearch} className="space-y-2">
              <input
                type="text"
                aria-label="Sujet à étudier"
                value={researchTopic}
                onChange={(e) => setResearchTopic(e.target.value)}
                placeholder="Ex: GR20 Nord en 6 jours, refuges et accès"
                className="w-full px-3 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface)] border border-[var(--border)] rounded-[12px] g-input"
              />
              <input
                type="text"
                aria-label="Style de voyage"
                value={researchStyle}
                onChange={(e) => setResearchStyle(e.target.value)}
                placeholder="Style : Randonnée, vélo, famille..."
                className="w-full px-3 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface)] border border-[var(--border)] rounded-[12px] g-input"
              />
              <button
                type="submit"
                disabled={
                  !researchTopic.trim() ||
                  researchStatus === 'starting' ||
                  researchStatus === 'in_progress'
                }
                className="w-full h-10 flex items-center justify-center gap-2 px-3 bg-[var(--blue-solid)] text-[var(--on-blue)] disabled:opacity-40 text-[13px] font-semibold rounded-full g-tap g-focus"
              >
                {researchStatus === 'starting' || researchStatus === 'in_progress' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Recherche en cours...
                  </>
                ) : (
                  <>
                    <SpectralSparkleIcon className="w-4 h-4" />
                    Lancer Deep Research
                  </>
                )}
              </button>
            </form>
          </div>

          {researchError && (
            <div
              role="alert"
              className="p-3 bg-[var(--red-bg)] border border-[var(--border)] rounded-[12px] text-[13px] text-[var(--red)]"
            >
              {researchError}
            </div>
          )}

          {(researchStatus === 'in_progress' ||
            researchThoughts.length > 0 ||
            researchQueries.length > 0) && (
            <details className="tech-details" open={researchStatus === 'in_progress'}>
              <summary>
                Progression {researchId ? `· ${researchStatus}` : ''} ({researchQueries.length}{' '}
                requêtes)
              </summary>
              <div className="mt-2 space-y-2 text-[12px] text-[var(--tx-2)]">
                {researchQueries.length > 0 && (
                  <div className="space-y-0.5">
                    {researchQueries.slice(-4).map((q, i) => (
                      <p key={i} className="truncate">
                        • {q}
                      </p>
                    ))}
                  </div>
                )}
                {researchThoughts.length > 0 && (
                  <div className="space-y-1 max-h-28 overflow-y-auto panel-scroll text-[var(--tx-3)]">
                    {researchThoughts.slice(-3).map((th, i) => (
                      <p key={i} className="leading-snug">
                        {th}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </details>
          )}

          {researchReport && (
            <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--green)]">
                  <VerifiedCheckIcon tone="green" className="w-4 h-4" />
                  Dossier prêt
                </span>
                <button
                  type="button"
                  onClick={() => void handleSaveResearchAsNote()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Sauver
                </button>
              </div>
              <div className="text-[13px] text-[var(--tx-2)] leading-relaxed max-h-80 overflow-y-auto panel-scroll space-y-2">
                <ReactMarkdown>{researchReport}</ReactMarkdown>
              </div>
              {researchCitations.length > 0 && (
                <details className="tech-details">
                  <summary>Sources ({researchCitations.length})</summary>
                  <ul className="mt-2 space-y-1.5">
                    {researchCitations.slice(0, 8).map((c, idx) => (
                      <li key={idx}>
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[12px] text-[var(--blue)] hover:underline inline-flex items-center gap-1 break-all"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span>{c.title}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      {subTab === 'semantic' && (
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--tx-3)] leading-snug">
            Retrouvez vos notes et étapes par le sens, même sans le mot exact.
          </p>
          <form onSubmit={handleSemanticSearch} className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Recherche sémantique"
              value={semanticQuery}
              onChange={(e) => setSemanticQuery(e.target.value)}
              placeholder="Ex: où dormir près du sentier ?"
              className="flex-1 min-w-0 px-3 py-2 text-[13px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] g-input"
            />
            <button
              type="submit"
              disabled={semanticLoading || !semanticQuery.trim()}
              className="h-9 px-3.5 bg-[var(--blue-solid)] text-[var(--on-blue)] disabled:opacity-40 text-[12px] font-semibold rounded-full inline-flex items-center gap-1 shrink-0 g-tap"
            >
              {semanticLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              Trouver
            </button>
          </form>

          {semanticError && (
            <p role="alert" className="text-[12px] text-[var(--red)]">
              {semanticError}
            </p>
          )}

          {semanticMatches.length > 0 && (
            <ul className="space-y-2">
              {semanticMatches.map((m) => (
                <li
                  key={m.id}
                  className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[16px] p-3.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-[var(--tx)] truncate">{m.title}</p>
                    <span className="text-[11px] font-medium text-[var(--blue)] tabular-nums shrink-0">
                      {m.type} · {Math.round(m.score * 100)}%
                    </span>
                  </div>
                  <p className="text-[12px] text-[var(--tx-2)] line-clamp-2">{m.snippet}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
