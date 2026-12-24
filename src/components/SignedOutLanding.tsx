import React from 'react';
import {Compass, MapPin, Moon, Sun, WifiOff} from 'lucide-react';
import {PWAInstallButton} from './PWAInstallButton';
import {SpectralSparkleIcon, VerifiedCheckIcon} from './GoogleIcons';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onEnterOfflinePreview: () => void;
  isSigningIn: boolean;
  notice: string | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

const WORKSPACE_SERVICES = [
  'Gmail (billets & factures)',
  'Drive & Docs',
  'Calendar & Tasks',
  'Sheets & Slides',
  'Contacts & Meet',
];

const HERO_FACTS = [
  {
    value: 'Earth 3D',
    label: 'Globe photoréaliste & tracés animés',
  },
  {
    value: '9 agents IA',
    label: 'Vols, Airbnb, repas & budget par voyage',
  },
  {
    value: '$ CAD · Local',
    label: 'Mode hors-ligne & sync Workspace',
  },
];

export const SignedOutLanding: React.FC<SignedOutLandingProps> = ({
  onSignIn,
  onEnterOfflinePreview,
  isSigningIn,
  notice,
  theme,
  onToggleTheme,
}) => {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--tx)] flex flex-col">
      <header
        className="sticky top-0 z-30 h-[58px] w-full border-b border-[var(--divider)] px-4 sm:px-6 flex items-center justify-between gap-4 backdrop-blur-[18px]"
        style={{backgroundColor: 'color-mix(in srgb, var(--bg) 88%, transparent)'}}
      >
        <span className="font-head text-[17px] font-bold tracking-[-0.02em] text-[var(--tx)] whitespace-nowrap shrink-0 flex items-center gap-2.5 g-compass-btn">
          <span className="w-8 h-8 rounded-[12px] bg-[var(--accent-tint)] text-[var(--accent)] inline-flex items-center justify-center">
            <Compass className="w-4 h-4" />
          </span>
          Viamap
        </span>

        <nav className="hidden md:flex items-center gap-6 text-[14px] font-medium text-[var(--tx-2)]">
          <span>Studio IA</span>
          <span>Itinéraires</span>
          <span>Takeout GPS</span>
          <span>Hors-ligne</span>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
            title={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
            data-testid="landing-theme-toggle"
            className="w-9 h-9 rounded-full bg-[var(--surface)] hover:bg-[var(--surface-elevated)] text-[var(--tx-2)] hover:text-[var(--tx)] inline-flex items-center justify-center g-float-btn g-focus"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="h-9 px-4 text-[13px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] hover:opacity-90 rounded-full g-float-btn g-focus whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isSigningIn ? 'Connexion...' : 'Connexion'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch safe-grid">
        <div className="lg:col-span-6 flex flex-col justify-center min-w-0 g-stagger">
          <div className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--accent)] mb-3">
            <SpectralSparkleIcon className="w-4 h-4" />
            <span>HubPerso · Studio Voyage IA · Cartes 3D · Workspace</span>
          </div>

          <h1
            className="font-head font-bold text-[var(--tx)] leading-[1.12] tracking-[-0.02em]"
            style={{fontSize: 'clamp(28px, 3.6vw, 42px)', textWrap: 'balance'}}
          >
            Planifiez chaque trajet et vos vacances de bout en bout.
          </h1>

          <p className="mt-4 text-[15px] text-[var(--tx-2)] leading-[1.55] max-w-xl">
            Équipe IA multi-agents (lieux, vols &amp; trains, logements Airbnb et budget $ CAD) en
            cartes actionnables, itinéraires multimodaux, tracés Takeout &amp; GPX et mode
            hors-ligne complet.
          </p>

          <div className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="gsi-material-button g-float-btn g-focus"
            >
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{display: 'block'}}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isSigningIn ? 'Connexion en cours...' : 'Se connecter avec Google'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={onEnterOfflinePreview}
              data-testid="enter-offline-preview"
              className="h-[44px] inline-flex items-center justify-center gap-2 px-5 text-[14px] font-medium text-[var(--tx)] bg-[var(--surface)] hover:bg-[var(--surface-elevated)] rounded-full g-float-btn g-focus whitespace-nowrap shrink-0"
            >
              <WifiOff className="w-4 h-4 text-[var(--tx-3)]" />
              Carte locale hors-ligne
            </button>
          </div>

          {notice && (
            <p
              role="alert"
              className="mt-3 text-[13px] text-[var(--alert)] bg-[var(--alert-tint)] rounded-[12px] px-3.5 py-2.5 font-medium"
            >
              {notice}
            </p>
          )}

          {/* Balanced 3x1 HubPerso KPI facts strip */}
          <div className="mt-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5 g-stagger">
            {HERO_FACTS.map((fact) => (
              <div key={fact.value} className="hp-fact">
                <div className="font-head text-[15px] font-bold text-[var(--tx)] tabular-nums leading-snug">
                  {fact.value}
                </div>
                <div className="mt-1 text-[12.5px] text-[var(--tx-3)] leading-snug">
                  {fact.label}
                </div>
              </div>
            ))}
          </div>

          {/* Flat sober card + positive callout strip */}
          <div className="mt-3 hp-card p-4 space-y-3">
            <div className="hp-callout-pos flex items-center gap-2.5 text-[13px] font-medium">
              <VerifiedCheckIcon tone="green" className="w-4 h-4 shrink-0" />
              <span>Workspace connecté en lecture avec votre accord</span>
            </div>
            <div className="text-[13px] text-[var(--tx-2)] leading-relaxed flex flex-wrap gap-x-2 gap-y-1">
              {WORKSPACE_SERVICES.map((svc, idx) => (
                <React.Fragment key={svc}>
                  <span>{svc}</span>
                  {idx < WORKSPACE_SERVICES.length - 1 && (
                    <span aria-hidden="true" className="text-[var(--tx-3)]">
                      ·
                    </span>
                  )}
                </React.Fragment>
              ))}
            </div>
            <div className="pt-2.5 border-t border-[var(--divider)] text-[12.5px] text-[var(--tx-3)] flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Sync temps réel</span>
              <span>·</span>
              <span>Cache IndexedDB</span>
              <span>·</span>
              <span>Écosystème Meteoscope, FinanceAI &amp; DriveAI</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 flex min-w-0 g-view-enter">
          <div
            data-testid="landing-hero-card"
            className="group relative w-full min-h-[320px] lg:h-full rounded-[20px] overflow-hidden bg-[var(--surface)] transition-shadow duration-300 hover:shadow-[var(--shadow)]"
          >
            <img
              src="/src/assets/images/viamap_hero_atlas_1797870839107.jpg"
              alt="Vue aérienne topographique d'un col alpin et d'un lac turquoise"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover g-hero-zoom"
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  'linear-gradient(to top, rgba(15, 16, 18, 0.88) 0%, rgba(15, 16, 18, 0.24) 48%, transparent 100%)',
              }}
            />
            <div className="absolute bottom-0 inset-x-0 p-5 sm:p-6 text-[#E3E3E3]">
              <div className="flex items-center gap-2 text-[12.5px] text-[#A8C7FA] font-medium mb-1.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>Relief 3D · Routes API · Tracés Takeout &amp; GPX</span>
              </div>
              <p className="text-[14.5px] text-[#E3E3E3] leading-[1.5]">
                Vos trajets exacts avec dénivelé, vos billets Gmail et votre programme synchronisé
                dans Calendar.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
