import React from 'react';
import {AlertTriangle, RotateCcw} from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{children: React.ReactNode}, State> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Une erreur inattendue est survenue.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Viamap ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          friendly = `Accès base de données refusé (${parsed.operationType} sur ${parsed.path || 'collection'}) : ${parsed.error}`;
        }
      } catch {
        // Keep original message
      }

      return (
        <div className="min-h-screen bg-[var(--bg)] text-[var(--tx)] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[var(--surface)] border border-[var(--border)] rounded-[20px] p-6">
            <div className="flex items-center gap-3 text-[var(--red)] mb-3">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="font-head text-[17px] font-bold text-[var(--tx)]">
                Incident détecté
              </h2>
            </div>
            <p className="text-[14px] text-[var(--tx-2)] leading-relaxed mb-5 break-words">
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({hasError: false, message: ''});
                window.location.reload();
              }}
              className="inline-flex items-center gap-2 h-10 px-5 text-[14px] font-semibold bg-[var(--blue-solid)] text-[var(--on-blue)] rounded-full g-tap g-focus"
            >
              <RotateCcw className="w-4 h-4" />
              Recharger Viamap
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export class MapErrorBoundary extends React.Component<
  {children: React.ReactNode; onFallback?: () => void; label?: string; leftInsetPx?: number},
  {hasError: boolean; message: string}
> {
  constructor(props: {
    children: React.ReactNode;
    onFallback?: () => void;
    label?: string;
    leftInsetPx?: number;
  }) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error) {
    return {hasError: true, message: error?.message || 'Erreur de rendu cartographique.'};
  }

  componentDidCatch(error: Error) {
    console.warn('Viamap MapErrorBoundary:', error?.message);
    this.props.onFallback?.();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          data-testid="map-error-fallback"
          className="w-full h-full flex items-center justify-center bg-[var(--bg)] text-[var(--tx-2)] p-6 text-center"
          style={{
            paddingLeft:
              this.props.leftInsetPx && this.props.leftInsetPx > 0
                ? `${this.props.leftInsetPx + 24}px`
                : undefined,
          }}
        >
          <div className="max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-[16px] p-5 space-y-2">
            <p className="text-[13.5px] font-semibold text-[var(--tx)]">
              {this.props.label || 'Carte momentanément indisponible'}
            </p>
            <p className="text-[12px] text-[var(--tx-3)]">
              Vérifiez votre clé Google Maps ou réessayez. Toutes vos données de voyage et le Studio
              IA restent pleinement utilisables.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

