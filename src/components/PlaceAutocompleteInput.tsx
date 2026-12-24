import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {Loader2, MapPin, Search, X} from 'lucide-react';
import {useAutocompleteSuggestions} from '../hooks/useAutocompleteSuggestions';
import type {RouteEndpoint} from '../types/travel';

interface PlaceAutocompleteInputProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  onSelectPlace: (endpoint: RouteEndpoint) => void;
  compact?: boolean;
  variant?: 'default' | 'omnibox';
}

export const PlaceAutocompleteInput: React.FC<PlaceAutocompleteInputProps> = ({
  id,
  label,
  placeholder,
  value,
  onChangeText,
  onSelectPlace,
  compact = false,
  variant = 'default',
}) => {
  const placesLib = useMapsLibrary('places');
  const [focused, setFocused] = useState(false);
  const [fetchingDetails, setFetchingDetails] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const {suggestions, isLoading, error, retry, resetSession} = useAutocompleteSuggestions(
    focused ? value : '',
    'fr',
  );

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleSelect = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      const pred = suggestion.placePrediction;
      if (!pred) return;
      const fallbackLabel = pred.text?.text || value;

      if (!placesLib) {
        onChangeText(fallbackLabel);
        onSelectPlace({label: fallbackLabel, placeId: pred.placeId});
        setFocused(false);
        return;
      }

      setFetchingDetails(true);
      try {
        const place = pred.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });
        const loc = place.location;
        const lat = loc ? (typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat)) : undefined;
        const lng = loc ? (typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng)) : undefined;
        const resolvedLabel =
          place.displayName && place.formattedAddress
            ? `${place.displayName}, ${place.formattedAddress}`
            : place.formattedAddress || place.displayName || fallbackLabel;

        onChangeText(resolvedLabel);
        onSelectPlace({
          label: resolvedLabel,
          lat,
          lng,
          placeId: pred.placeId,
        });
        resetSession();
        setFocused(false);
      } catch (err) {
        console.error('Place detail fetch failed:', err);
        onChangeText(fallbackLabel);
        onSelectPlace({label: fallbackLabel, placeId: pred.placeId});
        setFocused(false);
      } finally {
        setFetchingDetails(false);
      }
    },
    [placesLib, value, onChangeText, onSelectPlace, resetSession],
  );

  const isOmnibox = variant === 'omnibox';

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[var(--tx-3)] absolute left-3 pointer-events-none" />
        <input
          id={id}
          type="text"
          value={value}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            onChangeText(e.target.value);
            setFocused(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={
            isOmnibox
              ? 'w-full pl-9 pr-8 py-2.5 bg-transparent border-0 text-[15px] text-[var(--tx)] placeholder:text-[var(--tx-3)] focus:outline-none'
              : `w-full pl-9 pr-8 bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] text-[14px] text-[var(--tx)] placeholder:text-[var(--tx-3)] g-input transition-colors ${
                  compact ? 'py-2' : 'py-2.5'
                }`
          }
        />
        {(isLoading || fetchingDetails) && (
          <Loader2 className="w-4 h-4 text-[var(--blue)] animate-spin absolute right-2.5" />
        )}
        {!isLoading && !fetchingDetails && value && (
          <button
            type="button"
            onClick={() => {
              onChangeText('');
              resetSession();
            }}
            aria-label={`Effacer ${label}`}
            className="absolute right-2 p-1 text-[var(--tx-3)] hover:text-[var(--tx)] g-tap"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {focused && error && (
        <div
          role="alert"
          className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-[var(--surface)] border border-[var(--border-hi)] rounded-[12px] p-2.5 shadow-[var(--shadow)] text-[12px] text-[var(--red)] flex items-center justify-between gap-2 g-dropdown-in"
        >
          <span>Suggestions indisponibles (hors-ligne ou quota).</span>
          <button
            type="button"
            onClick={retry}
            className="font-semibold text-[var(--blue)] hover:underline shrink-0"
          >
            Réessayer
          </button>
        </div>
      )}

      {focused && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-[var(--surface)] border border-[var(--border)] rounded-[20px] shadow-[var(--shadow)] overflow-hidden max-h-64 overflow-y-auto divide-y divide-[var(--border)] g-dropdown-in"
        >
          {suggestions.map((suggestion, idx) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || `${pred.text?.text}-${idx}`}>
                <button
                  type="button"
                  onClick={() => void handleSelect(suggestion)}
                  className="group w-full text-left px-3.5 py-2.5 hover:bg-[var(--surface-2)] flex items-start gap-2.5 transition-colors"
                >
                  <MapPin className="w-4 h-4 text-[var(--blue)] shrink-0 mt-0.5 transition-transform duration-200 group-hover:scale-110" />
                  <span className="text-[13px] text-[var(--tx)] leading-snug line-clamp-2">
                    {pred.text?.text}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
