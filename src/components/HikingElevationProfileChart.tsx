import React, {useId, useMemo, useState} from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {Activity, ChevronDown, ChevronUp, MapPin, TrendingDown, TrendingUp} from 'lucide-react';
import {
  formatElevationMeters,
  type DailyElevationDistanceMetric,
  type ElevationProfilePoint,
} from '../utils/tripElevation';

export type ElevationChartMode = 'altitude' | 'cumulative';

interface HikingElevationProfileChartProps {
  day: DailyElevationDistanceMetric;
  /** Compact height variant when embedded directly inside an individual hiking day card */
  compact?: boolean;
  /** Allow collapsing the chart down to a 1-line D+/D- summary strip */
  collapsible?: boolean;
  /** Initial collapsed state when collapsible is true */
  defaultCollapsed?: boolean;
  /** Optional title override */
  title?: string;
  /** Optional extra controls rendered on the right of the header (e.g. day picker buttons) */
  headerExtra?: React.ReactNode;
  /** Optional map focus callback triggered when the user clicks a point on the profile */
  onFocusLocation?: (point: {lat: number; lng: number}, zoom?: number) => void;
  /** Optional test identifier */
  testId?: string;
}

interface RechartsMouseEventState {
  activeTooltipIndex?: number | string | null;
  activePayload?: Array<{payload?: ElevationProfilePoint}>;
}

function formatGradePct(gradePct: number): string {
  if (!Number.isFinite(gradePct) || Math.abs(gradePct) < 0.2) return '0%';
  const rounded = Math.round(gradePct * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1).replace('.', ',')}%`;
}

function formatKmFr(km: number): string {
  return `${km.toFixed(1).replace('.', ',')} km`;
}

const HikingElevationTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{payload: ElevationProfilePoint}>;
  clickable?: boolean;
}> = ({active, payload, clickable}) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-[12px] bg-[var(--surface)] border border-[var(--border-hi)] px-2.5 py-2 shadow-lg text-[11px] tabular-nums space-y-1 max-w-[210px]">
      {pt.stopName && (
        <p className="font-semibold text-[var(--tx)] truncate leading-tight">{pt.stopName}</p>
      )}
      <div className="flex items-center justify-between gap-2 text-[var(--tx-2)]">
        <span className="font-semibold text-[var(--tx)]">
          {formatElevationMeters(pt.elevationM)}
        </span>
        <span className="text-[var(--tx-3)]">·</span>
        <span>{formatKmFr(pt.km)}</span>
        {Math.abs(pt.gradePct) >= 0.5 && (
          <>
            <span className="text-[var(--tx-3)]">·</span>
            <span
              className={
                pt.gradePct > 0
                  ? 'text-[var(--green)] font-semibold'
                  : 'text-[var(--amber)] font-semibold'
              }
            >
              {formatGradePct(pt.gradePct)}
            </span>
          </>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)] text-[10.5px]">
        <span className="inline-flex items-center gap-1 text-[var(--green)] font-semibold">
          <TrendingUp className="w-3 h-3 shrink-0" />
          D+ {formatElevationMeters(pt.cumulativeGainM, '+')}
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--amber)] font-semibold">
          <TrendingDown className="w-3 h-3 shrink-0" />
          D− {formatElevationMeters(pt.cumulativeLossM, '-')}
        </span>
      </div>
      {clickable && typeof pt.lat === 'number' && typeof pt.lng === 'number' && (
        <p className="text-[9.5px] text-[var(--tx-3)] inline-flex items-center gap-1">
          <MapPin className="w-2.5 h-2.5 text-[var(--blue)] shrink-0" />
          Cliquer pour centrer la carte
        </p>
      )}
    </div>
  );
};

export const HikingElevationProfileChart: React.FC<HikingElevationProfileChartProps> = ({
  day,
  compact = false,
  collapsible = false,
  defaultCollapsed = false,
  title,
  headerExtra,
  onFocusLocation,
  testId,
}) => {
  const rawUid = useId();
  const uid = useMemo(() => rawUid.replace(/[^a-zA-Z0-9_-]/g, ''), [rawUid]);
  const [mode, setMode] = useState<ElevationChartMode>('altitude');
  const [hoveredPoint, setHoveredPoint] = useState<ElevationProfilePoint | null>(null);
  const [isOpen, setIsOpen] = useState(!defaultCollapsed);

  const namedStopPoints = useMemo(
    () => day.profile.filter((pt) => Boolean(pt.stopName)),
    [day.profile],
  );

  if (!day.hasElevationData || day.profile.length < 2) {
    return null;
  }

  const resolveEventPoint = (state: RechartsMouseEventState | undefined): ElevationProfilePoint | null => {
    if (!state) return null;
    const fromPayload = state.activePayload?.[0]?.payload;
    if (fromPayload && typeof fromPayload.elevationM === 'number') {
      return fromPayload;
    }
    const idx =
      typeof state.activeTooltipIndex === 'number'
        ? state.activeTooltipIndex
        : typeof state.activeTooltipIndex === 'string'
          ? Number(state.activeTooltipIndex)
          : -1;
    if (Number.isInteger(idx) && idx >= 0 && idx < day.profile.length) {
      return day.profile[idx];
    }
    return null;
  };

  const handleMouseMove = (state: RechartsMouseEventState) => {
    const pt = resolveEventPoint(state);
    if (pt) {
      setHoveredPoint(pt);
    }
  };

  const handleChartClick = (state: RechartsMouseEventState) => {
    const pt = resolveEventPoint(state) ?? hoveredPoint;
    if (!pt) return;
    setHoveredPoint(pt);
    if (onFocusLocation && typeof pt.lat === 'number' && typeof pt.lng === 'number') {
      onFocusLocation({lat: pt.lat, lng: pt.lng}, 14);
    }
  };

  const altGradId = `elevAlt_${uid}`;
  const gainGradId = `elevGain_${uid}`;
  const lossGradId = `elevLoss_${uid}`;

  const chartTitle =
    title ??
    (day.isHikingDay
      ? `Profil rando`
      : `Profil altimétrique · Jour ${day.dayNumber}`);

  const activeGainM = hoveredPoint ? hoveredPoint.cumulativeGainM : day.elevationGainM;
  const activeLossM = hoveredPoint ? hoveredPoint.cumulativeLossM : day.elevationLossM;

  return (
    <div
      data-testid={testId ?? `hiking-elevation-chart-day-${day.dayNumber}`}
      className="bg-[var(--surface)]/75 border border-[var(--border)] rounded-[14px] px-2.5 py-2 space-y-2 min-w-0"
    >
      {/* Header row: title + mode switcher + optional collapse toggle */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        {collapsible ? (
          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            aria-expanded={isOpen}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left g-focus rounded-[8px]"
          >
            <Activity className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
            <span className="text-[11px] font-semibold text-[var(--tx)] truncate tabular-nums">
              {chartTitle}
            </span>
            {!isOpen && (
              <span className="text-[10.5px] tabular-nums truncate text-[var(--tx-3)]">
                · <span className="text-[var(--green)] font-semibold">{formatElevationMeters(day.elevationGainM, '+')}</span>
                {' / '}
                <span className="text-[var(--amber)] font-semibold">{formatElevationMeters(day.elevationLossM, '-')}</span>
              </span>
            )}
            <span className="text-[var(--tx-3)] shrink-0 ml-0.5">
              {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5 min-w-0">
            <Activity className="w-3.5 h-3.5 text-[var(--green)] shrink-0" />
            <span className="text-[11px] font-semibold text-[var(--tx)] truncate tabular-nums">
              {chartTitle}
            </span>
          </div>
        )}

        {isOpen && (
          <div className="flex items-center gap-1.5 shrink-0">
            {headerExtra}
            <div
              role="group"
              aria-label="Mode du graphique altimétrique"
              className="inline-flex items-center rounded-full bg-[var(--surface-2)] border border-[var(--border)] p-0.5"
            >
              <button
                type="button"
                data-testid="elevation-mode-altitude"
                aria-pressed={mode === 'altitude'}
                onClick={() => setMode('altitude')}
                className={`h-6 px-2 rounded-full text-[10px] font-semibold whitespace-nowrap transition-colors g-focus ${
                  mode === 'altitude'
                    ? 'bg-[var(--surface)] text-[var(--tx)] shadow-xs'
                    : 'text-[var(--tx-3)] hover:text-[var(--tx)]'
                }`}
              >
                Altitude
              </button>
              <button
                type="button"
                data-testid="elevation-mode-cumulative"
                aria-pressed={mode === 'cumulative'}
                onClick={() => setMode('cumulative')}
                className={`h-6 px-2 rounded-full text-[10px] font-semibold whitespace-nowrap transition-colors g-focus ${
                  mode === 'cumulative'
                    ? 'bg-[var(--surface)] text-[var(--tx)] shadow-xs'
                    : 'text-[var(--tx-3)] hover:text-[var(--tx)]'
                }`}
              >
                Cumul D+/D−
              </button>
            </div>
          </div>
        )}
      </div>

      {isOpen && (
        <>

      {/* Live interactive cumulative ascent / descent telemetry bar */}
      <div
        data-testid="elevation-live-readout"
        className="flex items-center justify-between gap-2 text-[10.5px] tabular-nums min-w-0 pb-1 border-b border-[var(--border)]"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <span className="inline-flex items-center gap-1 font-semibold text-[var(--green)] whitespace-nowrap">
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span>
              {hoveredPoint ? 'Montée ' : 'D+ '}
              {formatElevationMeters(activeGainM, '+')}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-[var(--amber)] whitespace-nowrap">
            <TrendingDown className="w-3 h-3 shrink-0" />
            <span>
              {hoveredPoint ? 'Descente ' : 'D− '}
              {formatElevationMeters(activeLossM, '-')}
            </span>
          </span>
        </div>

        <span className="text-[var(--tx-3)] truncate text-right">
          {hoveredPoint ? (
            <>
              <strong className="text-[var(--tx)] font-semibold">
                {formatElevationMeters(hoveredPoint.elevationM)}
              </strong>
              {' · '}
              {formatKmFr(hoveredPoint.km)}
              {Math.abs(hoveredPoint.gradePct) >= 0.5
                ? ` · ${formatGradePct(hoveredPoint.gradePct)}`
                : ''}
            </>
          ) : (
            <>
              Alt.{' '}
              <strong className="text-[var(--tx-2)] font-medium">
                {formatElevationMeters(day.minAltitudeM ?? 0)}–
                {formatElevationMeters(day.maxAltitudeM ?? 0)}
              </strong>
            </>
          )}
        </span>
      </div>

      {/* Interactive Recharts AreaChart */}
      <div
        className={`w-full min-w-0 ${compact ? 'h-[120px]' : 'h-[132px]'} ${
          onFocusLocation ? 'cursor-crosshair' : ''
        }`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={day.profile}
            margin={{top: 8, right: 10, left: 0, bottom: 0}}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoveredPoint(null)}
            onClick={handleChartClick}
          >
            <defs>
              <linearGradient id={altGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#34A853" stopOpacity={0.38} />
                <stop offset="95%" stopColor="#34A853" stopOpacity={0.03} />
              </linearGradient>
              <linearGradient id={gainGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#34A853" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#34A853" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id={lossGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="var(--border)"
              strokeDasharray="3 3"
              vertical={false}
            />

            <XAxis
              dataKey="km"
              type="number"
              domain={[0, 'dataMax']}
              tick={{fontSize: 10, fill: 'var(--tx-3)'}}
              tickFormatter={(v: number) => `${Number(v).toFixed(1)}km`}
              axisLine={false}
              tickLine={false}
              minTickGap={24}
            />

            <YAxis
              tick={{fontSize: 10, fill: 'var(--tx-3)'}}
              tickFormatter={(v: number) => `${Math.round(v)}m`}
              axisLine={false}
              tickLine={false}
              domain={mode === 'altitude' ? ['dataMin - 25', 'dataMax + 35'] : [0, 'dataMax + 30']}
              width={46}
            />

            <Tooltip
              content={<HikingElevationTooltip clickable={Boolean(onFocusLocation)} />}
              cursor={{stroke: 'var(--blue)', strokeWidth: 1.25, strokeDasharray: '3 3'}}
            />

            {mode === 'altitude' ? (
              <>
                <Area
                  type="monotone"
                  dataKey="elevationM"
                  name="Altitude"
                  stroke="#34A853"
                  strokeWidth={2}
                  fill={`url(#${altGradId})`}
                  activeDot={{r: 4, fill: '#34A853', stroke: 'var(--surface)', strokeWidth: 2}}
                  isAnimationActive={false}
                />
                {namedStopPoints.map((pt, i) => (
                  <ReferenceDot
                    key={`${pt.stopName}-${i}`}
                    x={pt.km}
                    y={pt.elevationM}
                    r={3}
                    fill="var(--blue-solid)"
                    stroke="var(--surface)"
                    strokeWidth={1.5}
                  />
                ))}
              </>
            ) : (
              <>
                <Area
                  type="monotone"
                  dataKey="cumulativeGainM"
                  name="Montée cumulée"
                  stroke="#34A853"
                  strokeWidth={2}
                  fill={`url(#${gainGradId})`}
                  activeDot={{r: 4, fill: '#34A853', stroke: 'var(--surface)', strokeWidth: 2}}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeLossM"
                  name="Descente cumulée"
                  stroke="#F59E0B"
                  strokeWidth={2}
                  fill={`url(#${lossGradId})`}
                  activeDot={{r: 4, fill: '#F59E0B', stroke: 'var(--surface)', strokeWidth: 2}}
                  isAnimationActive={false}
                />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Footer waypoints / legend line */}
      <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--tx-3)] tabular-nums min-w-0">
        {mode === 'cumulative' ? (
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[var(--tx-2)]">
              <span className="w-2.5 h-0.5 rounded-full bg-[#34A853]" />
              Montée cumulée (D+)
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--tx-2)]">
              <span className="w-2.5 h-0.5 rounded-full bg-[#F59E0B]" />
              Descente cumulée (D−)
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0 truncate">
            {namedStopPoints.length >= 2 ? (
              <span className="truncate">
                {namedStopPoints[0].stopName} → {namedStopPoints[namedStopPoints.length - 1].stopName}
              </span>
            ) : (
              <span>
                Min <strong className="text-[var(--tx-2)]">{formatElevationMeters(day.minAltitudeM ?? 0)}</strong>
                {' · '}Max <strong className="text-[var(--tx-2)]">{formatElevationMeters(day.maxAltitudeM ?? 0)}</strong>
              </span>
            )}
          </div>
        )}

        {onFocusLocation && (
          <span className="shrink-0 text-[var(--tx-3)] whitespace-nowrap">
            Survol / clic carte
          </span>
        )}
      </div>
        </>
      )}
    </div>
  );
};
