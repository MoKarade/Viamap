import React, {useEffect, useRef, useState} from 'react';
import {
  Activity,
  Download,
  Mountain,
  Pause,
  Play,
  Radio,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type {RecordedTrack, TrackPoint} from '../types/travel';
import {
  computeTrackStats,
  createSampleAlpineTrack,
  exportTrackToGeoJson,
  exportTrackToGpx,
  parseTrackFile,
} from '../utils/geo';

interface TakeoutTracksPanelProps {
  tracks: RecordedTrack[];
  activeTrack: RecordedTrack | null;
  playbackIndex: number | null;
  onSelectTrack: (track: RecordedTrack | null) => void;
  onSetPlaybackIndex: (idx: number | null) => void;
  onSaveTrack: (track: Omit<RecordedTrack, 'id' | 'ownerId' | 'tripId' | 'createdAt'>) => Promise<void>;
  onDeleteTrack: (trackId: string) => Promise<void>;
}

const ElevationChart: React.FC<{
  points: TrackPoint[];
  activeIndex: number | null;
  onSelectIndex: (idx: number) => void;
}> = ({points, activeIndex, onSelectIndex}) => {
  const eles = points.map((p) => (typeof p.ele === 'number' ? p.ele : null));
  const validEles = eles.filter((e): e is number => e !== null);
  if (validEles.length < 2) {
    return (
      <p className="text-[12px] text-[var(--tx-3)]">
        Aucune donnée altimétrique sur ce tracé.
      </p>
    );
  }

  const minE = Math.min(...validEles);
  const maxE = Math.max(...validEles);
  const span = Math.max(1, maxE - minE);
  const width = 320;
  const height = 84;

  const coords = points.map((p, idx) => {
    const e = typeof p.ele === 'number' ? p.ele : minE;
    const x = (idx / Math.max(1, points.length - 1)) * width;
    const y = height - 8 - ((e - minE) / span) * (height - 18);
    return {x, y};
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${width},${height} L0,${height} Z`;
  const activeCoord = activeIndex !== null ? coords[activeIndex] : null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-[var(--tx-3)] tabular-nums">
        <span>Min {Math.round(minE)} m</span>
        <span>Max {Math.round(maxE)} m</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[84px] max-w-full bg-[var(--surface)] border border-[var(--border)] rounded-[12px] cursor-pointer"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          onSelectIndex(Math.round(ratio * (points.length - 1)));
        }}
      >
        <path d={areaPath} fill="var(--blue)" fillOpacity="0.16" />
        <path d={linePath} fill="none" stroke="var(--blue)" strokeWidth="2" />
        {activeCoord && (
          <>
            <line
              x1={activeCoord.x}
              y1={0}
              x2={activeCoord.x}
              y2={height}
              stroke="var(--red)"
              strokeWidth="1.2"
              strokeDasharray="3 2"
            />
            <circle cx={activeCoord.x} cy={activeCoord.y} r="4" fill="var(--red)" />
          </>
        )}
      </svg>
    </div>
  );
};

function triggerDownload(content: string, fileName: string, mimeType: string) {
  const blob = new Blob([content], {type: mimeType});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export const TakeoutTracksPanel: React.FC<TakeoutTracksPanelProps> = ({
  tracks,
  activeTrack,
  playbackIndex,
  onSelectTrack,
  onSetPlaybackIndex,
  onSaveTrack,
  onDeleteTrack,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordedPts, setRecordedPts] = useState<TrackPoint[]>([]);
  const watchIdRef = useRef<number | null>(null);

  const activePoints = activeTrack?.fullPoints?.length
    ? activeTrack.fullPoints
    : activeTrack?.sampledPoints ?? [];

  useEffect(() => {
    if (!isPlaying || activePoints.length < 2) return;
    const id = window.setInterval(() => {
      onSetPlaybackIndex(
        playbackIndex === null || playbackIndex >= activePoints.length - 1 ? 0 : playbackIndex + 1,
      );
    }, 350);
    return () => window.clearInterval(id);
  }, [isPlaying, activePoints.length, playbackIndex, onSetPlaybackIndex]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = parseTrackFile(text, file.name);
      if (parsed.points.length < 2) {
        setError(
          'Aucune coordonnée GPS exploitable. Formats acceptés : Takeout (JSON), GPX et GeoJSON.',
        );
        return;
      }
      await onSaveTrack({
        name: parsed.name,
        sourceFormat: parsed.sourceFormat,
        travelMode: parsed.stats.elevationGainM > 150 ? 'HIKING' : 'DRIVING',
        distanceKm: parsed.stats.distanceKm,
        elevationGainM: parsed.stats.elevationGainM,
        elevationLossM: parsed.stats.elevationLossM,
        durationMinutes: parsed.stats.durationMinutes,
        pointCount: parsed.points.length,
        startedAt: parsed.stats.startedAt,
        endedAt: parsed.stats.endedAt,
        sampledPoints: parsed.points,
        fullPoints: parsed.points,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Échec de l'import du tracé.");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    const sample = createSampleAlpineTrack();
    await onSaveTrack({
      name: sample.name,
      sourceFormat: sample.sourceFormat,
      travelMode: 'HIKING',
      distanceKm: sample.stats.distanceKm,
      elevationGainM: sample.stats.elevationGainM,
      elevationLossM: sample.stats.elevationLossM,
      durationMinutes: sample.stats.durationMinutes,
      pointCount: sample.points.length,
      startedAt: sample.stats.startedAt,
      endedAt: sample.stats.endedAt,
      sampledPoints: sample.points,
      fullPoints: sample.points,
    });
  };

  const handleToggleLiveRecord = async () => {
    if (!isRecording) {
      if (!navigator.geolocation) {
        setError('Géolocalisation GPS indisponible sur ce navigateur.');
        return;
      }
      setError(null);
      setRecordedPts([]);
      setIsRecording(true);
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          setRecordedPts((prev) => [
            ...prev,
            {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              ...(typeof pos.coords.altitude === 'number' ? {ele: pos.coords.altitude} : {}),
              ts: new Date(pos.timestamp).toISOString(),
            },
          ]);
        },
        () => {
          setError('Autorisez la géolocalisation pour enregistrer en direct.');
          setIsRecording(false);
        },
        {enableHighAccuracy: true},
      );
    } else {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setIsRecording(false);
      if (recordedPts.length >= 2) {
        const stats = computeTrackStats(recordedPts);
        await onSaveTrack({
          name: `Tracé GPS direct (${new Date().toLocaleDateString('fr-FR')})`,
          sourceFormat: 'live',
          travelMode: 'WALKING',
          distanceKm: stats.distanceKm,
          elevationGainM: stats.elevationGainM,
          durationMinutes: stats.durationMinutes,
          pointCount: recordedPts.length,
          startedAt: stats.startedAt,
          endedAt: stats.endedAt,
          sampledPoints: recordedPts,
          fullPoints: recordedPts,
        });
      }
    }
  };

  const currentPt =
    playbackIndex !== null && activePoints[playbackIndex] ? activePoints[playbackIndex] : null;

  return (
    <div className="space-y-5 min-w-0">
      <div>
        <h2 className="font-head text-[15px] font-bold text-[var(--tx)]">
          Trajets exacts · Takeout &amp; GPX
        </h2>
        <p className="text-[13px] text-[var(--tx-3)] mt-1 leading-snug">
          Importez Records.json, Timeline.json, GPX ou GeoJSON pour rejouer votre parcours.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.gpx,.geojson,.xml"
          onChange={(e) => void handleFileUpload(e)}
          className="hidden"
          aria-label="Importer un fichier Takeout, GPX ou GeoJSON"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
          className="w-full h-10 flex items-center justify-center gap-2 px-4 bg-[var(--blue-solid)] text-[var(--on-blue)] hover:opacity-90 text-[13px] font-semibold rounded-full g-tap g-focus"
        >
          <Upload className="w-4 h-4" />
          {importing ? 'Analyse GPS...' : 'Importer Takeout / GPX / GeoJSON'}
        </button>

        <div className="grid grid-cols-2 gap-2 safe-grid">
          <button
            type="button"
            onClick={() => void handleLoadSample()}
            className="h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium text-[var(--tx)] rounded-full g-tap g-focus"
          >
            <Mountain className="w-3.5 h-3.5 text-[var(--green)]" />
            Exemple alpin
          </button>

          <button
            type="button"
            onClick={() => void handleToggleLiveRecord()}
            className={`h-9 flex items-center justify-center gap-1.5 px-3 border text-[12px] font-medium rounded-full g-tap g-focus tabular-nums ${
              isRecording
                ? 'bg-[var(--red)] border-transparent text-[#0F1012] font-semibold'
                : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx)] hover:border-[var(--border-hi)]'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5" />
                Stop ({recordedPts.length})
              </>
            ) : (
              <>
                <Radio className="w-3.5 h-3.5 text-[var(--red)]" />
                GPS direct
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-[var(--red-bg)] border border-[var(--border)] rounded-[12px] text-[13px] text-[var(--red)]"
        >
          {error}
        </div>
      )}

      {activeTrack && (
        <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--tx-3)] tabular-nums">
                {activeTrack.sourceFormat.toUpperCase()} · {activeTrack.pointCount} pts
              </p>
              <h3 className="font-head text-[15px] font-bold text-[var(--tx)] line-clamp-2 mt-0.5">
                {activeTrack.name}
              </h3>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    exportTrackToGpx(activeTrack.name, activePoints),
                    `${activeTrack.name.replace(/\s+/g, '_')}.gpx`,
                    'application/gpx+xml',
                  )
                }
                aria-label="Exporter en GPX"
                className="px-2.5 py-1 text-[11px] font-medium text-[var(--tx)] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] rounded-full inline-flex items-center gap-1 g-tap"
              >
                <Download className="w-3 h-3" />
                GPX
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    exportTrackToGeoJson(activeTrack.name, activePoints),
                    `${activeTrack.name.replace(/\s+/g, '_')}.geojson`,
                    'application/geo+json',
                  )
                }
                aria-label="Exporter en GeoJSON"
                className="px-2.5 py-1 text-[11px] font-medium text-[var(--tx)] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] rounded-full inline-flex items-center gap-1 g-tap"
              >
                <Download className="w-3 h-3" />
                GeoJSON
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-[var(--border)] text-center tabular-nums">
            <div>
              <p className="text-[11px] text-[var(--tx-3)]">Distance</p>
              <p className="font-head text-[16px] font-bold text-[var(--tx)]">
                {activeTrack.distanceKm.toFixed(1)} km
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--tx-3)]">Dénivelé</p>
              <p className="font-head text-[16px] font-bold text-[var(--green)]">
                +{activeTrack.elevationGainM} m
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--tx-3)]">Durée</p>
              <p className="font-head text-[16px] font-bold text-[var(--tx)]">
                {activeTrack.durationMinutes > 0 ? `${activeTrack.durationMinutes} min` : '—'}
              </p>
            </div>
          </div>

          <ElevationChart
            points={activePoints}
            activeIndex={playbackIndex}
            onSelectIndex={(idx) => {
              setIsPlaying(false);
              onSetPlaybackIndex(idx);
            }}
          />

          {activePoints.length > 1 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label={isPlaying ? 'Pause' : 'Rejouer le tracé'}
                  className="w-8 h-8 bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full flex items-center justify-center shrink-0 g-tap"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <input
                  type="range"
                  aria-label="Position sur le tracé GPS"
                  min={0}
                  max={activePoints.length - 1}
                  value={playbackIndex ?? 0}
                  onChange={(e) => {
                    setIsPlaying(false);
                    onSetPlaybackIndex(Number(e.target.value));
                  }}
                  className="flex-1 accent-[var(--blue-solid)]"
                />
              </div>
              {currentPt && (
                <details className="tech-details">
                  <summary className="tabular-nums">
                    Point GPS · {currentPt.lat.toFixed(4)}, {currentPt.lng.toFixed(4)}
                  </summary>
                  <p className="mt-1.5 text-[11px] text-[var(--tx-2)] tabular-nums">
                    Lat {currentPt.lat.toFixed(6)} · Lng {currentPt.lng.toFixed(6)}
                    {typeof currentPt.ele === 'number' ? ` · Alt ${Math.round(currentPt.ele)} m` : ''}
                    {currentPt.ts ? ` · ${new Date(currentPt.ts).toLocaleTimeString('fr-FR')}` : ''}
                  </p>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      <div className="space-y-2">
        <p className="text-[12px] font-medium text-[var(--tx-3)] tabular-nums">
          Tracés enregistrés ({tracks.length})
        </p>
        {tracks.length === 0 ? (
          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 text-center text-[13px] text-[var(--tx-3)]">
            <Activity className="w-5 h-5 text-[var(--tx-3)] mx-auto mb-1.5" />
            Importez un fichier Takeout ou GPX pour afficher votre parcours.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {tracks.map((tr) => {
              const selected = activeTrack?.id === tr.id;
              return (
                <li
                  key={tr.id}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-[16px] border ${
                    selected
                      ? 'bg-[var(--blue-bg)] border-[var(--blue)]/35'
                      : 'bg-[var(--surface-2)] border-[var(--border)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTrack(tr);
                      onSetPlaybackIndex(0);
                    }}
                    className="text-left flex-1 min-w-0"
                  >
                    <p className="text-[13px] font-semibold text-[var(--tx)] truncate">{tr.name}</p>
                    <p className="text-[11px] text-[var(--tx-3)] tabular-nums">
                      {tr.distanceKm.toFixed(1)} km · +{tr.elevationGainM} m · {tr.pointCount} pts
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteTrack(tr.id)}
                    aria-label={`Supprimer ${tr.name}`}
                    className="p-1 text-[var(--tx-3)] hover:text-[var(--red)] shrink-0 g-tap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
