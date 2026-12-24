import React, {useState} from 'react';
import {Download, WifiOff, X} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWA';

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-1.5 font-medium rounded-full border border-[var(--border)] bg-[var(--blue-bg)] text-[var(--blue)] hover:border-[var(--border-hi)] g-tap g-focus whitespace-nowrap shrink-0 ${
          compact ? 'h-9 px-3 text-[12px]' : 'h-10 px-4 text-[13px]'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        Installer
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="h-9 inline-flex items-center gap-1.5 px-3 text-[12px] font-medium rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--tx)] hover:bg-[var(--surface-2)] g-tap g-focus whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Installer iOS
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-[20px] bg-[var(--surface)] border border-[var(--border)] p-5 shadow-[var(--shadow)]">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-head text-[16px] font-bold text-[var(--tx)]">
                  Installer sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fermer"
                  className="p-1 text-[var(--tx-3)] hover:text-[var(--tx)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-[14px] text-[var(--tx-2)] leading-relaxed">
                1. Touchez <strong className="text-[var(--tx)]">Partager</strong> dans Safari.
                <br />
                2. Choisissez <strong className="text-[var(--tx)]">Sur l&apos;écran d&apos;accueil</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full h-10 text-[14px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[82px] md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-full bg-[var(--surface)] border border-[var(--amber)] px-3.5 py-2 text-[12px] font-medium text-[var(--amber)] shadow-[var(--shadow)]"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Hors-ligne · Cache local actif</span>
    </div>
  );
};
