import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowRight,
  Car,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Plane,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrainFront,
  X,
} from 'lucide-react';
import type {FlightTransportSearchOption} from '../utils/flightSchedule';
import {buildGoogleFlightsUrl} from '../utils/tripSchedule';
import {formatCad} from '../utils/currency';
import {SpectralSparkleIcon} from './GoogleIcons';

export interface FlightFinderContext {
  origin: string;
  destination: string;
  departDate: string;
  returnDate: string;
  mode: 'FLIGHT' | 'TRANSIT' | 'DRIVING';
  legScope?: 'roundtrip' | 'outbound' | 'return';
  stopLabel?: string;
}

interface FlightTransportFinderModalProps {
  open: boolean;
  context: FlightFinderContext | null;
  onClose: () => void;
  onSelectOption: (
    option: FlightTransportSearchOption,
    legScope: 'roundtrip' | 'outbound' | 'return',
  ) => void;
}

export const FlightTransportFinderModal: React.FC<FlightTransportFinderModalProps> = ({
  open,
  context,
  onClose,
  onSelectOption,
}) => {
  const [origin, setOrigin] = useState(context?.origin || 'Montréal (YUL)');
  const [destination, setDestination] = useState(context?.destination || '');
  const [departDate, setDepartDate] = useState(context?.departDate || '');
  const [returnDate, setReturnDate] = useState(context?.returnDate || '');
  const [mode, setMode] = useState<'FLIGHT' | 'TRANSIT' | 'DRIVING'>(context?.mode || 'FLIGHT');
  const [legScope, setLegScope] = useState<'roundtrip' | 'outbound' | 'return'>(
    context?.legScope || 'roundtrip',
  );
  const [preferences, setPreferences] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<FlightTransportSearchOption[]>([]);
  const [agentNote, setAgentNote] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !context) return;
    setOrigin(context.origin || 'Montréal (YUL)');
    setDestination(context.destination || '');
    setDepartDate(context.departDate || '');
    setReturnDate(context.returnDate || '');
    setMode(context.mode || 'FLIGHT');
    setLegScope(context.legScope || 'roundtrip');
    setError(null);
    setSelectedId(null);
  }, [open, context]);

  const runSearch = async (overrideParams?: {
    origin?: string;
    destination?: string;
    departDate?: string;
    returnDate?: string;
    mode?: 'FLIGHT' | 'TRANSIT' | 'DRIVING';
    legScope?: 'roundtrip' | 'outbound' | 'return';
  }) => {
    const qOrigin = (overrideParams?.origin ?? origin).trim();
    const qDest = (overrideParams?.destination ?? destination).trim();
    const qDepart = (overrideParams?.departDate ?? departDate).trim();
    const qReturn = (overrideParams?.returnDate ?? returnDate).trim();
    const qMode = overrideParams?.mode ?? mode;
    const qScope = overrideParams?.legScope ?? legScope;

    if (!qDest) {
      setError('Indiquez une destination pour lancer la recherche.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/flights-search', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          origin: qOrigin || 'Montréal, QC',
          destination: qDest,
          departDate: qDepart,
          returnDate: qReturn,
          mode: qMode,
          legScope: qScope,
          preferences: preferences.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Impossible de rechercher les options de transport.');
        setOptions([]);
        return;
      }
      setOptions(Array.isArray(data?.options) ? data.options : []);
      setAgentNote(typeof data?.summary === 'string' ? data.summary : '');
    } catch {
      setError('Erreur réseau lors de la recherche IA des vols/transports.');
    } finally {
      setLoading(false);
    }
  };

  // Auto-launch AI search when modal opens with a valid destination
  useEffect(() => {
    if (!open || !context?.destination) return;
    void runSearch({
      origin: context.origin || 'Montréal (YUL)',
      destination: context.destination,
      departDate: context.departDate || '',
      returnDate: context.returnDate || '',
      mode: context.mode || 'FLIGHT',
      legScope: context.legScope || 'roundtrip',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, context?.destination, context?.departDate, context?.returnDate, context?.mode]);

  const googleFlightsUrl = useMemo(
    () => buildGoogleFlightsUrl(origin || 'Montréal', destination || 'Destination', departDate, returnDate),
    [origin, destination, departDate, returnDate],
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Recherche IA Vols & Transports"
      data-testid="flight-finder-modal"
      className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 g-backdrop-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[780px] max-h-[90vh] bg-[var(--bg)] rounded-[20px] shadow-[var(--shadow)] flex flex-col overflow-hidden g-modal-in">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--surface)] border-b border-[var(--divider)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-[12px] bg-[var(--accent-tint)] text-[var(--accent)] flex items-center justify-center shrink-0">
              {mode === 'FLIGHT' ? (
                <Plane className="w-4 h-4" />
              ) : mode === 'TRANSIT' ? (
                <TrainFront className="w-4 h-4" />
              ) : (
                <Car className="w-4 h-4" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="font-head text-[16px] font-bold text-[var(--tx)] truncate">
                Agent Vols &amp; Transports · Comparateur IA ($ CAD)
              </h2>
              <p className="text-[12px] text-[var(--tx-3)] truncate">
                Check-in, sécurité, bagages &amp; recalage automatique des horaires du voyage
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="flight-finder-close-btn"
            onClick={onClose}
            aria-label="Fermer"
            className="w-8 h-8 rounded-full bg-[var(--surface-elevated)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center shrink-0 g-tap"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Criteria Form */}
        <div className="px-5 py-3 bg-[var(--surface)] border-b border-[var(--divider)] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1 p-1 bg-[var(--bg)] rounded-full">
              {(
                [
                  {id: 'FLIGHT', label: 'Vols', icon: Plane},
                  {id: 'TRANSIT', label: 'Train / Bus', icon: TrainFront},
                  {id: 'DRIVING', label: 'Voiture + P+R', icon: Car},
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`h-7 px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 g-tap ${
                      active
                        ? 'bg-[var(--accent-tint)] text-[var(--accent)]'
                        : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-[var(--bg)] rounded-full">
              {(
                [
                  {id: 'roundtrip', label: 'Aller-retour'},
                  {id: 'outbound', label: 'Aller seul'},
                  {id: 'return', label: 'Retour seul'},
                ] as const
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setLegScope(sc.id)}
                  className={`h-7 px-3 rounded-full text-[11.5px] font-medium g-tap ${
                    legScope === sc.id
                      ? 'bg-[var(--surface-elevated)] text-[var(--tx)] font-semibold'
                      : 'text-[var(--tx-3)] hover:text-[var(--tx)]'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              placeholder="Départ (ex: Montréal YUL)"
              aria-label="Ville ou aéroport de départ"
              className="h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12.5px] text-[var(--tx)] g-input"
            />
            <input
              type="text"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="Destination (ex: Lisbonne LIS)"
              aria-label="Ville ou aéroport d'arrivée"
              className="h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12.5px] text-[var(--tx)] g-input"
            />
            <input
              type="date"
              value={departDate}
              onChange={(e) => setDepartDate(e.target.value)}
              aria-label="Date de départ"
              className="h-9 px-2.5 rounded-[12px] bg-[var(--surface-elevated)] text-[12.5px] text-[var(--tx)] tabular-nums g-input"
            />
            <input
              type="date"
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
              aria-label="Date de retour"
              className="h-9 px-2.5 rounded-[12px] bg-[var(--surface-elevated)] text-[12.5px] text-[var(--tx)] tabular-nums g-input"
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={preferences}
              onChange={(e) => setPreferences(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runSearch();
              }}
              placeholder="Préférences (ex: direct uniquement, bagage cabine, départ matin, éviter bouchons...)"
              className="flex-1 min-w-0 h-9 px-3 rounded-[12px] bg-[var(--surface-elevated)] text-[12.5px] text-[var(--tx)] g-input"
            />
            <button
              type="button"
              data-testid="flight-finder-search-btn"
              disabled={loading || !destination.trim()}
              onClick={() => void runSearch()}
              className="h-9 px-4 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-45 g-tap"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{loading ? 'Recherche IA...' : 'Chercher'}</span>
            </button>
          </div>
        </div>

        {/* Results Body */}
        <div className="flex-1 overflow-y-auto panel-scroll px-5 py-4 space-y-3">
          {error && (
            <div className="p-3 rounded-[12px] bg-[var(--red-bg)] border border-[var(--red)]/30 text-[12px] text-[var(--red)] flex items-center justify-between gap-2">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void runSearch()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold underline shrink-0"
              >
                <RefreshCw className="w-3 h-3" /> Réessayer
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <div className="w-11 h-11 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
              <div>
                <p className="text-[13.5px] font-semibold text-[var(--tx)]">
                  L’agent analyse les horaires, temps de check-in et tarifs ($ CAD)...
                </p>
                <p className="text-[11.5px] text-[var(--tx-3)] mt-0.5">
                  {origin} → {destination} {departDate ? `· ${departDate}` : ''}
                </p>
              </div>
            </div>
          ) : options.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <SpectralSparkleIcon className="w-6 h-6 mx-auto" />
              <p className="text-[13px] font-semibold text-[var(--tx)]">
                Lancez une recherche pour comparer les meilleures options
              </p>
              <p className="text-[11.5px] text-[var(--tx-3)]">
                Lorsque vous choisirez une option, Viamap adaptera automatiquement vos dates, vos horaires Jour 1 et votre budget en $ CAD.
              </p>
            </div>
          ) : (
            <>
              {agentNote && (
                <p className="text-[12.5px] text-[var(--tx-2)] hp-card px-4 py-2.5">
                  {agentNote}
                </p>
              )}

              <div className="space-y-3" data-testid="flight-finder-results">
                {options.map((opt) => {
                  const isChosen = selectedId === opt.id;
                  const checkInH = Math.floor(opt.checkInBufferMin / 60);
                  const checkInM = opt.checkInBufferMin % 60;
                  const checkInBadge =
                    opt.checkInBufferMin > 0
                      ? `-${checkInH > 0 ? `${checkInH}h` : ''}${checkInM > 0 ? String(checkInM).padStart(2, '0') : ''} check-in`
                      : 'Accès direct';

                  return (
                    <div
                      key={opt.id}
                      data-testid={`flight-option-${opt.id}`}
                      className={`hp-card-interactive p-4 space-y-2.5 ${
                        opt.recommended ? 'ring-1 ring-[var(--accent)]/55' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13.5px] font-bold text-[var(--tx)]">
                              {opt.carrier}
                            </span>
                            <span className="text-[11px] font-semibold text-[var(--tx-3)] tabular-nums">
                              {opt.serviceNumber}
                            </span>
                            {opt.recommended && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[10px] font-bold">
                                Recommandé
                              </span>
                            )}
                            <span className="text-[11px] text-[var(--green)] font-semibold">
                              {opt.stopsLabel}
                            </span>
                          </div>

                          {/* Outbound & Return Schedule Strip */}
                          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--tx)] tabular-nums flex-wrap">
                            <span>{opt.departTime}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-[var(--tx-3)]" />
                            <span>{opt.arriveTime}</span>
                            <span className="text-[11px] font-normal text-[var(--tx-3)]">
                              ({opt.durationLabel} · {opt.departDate || departDate})
                            </span>
                          </div>

                          {opt.returnDepartTime && legScope !== 'outbound' && (
                            <div className="flex items-center gap-2 text-[11.5px] text-[var(--tx-2)] tabular-nums flex-wrap">
                              <span className="text-[10.5px] uppercase tracking-wide text-[var(--tx-3)] font-semibold">
                                Retour
                              </span>
                              <span className="font-semibold text-[var(--tx)]">
                                {opt.returnDepartTime} → {opt.returnArriveTime || ''}
                              </span>
                              <span className="text-[10.5px] text-[var(--tx-3)]">
                                ({opt.returnDate || returnDate})
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-head text-[17px] font-bold text-[var(--tx)] tabular-nums">
                            {formatCad(opt.priceCad)}
                          </p>
                          <p className="text-[10px] text-[var(--tx-3)]">
                            {legScope === 'roundtrip' ? 'A/R estimé CAD' : 'Aller estimé CAD'}
                          </p>
                        </div>
                      </div>

                      {/* Check-in / Customs / Multimodal Strip */}
                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--tx-2)] pt-1 border-t border-[var(--border)]">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3 text-[var(--amber)] shrink-0" />
                          <span>{checkInBadge}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <ShieldCheck className="w-3 h-3 text-[var(--green)] shrink-0" />
                          <span>+{opt.arrivalBufferMin} min bagages/sortie</span>
                        </span>
                        {opt.multimodalNote && (
                          <span className="text-[var(--blue)] font-medium truncate">
                            {opt.multimodalNote}
                          </span>
                        )}
                      </div>

                      {opt.notes && (
                        <p className="text-[11px] text-[var(--tx-3)] leading-snug">{opt.notes}</p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <a
                          href={opt.bookingUrl || googleFlightsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--blue)] hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Vérifier les tarifs en direct</span>
                        </a>

                        <button
                          type="button"
                          data-testid={`flight-select-btn-${opt.id}`}
                          onClick={() => {
                            setSelectedId(opt.id);
                            onSelectOption(opt, legScope);
                          }}
                          className="h-8 px-4 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] hover:opacity-95 text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap g-tap"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>
                            {isChosen ? 'Appliqué !' : 'Sélectionner et adapter le voyage'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--divider)] bg-[var(--surface)] flex items-center justify-between gap-2 text-[11.5px] text-[var(--tx-3)] shrink-0">
          <span>
            La sélection adapte les dates, recale les étapes Jour 1 après l’atterrissage et met à jour le budget $ CAD.
          </span>
          <a
            href={googleFlightsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--accent)] font-semibold hover:underline whitespace-nowrap inline-flex items-center gap-1"
          >
            <span>Google Vols</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
};
