import React, {useEffect, useState} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {ChevronDown, ChevronUp, Clock, ExternalLink, Loader2, Star} from 'lucide-react';

export interface EnrichedPlaceDetails {
  photoUrl?: string;
  rating?: number;
  userRatingCount?: number;
  priceLevelLabel?: string;
  openNow?: boolean;
  editorialSummary?: string;
  formattedAddress?: string;
  googleMapsURI?: string;
  openingSummary?: string;
  weekdayDescriptions?: string[];
  displayName?: string;
}

const placeDetailsCache = new Map<string, EnrichedPlaceDetails | null>();

export const EnrichedPlaceHeader: React.FC<{
  cacheKey: string;
  label: string;
  lat: number;
  lng: number;
  placeId?: string;
  compact?: boolean;
  onResolvedName?: (name: string) => void;
}> = ({cacheKey, label, lat, lng, placeId, compact = false, onResolvedName}) => {
  const placesLib = useMapsLibrary('places');
  const [details, setDetails] = useState<EnrichedPlaceDetails | null>(() =>
    placeDetailsCache.has(cacheKey) ? (placeDetailsCache.get(cacheKey) ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(() => !placeDetailsCache.has(cacheKey));
  const [hoursOpen, setHoursOpen] = useState(false);

  useEffect(() => {
    setHoursOpen(false);
    if (placeDetailsCache.has(cacheKey)) {
      const cached = placeDetailsCache.get(cacheKey) ?? null;
      setDetails(cached);
      setLoading(false);
      if (cached?.displayName) onResolvedName?.(cached.displayName);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const loadDetails = async () => {
      try {
        // Primary: server-side Google Places proxy (reliable photos, openNow, priceLevel, weekly hours)
        const serverRes = await fetch('/api/maps/place-details', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            ...(placeId ? {placeId} : {}),
            query: label,
            lat,
            lng,
          }),
        });
        if (serverRes.ok) {
          const data = (await serverRes.json()) as {
            found?: boolean;
            name?: string;
            displayName?: string;
            photoUrl?: string;
            rating?: number;
            userRatingCount?: number;
            priceLevelLabel?: string;
            openNow?: boolean;
            todayHours?: string;
            weekdayDescriptions?: string[];
            editorialSummary?: string;
            formattedAddress?: string;
            googleMapsUri?: string;
          };
          if (!cancelled && data?.found) {
            const resolvedName = data.displayName || data.name;
            const next: EnrichedPlaceDetails = {
              ...(resolvedName ? {displayName: resolvedName} : {}),
              ...(data.photoUrl ? {photoUrl: data.photoUrl} : {}),
              ...(typeof data.rating === 'number' ? {rating: data.rating} : {}),
              ...(typeof data.userRatingCount === 'number'
                ? {userRatingCount: data.userRatingCount}
                : {}),
              ...(data.priceLevelLabel ? {priceLevelLabel: data.priceLevelLabel} : {}),
              ...(typeof data.openNow === 'boolean' ? {openNow: data.openNow} : {}),
              ...(data.editorialSummary ? {editorialSummary: data.editorialSummary} : {}),
              ...(data.formattedAddress ? {formattedAddress: data.formattedAddress} : {}),
              ...(data.googleMapsUri ? {googleMapsURI: data.googleMapsUri} : {}),
              ...(data.todayHours ? {openingSummary: data.todayHours} : {}),
              ...(Array.isArray(data.weekdayDescriptions) && data.weekdayDescriptions.length > 0
                ? {weekdayDescriptions: data.weekdayDescriptions}
                : {}),
            };
            placeDetailsCache.set(cacheKey, next);
            setDetails(next);
            if (resolvedName) onResolvedName?.(resolvedName);
            return;
          }
          // Server already queried Places API (or budget guard limited it): do not double-bill client Places SDK
          if (!cancelled) {
            placeDetailsCache.set(cacheKey, null);
            setDetails(null);
          }
          return;
        }

        // Secondary fallback only if server proxy failed
        if (!placesLib) {
          if (!cancelled) {
            placeDetailsCache.set(cacheKey, null);
            setDetails(null);
          }
          return;
        }

        let placeObj: any = null;
        if (placeId) {
          const p = new placesLib.Place({id: placeId, requestedLanguage: 'fr'});
          await p.fetchFields({
            fields: [
              'displayName',
              'formattedAddress',
              'rating',
              'userRatingCount',
              'photos',
              'googleMapsURI',
              'regularOpeningHours',
            ],
          });
          placeObj = p;
        } else {
          const {places} = await placesLib.Place.searchByText({
            textQuery: label,
            locationBias: {center: {lat, lng}, radius: 2200},
            maxResultCount: 1,
            fields: [
              'id',
              'displayName',
              'formattedAddress',
              'rating',
              'userRatingCount',
              'photos',
              'googleMapsURI',
              'regularOpeningHours',
            ],
            language: 'fr',
          });
          placeObj = places?.[0] ?? null;
        }

        if (cancelled) return;

        if (!placeObj) {
          placeDetailsCache.set(cacheKey, null);
          setDetails(null);
          return;
        }

        const photo = Array.isArray(placeObj.photos) ? placeObj.photos[0] : null;
        const photoUrl =
          photo && typeof photo.getURI === 'function'
            ? photo.getURI({maxWidth: 420, maxHeight: 240})
            : undefined;
        const weekdayDesc = placeObj.regularOpeningHours?.weekdayDescriptions;
        const todayIdx = (new Date().getDay() + 6) % 7;
        const openingSummary = Array.isArray(weekdayDesc) ? weekdayDesc[todayIdx] : undefined;
        const resolvedName =
          typeof placeObj.displayName === 'string' ? placeObj.displayName : undefined;

        const next: EnrichedPlaceDetails = {
          ...(resolvedName ? {displayName: resolvedName} : {}),
          ...(photoUrl ? {photoUrl} : {}),
          ...(typeof placeObj.rating === 'number' ? {rating: placeObj.rating} : {}),
          ...(typeof placeObj.userRatingCount === 'number'
            ? {userRatingCount: placeObj.userRatingCount}
            : {}),
          ...(typeof placeObj.formattedAddress === 'string'
            ? {formattedAddress: placeObj.formattedAddress}
            : {}),
          ...(typeof placeObj.googleMapsURI === 'string'
            ? {googleMapsURI: placeObj.googleMapsURI}
            : {}),
          ...(typeof openingSummary === 'string' ? {openingSummary} : {}),
          ...(Array.isArray(weekdayDesc) && weekdayDesc.length > 0
            ? {weekdayDescriptions: weekdayDesc}
            : {}),
        };
        placeDetailsCache.set(cacheKey, next);
        setDetails(next);
        if (resolvedName) onResolvedName?.(resolvedName);
      } catch {
        if (!cancelled) {
          placeDetailsCache.set(cacheKey, null);
          setDetails(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadDetails();
    return () => {
      cancelled = true;
    };
  }, [placesLib, cacheKey, label, lat, lng, placeId]);

  if (loading) {
    return (
      <div className="flex items-center gap-1.5 text-[11px] text-[var(--tx-3)] py-1">
        <Loader2 className="w-3 h-3 animate-spin text-[var(--blue)]" />
        <span>Chargement photo, avis &amp; horaires...</span>
      </div>
    );
  }

  if (!details) return null;

  const hasPhoto = Boolean(details.photoUrl);

  return (
    <div className="space-y-1.5" data-testid="enriched-place-card">
      {hasPhoto && (
        <div className="relative overflow-hidden rounded-[12px] border border-[var(--border)]">
          <img
            src={details.photoUrl}
            alt={label}
            className={`w-full object-cover ${compact ? 'h-24' : 'h-28'}`}
            loading="lazy"
          />
          {typeof details.openNow === 'boolean' && (
            <span
              className={`absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold backdrop-blur-md border ${
                details.openNow
                  ? 'bg-[#0F1012]/80 text-[#81C995] border-[#81C995]/40'
                  : 'bg-[#0F1012]/80 text-[#F28B82] border-[#F28B82]/40'
              }`}
            >
              {details.openNow ? 'Ouvert' : 'Fermé'}
            </span>
          )}
          {details.priceLevelLabel && (
            <span className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0F1012]/80 text-[#E8EAED] border border-white/15 backdrop-blur-md">
              {details.priceLevelLabel}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap text-[11px] tabular-nums">
        {typeof details.rating === 'number' && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--amber)]">
              <Star className="w-3 h-3 fill-current" />
              {details.rating.toFixed(1)}
            </span>
            {typeof details.userRatingCount === 'number' && (
              <span className="text-[var(--tx-3)]">
                ({details.userRatingCount.toLocaleString('fr-FR')} avis)
              </span>
            )}
          </span>
        )}
        {!hasPhoto && typeof details.openNow === 'boolean' && (
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
              details.openNow
                ? 'bg-[var(--green-bg)] text-[var(--green)]'
                : 'bg-[var(--red-bg)] text-[var(--red)]'
            }`}
          >
            {details.openNow ? 'Ouvert' : 'Fermé'}
          </span>
        )}
        {!hasPhoto && details.priceLevelLabel && (
          <span className="text-[10.5px] font-semibold text-[var(--tx-2)]">
            {details.priceLevelLabel}
          </span>
        )}
      </div>

      {details.editorialSummary && (
        <p className="text-[11px] text-[var(--tx-2)] leading-snug line-clamp-2">
          {details.editorialSummary}
        </p>
      )}

      {details.formattedAddress && (
        <p className="text-[10.5px] text-[var(--tx-3)] line-clamp-1">{details.formattedAddress}</p>
      )}

      {(details.openingSummary || (details.weekdayDescriptions?.length ?? 0) > 0) && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[10.5px] text-[var(--tx-2)] line-clamp-1 tabular-nums inline-flex items-center gap-1 min-w-0">
              <Clock className="w-3 h-3 text-[var(--blue)] shrink-0" />
              <span className="truncate">{details.openingSummary || 'Horaires disponibles'}</span>
            </p>
            {(details.weekdayDescriptions?.length ?? 0) > 1 && (
              <button
                type="button"
                onClick={() => setHoursOpen((v) => !v)}
                className="text-[10px] font-semibold text-[var(--blue)] hover:underline inline-flex items-center gap-0.5 shrink-0"
              >
                {hoursOpen ? 'Masquer' : 'Semaine'}
                {hoursOpen ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
            )}
          </div>
          {hoursOpen && details.weekdayDescriptions && (
            <ul className="rounded-[10px] bg-[var(--surface-2)] border border-[var(--border)] px-2 py-1.5 space-y-0.5 text-[10px] text-[var(--tx-2)] tabular-nums">
              {details.weekdayDescriptions.map((line, i) => (
                <li key={i} className="truncate">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {details.googleMapsURI && (
        <a
          href={details.googleMapsURI}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--blue)] hover:underline"
        >
          <ExternalLink className="w-3 h-3" />
          Voir sur Google Maps
        </a>
      )}
    </div>
  );
};
