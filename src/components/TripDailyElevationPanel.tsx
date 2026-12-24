import React, {useMemo, useState} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Mountain,
  Route,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {formatDistanceShort} from '../utils/tripInsights';
import {formatDurationMin} from '../utils/tripSchedule';
import {
  formatElevationMeters,
  type TripDailyMetricsSummary,
} from '../utils/tripElevation';
import {HikingElevationProfileChart} from './HikingElevationProfileChart';

interface TripDailyElevationPanelProps {
  summary: TripDailyMetricsSummary;
  loading: boolean;
  selectedDayFilter: number | 'all';
  onSelectDay: (day: number | 'all') => void;
  onFocusLocation?: (point: {lat: number; lng: number}, zoom?: number) => void;
}

export const TripDailyElevationPanel: React.FC<TripDailyElevationPanelProps> = ({
  summary,
  loading,
  selectedDayFilter,
  onSelectDay,
  onFocusLocation,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [chartDayOverride, setChartDayOverride] = useState<number | null>(null);

  const daysWithProfile = useMemo(
    () => summary.days.filter((d) => d.hasElevationData && d.profile.length >= 2),
    [summary.days],
  );

  // Hiking days render their own interactive profile chart directly inside each day card below.
  // Keep a summary chart here when there are no hiking day profiles (or when viewing a non-hiking day).
  const activeSummaryChartDay = useMemo(() => {
    if (daysWithProfile.length === 0) return null;
    if (selectedDayFilter !== 'all') {
      const exact = daysWithProfile.find((d) => d.dayNumber === selectedDayFilter);
      if (exact) return exact.isHikingDay ? null : exact;
      return null;
    }
    const anyHikingProfile = daysWithProfile.some((d) => d.isHikingDay);
    if (anyHikingProfile) return null;
    if (chartDayOverride !== null) {
      const picked = daysWithProfile.find((d) => d.dayNumber === chartDayOverride);
      if (picked) return picked;
    }
    return daysWithProfile[0];
  }, [daysWithProfile, selectedDayFilter, chartDayOverride]);

  if (summary.days.length === 0) return null;

  const anyElevationLoaded = summary.days.some((d) => d.hasElevationData);
  const hikingDaysCount = summary.days.filter((d) => d.isHikingDay).length;

  return (
    <section
      data-testid="trip-daily-elevation-panel"
      aria-label="Récapitulatif dénivelé et distance par journée"
      className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-3 space-y-2.5 min-w-0"
    >
      {/* Header row with collapse toggle */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          data-testid="daily-elevation-toggle"
          className="flex items-center gap-2 min-w-0 flex-1 text-left g-tap g-focus rounded-[10px]"
        >
          <span className="w-7 h-7 rounded-full bg-[var(--green-bg)] text-[var(--green)] inline-flex items-center justify-center shrink-0">
            <Mountain className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="font-head text-[13px] font-bold text-[var(--tx)] truncate">
              Dénivelé &amp; distance par jour
            </h4>
            {!expanded && (
              <p className="text-[11px] text-[var(--tx-3)] tabular-nums truncate">
                {formatDistanceShort(summary.totalDistanceKm)} ·{' '}
                {anyElevationLoaded
                  ? `D+ ${formatElevationMeters(summary.totalElevationGainM, '+')} · D− ${formatElevationMeters(summary.totalElevationLossM, '-')}`
                  : loading
                    ? 'Calcul altitude...'
                    : 'D+ 0 m'}
              </p>
            )}
          </div>
          <span className="w-6 h-6 rounded-full text-[var(--tx-3)] inline-flex items-center justify-center shrink-0">
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {loading && (
          <Loader2
            aria-label="Calcul du dénivelé en cours"
            className="w-3.5 h-3.5 animate-spin text-[var(--blue)] shrink-0"
          />
        )}
      </div>

      {expanded && (
        <>
          {/* 2-KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-2 safe-grid">
            <div
              data-testid="trip-total-distance-kpi"
              className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] px-3 py-2 min-w-0"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-[var(--tx-3)]">
                <Route className="w-3 h-3 text-[var(--blue)] shrink-0" />
                <span className="truncate">Distance totale</span>
              </div>
              <p className="font-head text-[17px] font-bold text-[var(--tx)] tabular-nums mt-0.5 truncate">
                {formatDistanceShort(summary.totalDistanceKm)}
              </p>
              <p className="text-[10px] text-[var(--tx-3)] tabular-nums truncate">
                {summary.totalTravelMin > 0
                  ? `~${formatDurationMin(summary.totalTravelMin)} · ${summary.days.length} j`
                  : `${summary.days.length} journée${summary.days.length > 1 ? 's' : ''}`}
                {hikingDaysCount > 0
                  ? ` · ${hikingDaysCount} rando${hikingDaysCount > 1 ? 's' : ''}`
                  : ''}
              </p>
            </div>

            <div
              data-testid="trip-total-elevation-kpi"
              className="bg-[var(--surface)] border border-[var(--border)] rounded-[14px] px-3 py-2 min-w-0"
            >
              <div className="flex items-center gap-1 text-[10px] font-medium text-[var(--tx-3)]">
                <TrendingUp className="w-3 h-3 text-[var(--green)] shrink-0" />
                <span className="truncate">Dénivelé cumulé</span>
              </div>
              <p className="font-head text-[17px] font-bold text-[var(--green)] tabular-nums mt-0.5 truncate">
                {loading && !anyElevationLoaded
                  ? '—'
                  : formatElevationMeters(summary.totalElevationGainM, '+')}
              </p>
              <p className="text-[10px] text-[var(--tx-3)] tabular-nums truncate inline-flex items-center gap-1 max-w-full">
                <TrendingDown className="w-2.5 h-2.5 shrink-0 text-[var(--amber)]" />
                <span className="truncate">
                  {loading && !anyElevationLoaded
                    ? 'Calcul relief...'
                    : `D− ${formatElevationMeters(summary.totalElevationLossM, '-')}`}
                </span>
              </p>
            </div>
          </div>

          {/* Interactive Altimetric Profile for non-hiking trips/days */}
          {activeSummaryChartDay && (
            <HikingElevationProfileChart
              day={activeSummaryChartDay}
              testId="elevation-profile-chart"
              onFocusLocation={onFocusLocation}
              headerExtra={
                daysWithProfile.length > 1 ? (
                  <div className="flex items-center gap-1">
                    {daysWithProfile.map((d) => {
                      const isActive = d.dayNumber === activeSummaryChartDay.dayNumber;
                      return (
                        <button
                          key={d.dayNumber}
                          type="button"
                          onClick={() => {
                            setChartDayOverride(d.dayNumber);
                            onSelectDay(d.dayNumber);
                          }}
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums transition-colors ${
                            isActive
                              ? 'bg-[var(--green-bg)] text-[var(--green)] border border-[var(--green)]/40'
                              : 'text-[var(--tx-3)] hover:text-[var(--tx)]'
                          }`}
                        >
                          J{d.dayNumber}
                        </button>
                      );
                    })}
                  </div>
                ) : undefined
              }
            />
          )}

          {/* Per-Day Breakdown Rows (clickable to filter that day) */}
          <ul data-testid="daily-metrics-list" className="space-y-1.5 min-w-0">
            {summary.days.map((day) => {
              const isSelected = selectedDayFilter === day.dayNumber;
              const distPct =
                summary.maxDayDistanceKm > 0
                  ? Math.max(
                      day.distanceKm > 0 ? 8 : 0,
                      Math.round((day.distanceKm / summary.maxDayDistanceKm) * 100),
                    )
                  : 0;
              const gainPct =
                summary.maxDayGainM > 0
                  ? Math.max(
                      day.elevationGainM > 0 ? 8 : 0,
                      Math.round((day.elevationGainM / summary.maxDayGainM) * 100),
                    )
                  : 0;

              return (
                <li key={day.dayNumber} className="min-w-0">
                  <button
                    type="button"
                    data-testid={`daily-metric-row-${day.dayNumber}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setChartDayOverride(day.dayNumber);
                      onSelectDay(isSelected ? 'all' : day.dayNumber);
                    }}
                    className={`w-full text-left rounded-[14px] px-2.5 py-2 border transition-colors space-y-1.5 min-w-0 g-tap g-focus ${
                      isSelected
                        ? 'bg-[var(--surface)] border-[var(--blue)]/50'
                        : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-hi)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {day.isHikingDay && (
                          <Mountain
                            aria-label="Journée de randonnée"
                            className="w-3 h-3 text-[var(--green)] shrink-0"
                          />
                        )}
                        <span className="text-[12px] font-semibold text-[var(--tx)] tabular-nums shrink-0">
                          Jour {day.dayNumber}
                        </span>
                        {day.dateLabel && (
                          <span className="text-[11px] text-[var(--tx-3)] truncate tabular-nums">
                            · {day.dateLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 tabular-nums text-[11px] font-semibold">
                        <span className="text-[var(--blue)]">
                          {formatDistanceShort(day.distanceKm)}
                        </span>
                        <span className="text-[var(--green)]">
                          {loading && !day.hasElevationData
                            ? '…'
                            : formatElevationMeters(day.elevationGainM, '+')}
                        </span>
                      </div>
                    </div>

                    {/* Proportional distance & elevation gain tracks */}
                    <div className="grid grid-cols-2 gap-1.5 safe-grid">
                      <div
                        className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden"
                        title={`Distance estimée : ${formatDistanceShort(day.distanceKm)}`}
                      >
                        <div
                          className="h-full rounded-full bg-[var(--blue-solid)]"
                          style={{
                            width: `${distPct}%`,
                            transition: 'width 400ms var(--ease)',
                          }}
                        />
                      </div>
                      <div
                        className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden"
                        title={`Dénivelé positif : ${formatElevationMeters(day.elevationGainM, '+')}`}
                      >
                        <div
                          className="h-full rounded-full bg-[var(--green)]"
                          style={{
                            width: `${gainPct}%`,
                            transition: 'width 400ms var(--ease)',
                          }}
                        />
                      </div>
                    </div>

                    {/* Compact secondary meta line: stops, D-, altitude range */}
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--tx-3)] tabular-nums min-w-0">
                      <span className="truncate">
                        {day.stopsCount} étape{day.stopsCount > 1 ? 's' : ''}
                        {day.travelMin > 0 ? ` · ~${formatDurationMin(day.travelMin)}` : ''}
                      </span>
                      <span className="truncate text-right">
                        {day.hasElevationData && day.elevationLossM > 0
                          ? `D− ${formatElevationMeters(day.elevationLossM, '-')}`
                          : ''}
                        {day.hasElevationData &&
                        typeof day.minAltitudeM === 'number' &&
                        typeof day.maxAltitudeM === 'number'
                          ? `${day.elevationLossM > 0 ? ' · ' : ''}Alt. ${
                              day.minAltitudeM === day.maxAltitudeM
                                ? formatElevationMeters(day.maxAltitudeM)
                                : `${formatElevationMeters(day.minAltitudeM)}–${formatElevationMeters(day.maxAltitudeM)}`
                            }`
                          : ''}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
};
