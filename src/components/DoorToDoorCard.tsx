import React, {useMemo} from 'react';
import {Car, Train, Plane, ArrowRight, Sparkles, Navigation, Leaf, Check} from 'lucide-react';
import {
  computeDoorToDoorComparison,
  type DoorToDoorOption,
} from '../utils/doorToDoor';
import type {TravelMode} from '../types/travel';

interface DoorToDoorCardProps {
  originLabel: string;
  originLat: number;
  originLng: number;
  destinationLabel: string;
  destinationLat: number;
  destinationLng: number;
  compact?: boolean;
  onTraceMode?: (mode: TravelMode) => void;
  onAskAi?: (prompt: string) => void;
}

const MODE_ICON: Record<DoorToDoorOption['mode'], React.ReactNode> = {
  DRIVING: <Car className="w-3.5 h-3.5" />,
  TRANSIT: <Train className="w-3.5 h-3.5" />,
  FLIGHT: <Plane className="w-3.5 h-3.5" />,
};

export const DoorToDoorCard: React.FC<DoorToDoorCardProps> = ({
  originLabel,
  originLat,
  originLng,
  destinationLabel,
  destinationLat,
  destinationLng,
  compact = false,
  onTraceMode,
  onAskAi,
}) => {
  const comparison = useMemo(
    () =>
      computeDoorToDoorComparison(
        {label: originLabel, lat: originLat, lng: originLng},
        {label: destinationLabel, lat: destinationLat, lng: destinationLng},
      ),
    [originLabel, originLat, originLng, destinationLabel, destinationLat, destinationLng],
  );

  if (comparison.straightKm < 1.5) {
    return null;
  }

  const shortOrigin = originLabel.split(',')[0].trim();
  const shortDest = destinationLabel.split(',')[0].trim();

  if (compact) {
    const visible = comparison.options.filter((o) => o.available);
    return (
      <div
        data-testid="door-to-door-compact"
        className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--border)] p-2 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--tx-3)]">
          <span className="truncate font-medium">
            Porte-à-porte depuis <span className="text-[var(--tx)]">{shortOrigin}</span>
          </span>
          <span className="shrink-0 tabular-nums text-[var(--blue)] font-semibold">
            {comparison.straightKm} km
          </span>
        </div>
        <div
          className={`grid gap-1.5 ${
            visible.length === 1
              ? 'grid-cols-1'
              : visible.length === 2
                ? 'grid-cols-2'
                : 'grid-cols-3'
          }`}
        >
          {visible.map((opt) => (
            <div
              key={opt.mode}
              className={`rounded-[10px] px-2 py-1.5 border text-left ${
                opt.recommended
                  ? 'bg-[var(--blue-bg)] border-[var(--blue)]/35 text-[var(--tx)]'
                  : 'bg-[var(--surface)] border-[var(--border)] text-[var(--tx-2)]'
              }`}
            >
              <div className="flex items-center gap-1 text-[10px] font-semibold text-[var(--tx)]">
                <span className={opt.recommended ? 'text-[var(--blue)]' : 'text-[var(--tx-3)]'}>
                  {MODE_ICON[opt.mode]}
                </span>
                <span className="truncate">{opt.labelFr}</span>
              </div>
              <div className="text-[11px] font-bold tabular-nums text-[var(--tx)] mt-0.5">
                {opt.durationLabel}
              </div>
              <div className="text-[9.5px] tabular-nums text-[var(--tx-3)] truncate">
                {opt.priceMinCad}–{opt.priceMaxCad} $ CAD
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="door-to-door-card"
      className="rounded-[16px] bg-[var(--surface-2)] border border-[var(--border)] p-3 space-y-2.5 min-w-0"
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--tx)]">
            <Navigation className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
            <span className="truncate">
              {shortOrigin} <ArrowRight className="w-3 h-3 inline text-[var(--tx-3)] mx-0.5" />{' '}
              {shortDest}
            </span>
          </div>
          <p className="text-[10.5px] text-[var(--tx-3)] mt-0.5 tabular-nums">
            Porte-à-porte estimé · {comparison.straightKm} km à vol d’oiseau
          </p>
        </div>
        {onAskAi && (
          <button
            type="button"
            onClick={() =>
              onAskAi(
                `Compare en détail les meilleurs billets train, avion et voiture porte-à-porte de ${originLabel} vers ${destinationLabel} avec horaires, prix réels et liens de réservation.`,
              )
            }
            className="shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--blue-bg)] text-[10.5px] font-semibold text-[var(--blue)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap g-tap"
          >
            <Sparkles className="w-3 h-3" />
            Comparer IA
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5 safe-grid">
        {comparison.options.map((opt) => {
          const isAvail = opt.available;
          return (
            <div
              key={opt.mode}
              data-testid={`d2d-option-${opt.mode.toLowerCase()}`}
              className={`rounded-[12px] p-2 border flex flex-col justify-between transition-colors min-w-0 ${
                opt.recommended
                  ? 'bg-[var(--surface)] border-[var(--blue)]/45'
                  : isAvail
                    ? 'bg-[var(--surface)] border-[var(--border)]'
                    : 'bg-[var(--surface)]/50 border-[var(--border)] opacity-55'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold truncate ${
                      opt.recommended ? 'text-[var(--blue)]' : 'text-[var(--tx)]'
                    }`}
                  >
                    {MODE_ICON[opt.mode]}
                    <span className="truncate">{opt.labelFr}</span>
                  </span>
                  {opt.recommended && (
                    <span
                      title="Option recommandée"
                      className="w-4 h-4 rounded-full bg-[var(--green-bg)] text-[var(--green)] flex items-center justify-center shrink-0"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>

                {isAvail ? (
                  <>
                    <div className="text-[13px] font-bold text-[var(--tx)] tabular-nums mt-1.5">
                      {opt.durationLabel}
                    </div>
                    <div className="text-[10.5px] text-[var(--tx-2)] tabular-nums mt-0.5 truncate">
                      {opt.priceMinCad}–{opt.priceMaxCad} $ CAD
                    </div>
                    <div className="flex items-center gap-1 text-[9.5px] text-[var(--tx-3)] tabular-nums mt-0.5 truncate">
                      <Leaf className="w-2.5 h-2.5 text-[var(--green)] shrink-0" />
                      <span className="truncate">{opt.co2Kg} kg CO₂</span>
                    </div>
                  </>
                ) : (
                  <div className="text-[10px] text-[var(--tx-3)] mt-1.5 leading-snug">
                    {opt.note}
                  </div>
                )}
              </div>

              {isAvail && onTraceMode && (
                <button
                  type="button"
                  onClick={() => onTraceMode(opt.mode)}
                  className={`mt-2 w-full h-7 rounded-full text-[10.5px] font-semibold transition-colors cursor-pointer g-tap ${
                    opt.recommended
                      ? 'bg-[var(--blue-solid)] text-[var(--on-blue)] hover:opacity-90'
                      : 'bg-[var(--surface-2)] text-[var(--tx)] hover:bg-[var(--surface-3)]'
                  }`}
                >
                  Tracer
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
