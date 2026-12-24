import React, {useCallback, useEffect, useState} from 'react';
import {
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  estimateDetailedTripCostCad,
  USD_TO_CAD_ESTIMATE,
  type BudgetSummary,
} from '../utils/costGuard';
import {ECOSYSTEM_NOTES} from '../utils/ecosystemNotes';

interface BudgetGuardPanelProps {
  onBudgetChanged?: (summary: BudgetSummary) => void;
}

const CAP_PRESETS = [2, 5, 10];
const SIM_ITERATION_PRESETS = [25, 50, 100] as const;
const formatUsdAsCad = (usd: number, decimals = 2) =>
  `${(usd * USD_TO_CAD_ESTIMATE).toFixed(decimals)} $ CAD`;

export const BudgetGuardPanel: React.FC<BudgetGuardPanelProps> = ({onBudgetChanged}) => {
  const [summary, setSummary] = useState<BudgetSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [simIterations, setSimIterations] = useState<number>(50);
  const [simEcoMode, setSimEcoMode] = useState<boolean>(true);

  const loadBudget = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/budget');
      if (res.ok) {
        const data = (await res.json()) as BudgetSummary;
        setSummary(data);
        onBudgetChanged?.(data);
      }
    } finally {
      setLoading(false);
    }
  }, [onBudgetChanged]);

  useEffect(() => {
    void loadBudget();
  }, [loadBudget]);

  const updateBudget = async (patch: {
    monthlyCapUsd?: number;
    ecoMode?: boolean;
    resetCounters?: boolean;
  }) => {
    setSaving(true);
    try {
      const res = await fetch('/api/budget', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as BudgetSummary;
        setSummary(data);
        onBudgetChanged?.(data);
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="p-4 text-[13px] text-[var(--tx-3)] text-center">
        Chargement du suivi budget API...
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="p-4 text-[13px] text-[var(--tx-3)] text-center">
        Suivi indisponible hors-ligne.
      </div>
    );
  }

  const pct = Math.min(100, Math.max(0, summary.percentUsed));
  const barColor = summary.hardBlocked
    ? 'bg-[var(--red)]'
    : summary.strictConservation
      ? 'bg-[var(--amber)]'
      : 'bg-[var(--green)]';

  return (
    <div className="space-y-4 min-w-0" data-testid="budget-guard-panel">
      {/* Main Monthly Spend Card */}
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[18px] p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--tx-3)]">
              Estimation mois ({summary.monthKey})
            </p>
            <p className="font-head text-[24px] font-bold text-[var(--tx)] tabular-nums leading-tight mt-0.5">
              {formatUsdAsCad(summary.estimatedSpendUsd, 2)}
              <span className="text-[13px] font-medium text-[var(--tx-3)]">
                {' '}
                / {formatUsdAsCad(summary.monthlyCapUsd, 0)} max
              </span>
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              summary.hardBlocked
                ? 'bg-[var(--red-bg)] text-[var(--red)]'
                : 'bg-[var(--green-bg)] text-[var(--green)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {summary.hardBlocked ? 'Plafond bloqué' : 'Protégé'}
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-[var(--surface)] overflow-hidden border border-[var(--border)]">
          <div className={`h-full transition-all ${barColor}`} style={{width: `${pct}%`}} />
        </div>

        <p className="text-[12px] text-[var(--tx-2)] leading-snug">
          Météo, altitude et géocodage utilisent désormais des sources 100 % gratuites (Open-Meteo &amp;
          OpenStreetMap). L’IA utilise Gemini Flash en mode économique.
        </p>
      </div>

      {/* Monthly Cap Selector + Eco Toggle */}
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[18px] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12.5px] font-semibold text-[var(--tx)] flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-[var(--blue)]" />
            Plafond mensuel serveur
          </span>
          <div className="flex items-center gap-1">
            {CAP_PRESETS.map((cap) => (
              <button
                key={cap}
                type="button"
                disabled={saving}
                data-testid={`budget-cap-${cap}`}
                onClick={() => void updateBudget({monthlyCapUsd: cap})}
                className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold tabular-nums g-tap ${
                  Math.round(summary.monthlyCapUsd) === cap
                    ? 'bg-[var(--blue-solid)] text-[var(--on-blue)]'
                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)]'
                }`}
              >
                {Math.round(cap * USD_TO_CAD_ESTIMATE)} $ CAD
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border)] cursor-pointer">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-[var(--tx)] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[var(--green)]" />
              Mode Éco IA (recommandé)
            </p>
            <p className="text-[11px] text-[var(--tx-3)]">
              Limite les recherches web payantes à 1 par demande importante et coupe à 80 %.
            </p>
          </div>
          <input
            type="checkbox"
            checked={summary.ecoMode}
            disabled={saving}
            onChange={(e) => void updateBudget({ecoMode: e.target.checked})}
            className="w-4 h-4 accent-[var(--blue-solid)] shrink-0"
          />
        </label>
      </div>

      {/* Quotas & Free Thresholds */}
      <div className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[18px] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[12.5px] font-semibold text-[var(--tx)]">
            Quotas gratuits &amp; usage du mois
          </h3>
          <button
            type="button"
            onClick={() => void loadBudget()}
            className="text-[11px] text-[var(--blue)] hover:underline inline-flex items-center gap-1 g-tap"
          >
            <RefreshCw className="w-3 h-3" />
            Actualiser
          </button>
        </div>
        <div className="space-y-2">
          {summary.breakdown.map((item) => {
            const hasFree = item.freeLimit > 0;
            const freePct = hasFree
              ? Math.min(100, Math.round((item.count / item.freeLimit) * 100))
              : 0;
            return (
              <div
                key={item.key}
                className="bg-[var(--surface)] border border-[var(--border)] rounded-[12px] px-3 py-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="font-medium text-[var(--tx)] truncate">{item.labelFr}</span>
                  <span className="tabular-nums text-[var(--tx-2)] shrink-0">
                    {hasFree ? (
                      <>
                        {item.count} / {item.freeLimit.toLocaleString('fr-FR')} gratuits
                      </>
                    ) : (
                      <>
                        {item.count} appels ·{' '}
                        <strong className="text-[var(--tx)]">
                          {formatUsdAsCad(item.estimatedUsd, 2)}
                        </strong>
                      </>
                    )}
                  </span>
                </div>
                {hasFree && (
                  <div className="w-full h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className={`h-full ${freePct >= 85 ? 'bg-[var(--amber)]' : 'bg-[var(--blue)]'}`}
                      style={{width: `${freePct}%`}}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Interactive Per-Trip Cost Simulator ($ CAD) */}
      {(() => {
        const sim = estimateDetailedTripCostCad({
          iterations: simIterations,
          ecoMode: simEcoMode,
        });
        return (
          <div
            data-testid="trip-cost-simulator"
            className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[18px] p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[12.5px] font-semibold text-[var(--tx)]">
                  Simulateur : coût d’un voyage très travaillé
                </h3>
                <p className="text-[11px] text-[var(--tx-3)]">
                  Estimation réaliste en $ CAD selon le nombre d’allers-retours IA
                </p>
              </div>
              <span className="font-head text-[16px] font-bold text-[var(--green)] tabular-nums shrink-0">
                ~{sim.totalCad.toFixed(2)} $ CAD
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center gap-1 bg-[var(--surface)] border border-[var(--border)] rounded-[10px] p-1">
                {SIM_ITERATION_PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    data-testid={`sim-iter-${n}`}
                    onClick={() => setSimIterations(n)}
                    className={`h-7 px-2.5 rounded-[7px] text-[11px] font-semibold tabular-nums transition-colors g-tap ${
                      simIterations === n
                        ? 'bg-[var(--blue-bg)] text-[var(--blue)]'
                        : 'text-[var(--tx-2)] hover:text-[var(--tx)]'
                    }`}
                  >
                    {n} échanges
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="sim-mode-toggle"
                onClick={() => setSimEcoMode((v) => !v)}
                className={`h-8 px-3 rounded-[10px] border text-[11px] font-semibold transition-colors g-tap ${
                  simEcoMode
                    ? 'bg-[var(--green-bg)] border-[var(--green)]/40 text-[var(--green)]'
                    : 'bg-[var(--amber-bg)] border-[var(--amber)]/40 text-[var(--amber)]'
                }`}
              >
                {simEcoMode ? 'Mode Éco (Flash-Lite)' : 'Mode Standard (sans filtre)'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-[11px] tabular-nums">
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[10px] p-2">
                <p className="text-[var(--tx-3)]">IA ({sim.flashLiteTurns} Lite / {sim.flashTurns} Flash)</p>
                <p className="font-semibold text-[var(--tx)] mt-0.5">{sim.aiTokensCad.toFixed(2)} $ CAD</p>
              </div>
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[10px] p-2">
                <p className="text-[var(--tx-3)]">Vérifs Web/Maps ({sim.groundingCalls})</p>
                <p className="font-semibold text-[var(--tx)] mt-0.5">{sim.groundingCad.toFixed(2)} $ CAD</p>
              </div>
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[10px] p-2">
                <p className="text-[var(--tx-3)]">Earth 3D · Routes · Météo</p>
                <p className="font-semibold text-[var(--green)] mt-0.5">0,00 $ CAD</p>
              </div>
            </div>

            <p className="text-[11px] text-[var(--tx-2)] leading-relaxed">
              Avec <strong>5 $ CAD</strong> de crédits AI Studio, vous pouvez préparer et retravailler
              en profondeur environ <strong>{sim.tripsPer5Cad} voyages complets</strong> en{' '}
              {simEcoMode ? 'Mode Éco' : 'Mode Standard'}. Les cartes Earth 3D et les trajets routiers
              restent gratuits dans les quotas mensuels Google Maps.
            </p>
          </div>
        );
      })()}

      {/* Ironclad Google Cloud Billing Alert Tip + AI Studio Credits Link */}
      <div className="bg-[var(--blue-bg)]/50 border border-[var(--blue)]/30 rounded-[16px] p-3.5 space-y-2">
        <p className="text-[12px] font-semibold text-[var(--tx)] flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
          Crédits AI Studio &amp; double sécurité Google Cloud
        </p>
        <p className="text-[11.5px] text-[var(--tx-2)] leading-relaxed">
          Si vous voyez l’erreur <strong>402 (crédits prépayés épuisés)</strong>, rechargez un petit
          montant dans Google AI Studio Billing (ex. 5–7 $ CAD) et gardez le Mode Éco activé.
        </p>
        <div className="flex items-center flex-wrap gap-3">
          <a
            href="https://aistudio.google.com/billing"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--blue)] hover:underline"
          >
            Crédits AI Studio Billing
            <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="https://console.cloud.google.com/billing/budgets"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--tx-2)] hover:text-[var(--tx)] hover:underline"
          >
            Budgets Google Cloud
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Future Ecosystem Note — FinanceAI */}
      <div
        data-testid="ecosystem-note-financeai-guard"
        className="rounded-[12px] border border-dashed border-[var(--border-hi)] bg-[var(--surface-2)]/50 px-3 py-2 text-[11px] text-[var(--tx-2)]"
      >
        <strong className="text-[var(--tx)]">{ECOSYSTEM_NOTES.financeai.appName} :</strong>{' '}
        {ECOSYSTEM_NOTES.financeai.detailNote}
      </div>
    </div>
  );
};
