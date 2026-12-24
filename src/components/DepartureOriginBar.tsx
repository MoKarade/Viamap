import React, {useState} from 'react';
import {Check, Crosshair, Loader2, MapPin, Pencil, X} from 'lucide-react';
import type {RouteEndpoint} from '../types/travel';
import type {DepartureOrigin} from '../utils/travelAgents';
import {PlaceAutocompleteInput} from './PlaceAutocompleteInput';

interface DepartureOriginBarProps {
  departureOrigin: DepartureOrigin | null;
  gpsLoading?: boolean;
  onChangeDepartureOrigin: (origin: DepartureOrigin) => void;
  onLocateDepartureGps: () => void;
  compact?: boolean;
}

export const DepartureOriginBar: React.FC<DepartureOriginBarProps> = ({
  departureOrigin,
  gpsLoading = false,
  onChangeDepartureOrigin,
  onLocateDepartureGps,
  compact = false,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftEndpoint, setDraftEndpoint] = useState<RouteEndpoint | null>(null);

  const openEditor = () => {
    setDraftText(departureOrigin?.label ?? '');
    setDraftEndpoint(null);
    setEditing(true);
  };

  const commitDraft = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = draftText.trim();
    if (!clean) return;
    const useEp =
      draftEndpoint &&
      (draftEndpoint.label === clean || draftEndpoint.label.startsWith(clean))
        ? draftEndpoint
        : null;
    onChangeDepartureOrigin({
      label: clean,
      ...(typeof useEp?.lat === 'number' && typeof useEp?.lng === 'number'
        ? {lat: useEp.lat, lng: useEp.lng}
        : {}),
      source: 'custom',
    });
    setEditing(false);
  };

  if (editing) {
    return (
      <form
        onSubmit={commitDraft}
        data-testid="departure-origin-editor"
        className="bg-[var(--surface-2)] border border-[var(--blue)]/50 rounded-[14px] p-2 space-y-1.5 min-w-0"
      >
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-[11px] font-semibold text-[var(--tx)]">
            Changer le point de départ
          </span>
          <button
            type="button"
            onClick={() => setEditing(false)}
            aria-label="Annuler la modification du départ"
            className="w-6 h-6 rounded-full text-[var(--tx-3)] hover:text-[var(--tx)] inline-flex items-center justify-center g-tap"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="flex-1 min-w-0">
            <PlaceAutocompleteInput
              id="departure-origin-input"
              label="Point de départ du voyage"
              value={draftText}
              placeholder="Ville, gare ou aéroport de départ..."
              onChangeText={(txt) => {
                setDraftText(txt);
                setDraftEndpoint(null);
              }}
              onSelectPlace={(ep) => {
                setDraftText(ep.label);
                setDraftEndpoint(ep);
                onChangeDepartureOrigin({
                  label: ep.label,
                  ...(typeof ep.lat === 'number' && typeof ep.lng === 'number'
                    ? {lat: ep.lat, lng: ep.lng}
                    : {}),
                  source: 'custom',
                });
                setEditing(false);
              }}
            />
          </div>
          <button
            type="submit"
            disabled={!draftText.trim()}
            aria-label="Valider le point de départ"
            data-testid="departure-origin-save-btn"
            className="w-9 h-9 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] disabled:opacity-40 inline-flex items-center justify-center shrink-0 g-tap g-focus"
          >
            <Check className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              onLocateDepartureGps();
              setEditing(false);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--blue)] hover:underline g-tap"
          >
            <Crosshair className="w-3 h-3" />
            Utiliser ma position GPS actuelle
          </button>
        </div>
      </form>
    );
  }

  return (
    <div
      data-testid="departure-origin-bar"
      className={`bg-[var(--surface-2)] border border-[var(--border)] rounded-[14px] flex items-center justify-between gap-2 min-w-0 ${
        compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span
          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
            departureOrigin?.source === 'gps'
              ? 'bg-[var(--green-bg)] text-[var(--green)]'
              : 'bg-[var(--blue-bg)] text-[var(--blue)]'
          }`}
        >
          {gpsLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : departureOrigin?.source === 'gps' ? (
            <Crosshair className="w-3.5 h-3.5" />
          ) : (
            <MapPin className="w-3.5 h-3.5" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium text-[var(--tx-3)] leading-none">
            Point de départ{departureOrigin?.source === 'gps' ? ' · GPS' : ''}
          </p>
          <p
            data-testid="departure-origin-label"
            className="text-[12px] font-semibold text-[var(--tx)] truncate mt-0.5 leading-snug"
          >
            {gpsLoading
              ? 'Localisation en cours...'
              : departureOrigin?.label || 'Position actuelle non définie'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onLocateDepartureGps}
          disabled={gpsLoading}
          aria-label="Utiliser ma position actuelle"
          title="Utiliser ma position actuelle"
          data-testid="departure-origin-gps-btn"
          className="w-7 h-7 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx-2)] hover:text-[var(--blue)] inline-flex items-center justify-center g-tap g-focus disabled:opacity-50"
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={openEditor}
          aria-label="Modifier le point de départ"
          data-testid="departure-origin-edit-btn"
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[11px] font-semibold text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap g-tap g-focus"
        >
          <Pencil className="w-3 h-3" />
          Changer
        </button>
      </div>
    </div>
  );
};
