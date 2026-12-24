import React, {useRef, useState} from 'react';
import {
  Download,
  HardDrive,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {useOnlineStatus} from '../hooks/usePWA';
import {PWAInstallButton} from './PWAInstallButton';
import {formatBytes, type OfflineTripPack} from '../services/offlineStore';
import type {Trip} from '../types/travel';
import {VerifiedCheckIcon} from './GoogleIcons';

interface OfflinePackPanelProps {
  activeTrip: Trip | null;
  packs: OfflineTripPack[];
  onCacheActiveTrip: () => Promise<void>;
  onDeletePack: (tripId: string) => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => Promise<void>;
}

export const OfflinePackPanel: React.FC<OfflinePackPanelProps> = ({
  activeTrip,
  packs,
  onCacheActiveTrip,
  onDeletePack,
  onExportBackup,
  onImportBackup,
}) => {
  const isOnline = useOnlineStatus();
  const [caching, setCaching] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleCache = async () => {
    if (!activeTrip) return;
    setCaching(true);
    setError(null);
    setFeedback(null);
    try {
      await onCacheActiveTrip();
      setFeedback(`Pack hors-ligne prêt pour « ${activeTrip.title} ».`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de mise en cache.');
    } finally {
      setCaching(false);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setFeedback(null);
    try {
      const text = await file.text();
      await onImportBackup(text);
      setFeedback('Sauvegarde .viamap.json importée.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fichier invalide.');
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const totalBytes = packs.reduce((acc, p) => acc + (p.sizeBytes || 0), 0);

  return (
    <div className="space-y-5 min-w-0">
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isOnline ? (
              <Wifi className="w-4 h-4 text-[var(--green)] shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-[var(--amber)] shrink-0" />
            )}
            <h2 className="font-head text-[15px] font-bold text-[var(--tx)] truncate">
              {isOnline ? 'Prêt hors-ligne' : 'Mode hors-ligne actif'}
            </h2>
          </div>
          <span className="text-[12px] text-[var(--tx-3)] tabular-nums shrink-0">
            {formatBytes(totalBytes)}
          </span>
        </div>

        <p className="text-[13px] text-[var(--tx-2)] leading-snug">
          Conservez vos étapes, notes, budget et tracés GPS accessibles sans réseau en montagne ou
          en avion.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => void handleCache()}
            disabled={!activeTrip || caching}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-[12px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] disabled:opacity-40 rounded-full g-tap g-focus"
          >
            <HardDrive className="w-3.5 h-3.5" />
            {caching
              ? 'Mise en cache...'
              : activeTrip
                ? 'Mettre ce voyage hors-ligne'
                : 'Sélectionnez un voyage'}
          </button>
        </div>

        {feedback && (
          <p className="text-[12px] text-[var(--green)] font-medium flex items-center gap-1.5">
            <VerifiedCheckIcon tone="green" className="w-3.5 h-3.5" />
            {feedback}
          </p>
        )}
        {error && (
          <p role="alert" className="text-[12px] text-[var(--red)] font-medium">
            {error}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="font-head text-[13px] font-bold text-[var(--tx)] tabular-nums">
          Packs sur cet appareil ({packs.length})
        </h3>
        {packs.length === 0 ? (
          <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 text-center text-[13px] text-[var(--tx-3)]">
            Aucun pack téléchargé. Mettez un voyage en cache avant votre départ.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {packs.map((pack) => (
              <li
                key={pack.tripId}
                className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-[var(--tx)] truncate">
                    {pack.trip.title}
                  </p>
                  <p className="text-[11px] text-[var(--tx-3)] tabular-nums">
                    {pack.waypoints.length} étapes · {pack.notes.length} notes ·{' '}
                    {pack.tracks.length} tracés · {formatBytes(pack.sizeBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeletePack(pack.tripId)}
                  aria-label={`Supprimer ${pack.trip.title}`}
                  className="p-1.5 text-[var(--tx-3)] hover:text-[var(--red)] shrink-0 g-tap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
        <h3 className="font-head text-[13px] font-bold text-[var(--tx)]">
          Sauvegarde portable (.viamap.json)
        </h3>
        <p className="text-[12px] text-[var(--tx-3)] leading-snug">
          Archivez ou transférez votre séjour complet sans connexion.
        </p>
        <div className="grid grid-cols-2 gap-2 safe-grid">
          <button
            type="button"
            onClick={onExportBackup}
            disabled={!activeTrip}
            className="h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] disabled:opacity-40 text-[12px] font-medium text-[var(--tx)] rounded-full g-tap"
          >
            <Download className="w-3.5 h-3.5" />
            Exporter
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,.viamap.json"
            onChange={(e) => void handleFileImport(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="h-9 flex items-center justify-center gap-1.5 px-3 bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12px] font-medium text-[var(--tx)] rounded-full g-tap"
          >
            <Upload className="w-3.5 h-3.5" />
            Importer
          </button>
        </div>
      </div>
    </div>
  );
};
