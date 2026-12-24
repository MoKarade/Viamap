import React, {useMemo, useRef, useState} from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  FolderArchive,
  HardDrive,
  Mail,
  Paperclip,
  Plus,
  ShieldCheck,
  Ticket,
  Trash2,
  BedDouble,
  IdCard,
  Sparkles,
} from 'lucide-react';
import {
  TRIP_DOCUMENT_CATEGORIES,
  computeDocumentsReadiness,
  convertAutoBookingToDocument,
  formatFileSizeLabel,
  getDocumentStatusLabelFr,
  getNextDocumentStatus,
  getTripDocumentCategoryLabel,
  type AutoBookingLike,
  type TripDocumentCategory,
  type TripDocumentItem,
} from '../utils/tripDocuments';
import {ECOSYSTEM_NOTES} from '../utils/ecosystemNotes';

interface TripDocumentsPanelProps {
  tripTitle?: string;
  destination?: string;
  documents: TripDocumentItem[];
  onChangeDocuments: (updater: (prev: TripDocumentItem[]) => TripDocumentItem[]) => void;
  autoDetectedBookings?: AutoBookingLike[];
  compact?: boolean;
}

function CategoryGlyph({
  category,
  className = 'w-3.5 h-3.5',
}: {
  category: TripDocumentCategory;
  className?: string;
}) {
  if (category === 'identity') return <IdCard className={className} />;
  if (category === 'tickets') return <Ticket className={className} />;
  if (category === 'lodging') return <BedDouble className={className} />;
  if (category === 'insurance') return <ShieldCheck className={className} />;
  if (category === 'activities') return <Sparkles className={className} />;
  return <FileText className={className} />;
}

export const TripDocumentsPanel: React.FC<TripDocumentsPanelProps> = ({
  tripTitle,
  destination,
  documents,
  onChangeDocuments,
  autoDetectedBookings = [],
  compact = false,
}) => {
  const [filterCategory, setFilterCategory] = useState<'all' | TripDocumentCategory>('all');
  const [showAddForm, setShowAddForm] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TripDocumentCategory>('tickets');
  const [referenceCode, setReferenceCode] = useState('');
  const [dateOrExpiry, setDateOrExpiry] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [pickedFile, setPickedFile] = useState<{name: string; sizeLabel: string} | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const readiness = useMemo(() => computeDocumentsReadiness(documents), [documents]);

  const filteredDocs = useMemo(() => {
    if (filterCategory === 'all') return documents;
    return documents.filter((d) => d.category === filterCategory);
  }, [documents, filterCategory]);

  const handleAddDocument = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const item: TripDocumentItem = {
      id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      category,
      status: pickedFile || referenceCode.trim() || url.trim() ? 'ready' : 'missing',
      referenceCode: referenceCode.trim() || undefined,
      dateOrExpiry: dateOrExpiry.trim() || undefined,
      url: url.trim() || undefined,
      fileName: pickedFile?.name,
      fileSizeLabel: pickedFile?.sizeLabel,
      notes: notes.trim() || undefined,
      source: 'manual',
      createdAt: new Date().toISOString(),
    };
    onChangeDocuments((prev) => [item, ...prev]);
    setTitle('');
    setReferenceCode('');
    setDateOrExpiry('');
    setUrl('');
    setNotes('');
    setPickedFile(null);
    setShowAddForm(false);
  };

  const handleToggleStatus = (id: string) => {
    onChangeDocuments((prev) =>
      prev.map((d) => (d.id === id ? {...d, status: getNextDocumentStatus(d.status)} : d)),
    );
  };

  const handleDelete = (id: string) => {
    onChangeDocuments((prev) => prev.filter((d) => d.id !== id));
  };

  const handleAttachFileToExisting = (id: string, file: File | null) => {
    if (!file) return;
    onChangeDocuments((prev) =>
      prev.map((d) =>
        d.id === id
          ? {
              ...d,
              fileName: file.name,
              fileSizeLabel: formatFileSizeLabel(file.size),
              status: d.status === 'missing' ? 'ready' : d.status,
            }
          : d,
      ),
    );
  };

  const handleImportBooking = (booking: AutoBookingLike) => {
    const newDoc = convertAutoBookingToDocument(booking);
    onChangeDocuments((prev) => {
      const exists = prev.some(
        (d) =>
          d.title.toLowerCase() === newDoc.title.toLowerCase() &&
          (d.referenceCode || '') === (newDoc.referenceCode || ''),
      );
      return exists ? prev : [newDoc, ...prev];
    });
  };

  return (
    <div
      data-testid="trip-documents-panel"
      className={`space-y-3.5 min-w-0 ${compact ? '' : 'max-w-[760px] mx-auto w-full'}`}
    >
      {/* Header + Readiness Progress */}
      <div className="hp-card p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-head text-[15px] font-bold text-[var(--tx)] flex items-center gap-2 truncate">
              <FolderArchive className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span className="truncate">
                Documents du voyage{destination ? ` · ${destination.split(',')[0]}` : ''}
              </span>
            </h3>
            <p className="text-[12px] text-[var(--tx-3)] mt-0.5">
              Passeport, billets aller-retour, réservations, assurances et pièces utiles
              {tripTitle ? ` pour « ${tripTitle} »` : ''}.
            </p>
          </div>
          <button
            type="button"
            data-testid="add-trip-document-toggle"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1 h-8 px-3.5 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold whitespace-nowrap shrink-0 g-tap"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11.5px] tabular-nums">
            <span className="text-[var(--tx-2)] font-medium">
              {readiness.ready} / {readiness.total} prêts ({readiness.verified} vérifié
              {readiness.verified > 1 ? 's' : ''})
            </span>
            <span className="font-semibold text-[var(--accent)]">{readiness.percent} %</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--surface-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--positive)] transition-all duration-300"
              style={{width: `${readiness.percent}%`}}
            />
          </div>
        </div>
      </div>

      {/* Future Ecosystem Integration Note — DriveAI */}
      <div
        data-testid="ecosystem-note-driveai"
        className="rounded-[12px] bg-[var(--accent-tint)] px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[var(--tx-2)]"
      >
        <HardDrive className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
        <p className="leading-snug">
          <strong className="text-[var(--tx)]">{ECOSYSTEM_NOTES.driveai.appName} :</strong>{' '}
          {ECOSYSTEM_NOTES.driveai.detailNote}
        </p>
      </div>

      {/* Auto-detected Gmail bookings ready to file into the Documents Vault */}
      {autoDetectedBookings.length > 0 && (
        <div className="hp-card p-3.5 space-y-2">
          <p className="text-[12px] font-semibold text-[var(--tx)] flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            Réservations détectées automatiquement (Gmail)
          </p>
          <div className="space-y-1.5">
            {autoDetectedBookings.slice(0, 4).map((bk, idx) => (
              <div
                key={`${bk.title}-${idx}`}
                className="flex items-center justify-between gap-2 bg-[var(--surface-elevated)] rounded-[12px] px-3 py-2 text-[12px]"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[var(--tx)] truncate">{bk.title}</p>
                  {(bk.confirmationCode || bk.date) && (
                    <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate">
                      {[bk.date, bk.confirmationCode ? `Réf. ${bk.confirmationCode}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleImportBooking(bk)}
                  className="h-7 px-3 rounded-full bg-[var(--accent-tint)] text-[var(--accent)] text-[11.5px] font-semibold whitespace-nowrap shrink-0 g-tap"
                >
                  Classer
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Inline Add Document Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddDocument}
          data-testid="add-trip-document-form"
          className="hp-card p-4 space-y-2.5"
        >
          <p className="text-[12px] font-semibold text-[var(--tx)]">Nouveau document de voyage</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              required
              data-testid="doc-input-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex : Passeport, Billet Air Canada, Reçu Airbnb..."
              className="h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12.5px] text-[var(--tx)] placeholder:text-[var(--tx-3)] g-input"
            />
            <select
              aria-label="Catégorie du document"
              data-testid="doc-input-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as TripDocumentCategory)}
              className="h-9 px-2.5 rounded-[12px] bg-[var(--surface-elevated)] text-[12.5px] text-[var(--tx)] g-input"
            >
              {TRIP_DOCUMENT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.labelFr}
                </option>
              ))}
            </select>
            <input
              type="text"
              data-testid="doc-input-ref"
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              placeholder="Code réservation / n° de police (optionnel)"
              className="h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12px] text-[var(--tx)] placeholder:text-[var(--tx-3)] g-input"
            />
            <input
              type="text"
              value={dateOrExpiry}
              onChange={(e) => setDateOrExpiry(e.target.value)}
              placeholder="Date / expiration (ex : 2028-09-15)"
              className="h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12px] text-[var(--tx)] placeholder:text-[var(--tx-3)] g-input"
            />
          </div>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Lien Drive / billet / confirmation (https://...)"
            className="w-full h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12px] text-[var(--tx)] placeholder:text-[var(--tx-3)] g-input"
          />
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes utiles (porte, siège, code boîte à clés, téléphone urgence...)"
            className="w-full h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12px] text-[var(--tx)] placeholder:text-[var(--tx-3)] g-input"
          />

          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.pkpass"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setPickedFile({name: f.name, sizeLabel: formatFileSizeLabel(f.size)});
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] text-[11.5px] font-medium text-[var(--tx-2)] hover:text-[var(--tx)] g-tap"
              >
                <Paperclip className="w-3.5 h-3.5" />
                <span>
                  {pickedFile ? `${pickedFile.name} (${pickedFile.sizeLabel})` : 'Joindre un fichier'}
                </span>
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="h-8 px-3 rounded-[10px] text-[11.5px] font-medium text-[var(--tx-3)] hover:text-[var(--tx)] g-tap"
              >
                Annuler
              </button>
              <button
                type="submit"
                data-testid="doc-submit-btn"
                disabled={!title.trim()}
                className="h-8 px-3.5 rounded-[10px] bg-[var(--blue-solid)] text-[var(--on-blue)] text-[11.5px] font-semibold disabled:opacity-40 g-tap"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Category Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => setFilterCategory('all')}
          className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-colors g-tap ${
            filterCategory === 'all'
              ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
              : 'text-[var(--tx-3)] hover:text-[var(--tx)]'
          }`}
        >
          Tous ({documents.length})
        </button>
        {TRIP_DOCUMENT_CATEGORIES.map((cat) => {
          const count = documents.filter((d) => d.category === cat.id).length;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilterCategory(cat.id)}
              className={`h-7 px-2.5 rounded-full text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors g-tap ${
                filterCategory === cat.id
                  ? 'bg-[var(--blue-bg)] text-[var(--blue)] font-semibold'
                  : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
              }`}
            >
              {cat.shortFr}
              {count > 0 ? ` (${count})` : ''}
            </button>
          );
        })}
      </div>

      {/* Document Items List */}
      <div className="space-y-2.5" data-testid="trip-documents-list">
        {filteredDocs.length === 0 ? (
          <div className="hp-card p-6 text-center text-[12.5px] text-[var(--tx-3)]">
            Aucun document dans cette catégorie pour le moment.
          </div>
        ) : (
          filteredDocs.map((doc) => {
            const statusColor =
              doc.status === 'verified'
                ? 'text-[var(--positive)] bg-[var(--positive-tint)]'
                : doc.status === 'ready'
                  ? 'text-[var(--accent)] bg-[var(--accent-tint)]'
                  : 'text-[var(--warning)] bg-[var(--warning-tint)]';

            return (
              <div
                key={doc.id}
                data-testid={`trip-doc-item-${doc.id}`}
                className="hp-card-interactive p-3.5 flex items-start gap-2.5 min-w-0"
              >
                <button
                  type="button"
                  onClick={() => handleToggleStatus(doc.id)}
                  title="Changer le statut (Manquant → Prêt → Vérifié)"
                  aria-label={`Statut de ${doc.title} : ${getDocumentStatusLabelFr(doc.status)}`}
                  className="mt-0.5 shrink-0 text-[var(--tx-2)] hover:text-[var(--accent)] g-tap"
                >
                  {doc.status === 'verified' ? (
                    <CheckCircle2 className="w-4.5 h-4.5 text-[var(--positive)]" />
                  ) : doc.status === 'ready' ? (
                    <Check className="w-4.5 h-4.5 text-[var(--accent)]" />
                  ) : (
                    <Circle className="w-4.5 h-4.5 text-[var(--tx-3)]" />
                  )}
                </button>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13.5px] font-semibold text-[var(--tx)] truncate">
                      {doc.title}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(doc.id)}
                      className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 g-tap ${statusColor}`}
                    >
                      {getDocumentStatusLabelFr(doc.status)}
                    </button>
                  </div>

                  <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--tx-3)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <CategoryGlyph category={doc.category} className="w-3 h-3" />
                      {getTripDocumentCategoryLabel(doc.category)}
                    </span>
                    {doc.referenceCode && (
                      <span className="font-mono text-[var(--tx-2)]">Réf. {doc.referenceCode}</span>
                    )}
                    {doc.dateOrExpiry && <span>{doc.dateOrExpiry}</span>}
                    {doc.fileName && (
                      <span className="inline-flex items-center gap-1 text-[var(--blue)]">
                        <Paperclip className="w-3 h-3" />
                        {doc.fileName}
                        {doc.fileSizeLabel ? ` (${doc.fileSizeLabel})` : ''}
                      </span>
                    )}
                  </div>

                  {doc.notes && (
                    <p className="text-[11.5px] text-[var(--tx-2)] leading-snug">{doc.notes}</p>
                  )}

                  <div className="flex items-center gap-3 pt-1 text-[11px]">
                    <label className="inline-flex items-center gap-1 text-[var(--tx-3)] hover:text-[var(--blue)] cursor-pointer font-medium">
                      <Paperclip className="w-3 h-3" />
                      <span>{doc.fileName ? 'Remplacer fichier' : 'Joindre fichier'}</span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.pkpass"
                        className="hidden"
                        onChange={(e) =>
                          handleAttachFileToExisting(doc.id, e.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                    {doc.url && (
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--blue)] hover:underline font-medium"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Ouvrir lien
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(doc.id)}
                      aria-label={`Supprimer ${doc.title}`}
                      className="inline-flex items-center gap-1 text-[var(--tx-3)] hover:text-[var(--red)] ml-auto g-tap"
                    >
                      <Trash2 className="w-3 h-3" />
                      Supprimer
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
