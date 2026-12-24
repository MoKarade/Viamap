import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  FastForward,
  FileEdit,
  Loader2,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  TrainFront,
} from 'lucide-react';
import type {ChatMessage, LatLngPoint, RouteEndpoint} from '../types/travel';
import {
  buildAutoApplyActions,
  buildSpecialistMissions,
  formatQuestionAnswersMessage,
  getSpecialistAgentMeta,
  summarizeAutoAppliedActions,
  type AgentAppAction,
  type AgentFinalBrief,
  type AgentFollowUpChip,
  type AgentQuickQuestion,
  type AgentRoleId,
  type DepartureOrigin,
  type SpecialistAgentId,
  type TravelArtifact,
  type TripOptionProposal,
  type TripOptionsArtifact,
} from '../utils/travelAgents';
import {formatCad} from '../utils/currency';
import {getTravelModeLabelFr} from '../utils/tripPlanner';
import {buildGoogleMapsPlaceUrl} from '../utils/tripSchedule';
import {AgentArtifactsView} from './AgentArtifactsView';
import {DepartureOriginBar} from './DepartureOriginBar';
import {SpectralSparkleIcon} from './GoogleIcons';

export interface ExternalAssistantRequest {
  id: number;
  prompt: string;
  mode?: 'planner' | 'maps' | 'search' | 'deep_think';
  agent?: AgentRoleId;
}

interface ConciergePanelProps {
  tripContextSummary: string;
  tripCurrency?: string;
  tripDestination?: string;
  tripStartDate?: string;
  tripEndDate?: string;
  weatherContext?: string;
  mapCenter: LatLngPoint;
  externalRequest?: ExternalAssistantRequest | null;
  onClearExternalRequest?: () => void;
  messages?: ChatMessage[];
  onMessagesChange?: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  activeAgent?: AgentRoleId;
  onActiveAgentChange?: (agent: AgentRoleId) => void;
  activeSpecialist?: SpecialistAgentId;
  selectedDestination?: RouteEndpoint | null;
  departureOrigin?: DepartureOrigin | null;
  gpsLoading?: boolean;
  onChangeDepartureOrigin?: (origin: DepartureOrigin) => void;
  onLocateDepartureGps?: () => void;
  showDepartureBar?: boolean;
  hideTitle?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onBeforeAutoApply?: (meta: {messageId: string; summary: string}) => void;
  canUndo?: boolean;
  onUndoLastAiChange?: () => void;
  onChooseTripOption?: (option: TripOptionProposal, asDraft: boolean) => Promise<void> | void;
  onExecuteAction: (action: AgentAppAction) => Promise<void>;
  onOpenPlan?: () => void;
  onOpenBudget?: () => void;
  onFitTripOnMap?: () => void;
  onSyncCalendar?: () => void;
}

const GUIDED_PLANNING_PROMPT =
  'Aide-moi à planifier un nouveau voyage sur-mesure (questions puis 3 options en $ CAD).';

const QUICK_EDIT_CHIPS: Array<{label: string; prompt: string}> = [
  {
    label: '+ Resto local',
    prompt:
      'Ajoute un excellent restaurant local bien placé dans le programme du jour 1 (prix en $ CAD).',
  },
  {
    label: 'Moins cher ($ CAD)',
    prompt:
      'Optimise ce voyage pour réduire le budget total en $ CAD tout en gardant les meilleures étapes.',
  },
  {
    label: 'Alléger',
    prompt:
      'Allège légèrement le rythme du programme pour avoir plus de temps libre à chaque étape.',
  },
  {
    label: 'Compléter trajets',
    prompt:
      'Vérifie et complète tous les trajets entre mon point de départ et chaque étape du voyage.',
  },
];

const DEEP_THINKING_STEPS = [
  'Analyse du budget ($ CAD), de la durée et du rythme',
  'Vérification des lieux, distances et trajets réels',
  'Conception de 3 itinéraires contrastés',
  'Équilibre des journées, coûts et compromis',
];

const QUICK_THINKING_STEPS = [
  'Analyse de votre demande...',
  'Ajustement du programme et du budget ($ CAD)...',
  'Mise à jour sur la carte 3D...',
];

export const DEFAULT_WELCOME_CHAT_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  stage: 'discover',
  content:
    'Je pose d’abord quelques questions sur votre temps, votre budget approximatif en $ CAD et vos envies, puis je conçois 3 options de voyage détaillées.',
  createdAt: new Date().toISOString(),
};

/** Safe inline bold formatter (**text**) without innerHTML */
function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--tx)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/** Clean, digestible formatter for AI replies (paragraphs, bullets, bold) */
const FormattedMessageText: React.FC<{text: string; isUser: boolean}> = ({text, isUser}) => {
  const blocks = useMemo(() => {
    const lines = text.split(/\r?\n/);
    const out: Array<{kind: 'p' | 'ul'; items: string[]}> = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const bulletMatch = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
      if (bulletMatch) {
        const last = out[out.length - 1];
        if (last && last.kind === 'ul') {
          last.items.push(bulletMatch[1]);
        } else {
          out.push({kind: 'ul', items: [bulletMatch[1]]});
        }
      } else {
        out.push({kind: 'p', items: [line]});
      }
    }
    return out;
  }, [text]);

  if (blocks.length === 0) return null;

  return (
    <div
      data-testid={isUser ? 'user-message' : 'agent-summary'}
      className="space-y-1.5 text-[13px] leading-relaxed text-[var(--tx)]"
    >
      {blocks.map((block, bIdx) =>
        block.kind === 'ul' ? (
          <ul key={bIdx} className="space-y-1 pl-4 list-disc marker:text-[var(--blue)]">
            {block.items.map((item, iIdx) => (
              <li key={iIdx}>{renderInlineBold(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={bIdx} className={bIdx === 0 && !isUser ? 'font-medium' : ''}>
            {renderInlineBold(block.items[0])}
          </p>
        ),
      )}
    </div>
  );
};

interface InteractiveQuestionsCardProps {
  messageId: string;
  questions: AgentQuickQuestion[];
  answeredChoices?: Record<string, string[]>;
  disabled?: boolean;
  onSubmitAnswers: (
    messageId: string,
    selections: Record<string, string[]>,
    formattedText: string,
    deepPlanning: boolean,
  ) => void;
  onSkipQuestions?: (messageId: string) => void;
}

const InteractiveQuestionsCard: React.FC<InteractiveQuestionsCardProps> = ({
  messageId,
  questions,
  answeredChoices,
  disabled,
  onSubmitAnswers,
  onSkipQuestions,
}) => {
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [customNote, setCustomNote] = useState('');
  const [stepIdx, setStepIdx] = useState(0);

  if (answeredChoices) {
    if (answeredChoices.__skipped) {
      return (
        <div
          data-testid="agent-questions-answered"
          className="pt-2 border-t border-[var(--border)]"
        >
          <p className="text-[11px] font-medium text-[var(--tx-3)]">
            Questions passées · génération directe de 3 brouillons
          </p>
        </div>
      );
    }
    const summaryPairs = questions
      .map((q) => {
        const picked = answeredChoices[q.id] ?? [];
        if (picked.length === 0) return null;
        return {
          q: q.question.replace(/[?:]+$/, '').trim(),
          a: picked.join(', '),
        };
      })
      .filter((x): x is {q: string; a: string} => x !== null);

    if (summaryPairs.length === 0) return null;

    return (
      <div
        data-testid="agent-questions-answered"
        className="pt-2 border-t border-[var(--border)] space-y-1"
      >
        <p className="text-[11px] font-medium text-[var(--tx-3)]">Vos critères enregistrés</p>
        <p className="text-[12px] text-[var(--tx-2)] leading-relaxed">
          {summaryPairs.map((pair) => pair.a).join(' · ')}
        </p>
      </div>
    );
  }

  const isSingleImmediate = questions.length === 1 && !questions[0].multiSelect;
  const safeStepIdx = Math.min(stepIdx, Math.max(0, questions.length - 1));
  const activeQ = questions[safeStepIdx];
  const activePicked = selections[activeQ.id] ?? [];
  const answeredCount = questions.filter((q) => (selections[q.id]?.length ?? 0) > 0).length;
  const isLastStep = safeStepIdx === questions.length - 1;
  const progressPct = Math.round(((safeStepIdx + 1) / Math.max(1, questions.length)) * 100);
  const isDeepInterview = questions.length >= 3;

  const handleToggleOption = (q: AgentQuickQuestion, opt: string) => {
    if (disabled) return;
    if (isSingleImmediate) {
      const next = {[q.id]: [opt]};
      const formatted = formatQuestionAnswersMessage(questions, next);
      onSubmitAnswers(messageId, next, formatted, false);
      return;
    }

    setSelections((prev) => {
      const current = prev[q.id] ?? [];
      if (q.multiSelect) {
        const exists = current.includes(opt);
        return {
          ...prev,
          [q.id]: exists ? current.filter((x) => x !== opt) : [...current, opt],
        };
      }
      const nextVal = current[0] === opt ? [] : [opt];
      return {
        ...prev,
        [q.id]: nextVal,
      };
    });

    if (!q.multiSelect && safeStepIdx < questions.length - 1) {
      setStepIdx((prev) => Math.min(prev + 1, questions.length - 1));
    }
  };

  const handleConfirmMulti = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    const formatted = formatQuestionAnswersMessage(questions, selections, customNote);
    if (!formatted) return;
    onSubmitAnswers(messageId, selections, formatted, isDeepInterview);
  };

  return (
    <form
      onSubmit={handleConfirmMulti}
      data-testid="agent-quick-questions"
      className="bg-[var(--surface)] border border-[var(--border-hi)] rounded-[16px] p-3.5 space-y-3 min-w-0"
    >
      {questions.length > 1 && (
        <div data-testid="quick-questions-stepper" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[var(--tx-2)] tabular-nums">
              Question {safeStepIdx + 1} sur {questions.length}
            </span>
            <div className="flex items-center gap-2.5">
              <span className="text-[var(--tx-3)] tabular-nums">
                {answeredCount} réponse{answeredCount > 1 ? 's' : ''}
              </span>
              {onSkipQuestions && (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid="skip-questions-btn"
                  onClick={() => onSkipQuestions(messageId)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--blue)] hover:underline g-tap disabled:opacity-40"
                >
                  <span>Passer</span>
                  <FastForward className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          <div className="h-1 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--blue-solid)] transition-all duration-300"
              style={{width: `${progressPct}%`}}
            />
          </div>
        </div>
      )}

      <div key={activeQ.id} className="space-y-2.5 min-w-0">
        <p className="text-[13.5px] font-semibold text-[var(--tx)] leading-snug">
          {activeQ.question}
          {activeQ.multiSelect && (
            <span className="ml-1.5 text-[11px] font-normal text-[var(--tx-3)]">
              (plusieurs choix possibles)
            </span>
          )}
        </p>
        <div className="flex items-center gap-1.5 flex-wrap">
          {activeQ.options.map((opt) => {
            const active = activePicked.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => handleToggleOption(activeQ, opt)}
                className={`min-h-[34px] px-3 py-1.5 rounded-[12px] text-[12px] font-medium border transition-colors g-tap g-focus text-left disabled:opacity-40 ${
                  active
                    ? 'bg-[var(--blue-bg)] border-[var(--blue)]/60 text-[var(--blue)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] hover:border-[var(--border-hi)]'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      </div>

      {!isSingleImmediate && (
        <div className="space-y-2 pt-2 border-t border-[var(--border)]">
          {isLastStep && (
            <input
              type="text"
              aria-label="Détails, envies ou contraintes supplémentaires"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Ajoutez vos envies, contraintes ou lieux rêvés (optionnel)..."
              className="w-full h-9 px-3 text-[16px] sm:text-[12px] text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] g-input"
            />
          )}

          <div className="flex items-center justify-between gap-2">
            {questions.length > 1 && safeStepIdx > 0 ? (
              <button
                type="button"
                onClick={() => setStepIdx((prev) => Math.max(0, prev - 1))}
                aria-label="Question précédente"
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--tx)] text-[11.5px] font-medium shrink-0 g-tap"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Retour
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-1.5">
              {onSkipQuestions && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSkipQuestions(messageId)}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11.5px] font-medium text-[var(--tx-3)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)] whitespace-nowrap g-tap disabled:opacity-40"
                >
                  <span>Passer tout</span>
                </button>
              )}
              {!isLastStep ? (
                <button
                  type="button"
                  onClick={() => setStepIdx((prev) => Math.min(questions.length - 1, prev + 1))}
                  data-testid="next-quick-question"
                  className="inline-flex items-center gap-1 h-8 px-3.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hi)] text-[var(--tx)] text-[12px] font-semibold whitespace-nowrap shrink-0 g-tap g-focus"
                >
                  <span>Suivant</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={disabled || (answeredCount === 0 && !customNote.trim())}
                  data-testid="submit-quick-answers"
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold whitespace-nowrap shrink-0 g-tap g-focus disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isDeepInterview ? 'Générer 3 brouillons' : 'Continuer'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </form>
  );
};

interface TripOptionsCompareCardProps {
  artifact: TripOptionsArtifact;
  disabled?: boolean;
  onChooseTripOption?: (option: TripOptionProposal, asDraft: boolean) => Promise<void> | void;
}

const TripOptionsCompareCard: React.FC<TripOptionsCompareCardProps> = ({
  artifact,
  disabled,
  onChooseTripOption,
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);

  const options = artifact.options;
  if (!options || options.length === 0) return null;

  const safeIdx = Math.min(selectedIdx, options.length - 1);
  const activeOption = options[safeIdx];

  const handleChoose = async (asDraft: boolean) => {
    if (!onChooseTripOption || applyingKey) return;
    const key = `${activeOption.id}:${asDraft ? 'draft' : 'plan'}`;
    setApplyingKey(key);
    try {
      await onChooseTripOption(activeOption, asDraft);
      setChosenId(activeOption.id);
    } finally {
      setApplyingKey(null);
    }
  };

  return (
    <div
      data-testid="trip-options-compare"
      className="bg-[var(--surface)] border border-[var(--border-hi)] rounded-[16px] p-3 space-y-3 min-w-0"
    >
      {/* Clean 3-Option Segmented Selector */}
      <div
        role="tablist"
        aria-label="Comparer les 3 options de voyage"
        className="grid grid-cols-3 gap-1 p-1 bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px]"
      >
        {options.map((opt, idx) => {
          const isSelected = idx === safeIdx;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`trip-option-tab-${idx}`}
              onClick={() => setSelectedIdx(idx)}
              className={`px-2 py-1.5 rounded-[9px] text-left transition-colors g-tap min-w-0 ${
                isSelected
                  ? 'bg-[var(--surface)] border border-[var(--border-hi)] text-[var(--tx)]'
                  : 'text-[var(--tx-2)] hover:text-[var(--tx)] border border-transparent'
              }`}
            >
              <span className="block text-[11px] font-bold truncate">Option {idx + 1}</span>
              <span className="block text-[10.5px] text-[var(--tx-3)] tabular-nums truncate">
                {formatCad(opt.totalBudgetCad)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Focused Detail View for Selected Option */}
      <div className="space-y-3 min-w-0" data-testid="trip-option-active">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[var(--blue)] uppercase tracking-wide truncate">
              {activeOption.angle}
            </p>
            <h4 className="font-head text-[15px] font-bold text-[var(--tx)] leading-snug mt-0.5">
              {activeOption.title}
            </h4>
            <p className="text-[11.5px] text-[var(--tx-3)] mt-0.5">
              {activeOption.destination} · {activeOption.durationDays} jour
              {activeOption.durationDays > 1 ? 's' : ''}
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="font-head text-[15px] font-bold text-[var(--tx)] tabular-nums">
              {formatCad(activeOption.totalBudgetCad)}
            </p>
            <p className="text-[10.5px] text-[var(--tx-3)]">budget estimé</p>
          </div>
        </div>

        {/* 4-column Clean CAD Breakdown */}
        <div className="grid grid-cols-4 gap-1.5 bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-2 text-center">
          {(
            [
              {label: 'Transport', value: activeOption.budgetBreakdown.transport},
              {label: 'Hôtel', value: activeOption.budgetBreakdown.lodging},
              {label: 'Repas', value: activeOption.budgetBreakdown.food},
              {label: 'Activités', value: activeOption.budgetBreakdown.activities},
            ] as const
          ).map((row) => (
            <div key={row.label} className="min-w-0">
              <p className="text-[10px] text-[var(--tx-3)] truncate">{row.label}</p>
              <p className="text-[11.5px] font-semibold text-[var(--tx)] tabular-nums truncate mt-0.5">
                {formatCad(row.value)}
              </p>
            </div>
          ))}
        </div>

        {/* Why it fits + Transport */}
        <div className="space-y-1.5 text-[12px] leading-relaxed">
          {activeOption.whyItFits && (
            <p className="text-[var(--tx)]">{activeOption.whyItFits}</p>
          )}
          {activeOption.transportSummary && (
            <p className="text-[var(--tx-2)] flex items-start gap-1.5">
              <TrainFront className="w-3.5 h-3.5 text-[var(--blue)] shrink-0 mt-0.5" />
              <span>{activeOption.transportSummary}</span>
            </p>
          )}
        </div>

        {/* Highlights + Honest Trade-off */}
        {activeOption.highlights.length > 0 && (
          <ul className="space-y-1 text-[12px] text-[var(--tx-2)]">
            {activeOption.highlights.slice(0, 3).map((item, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-[var(--green)] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}

        {activeOption.tradeOff && (
          <p className="text-[11.5px] text-[var(--tx-3)] bg-[var(--surface-2)] rounded-[10px] px-2.5 py-2">
            <span className="font-semibold text-[var(--tx-2)]">Compromis : </span>
            {activeOption.tradeOff}
          </p>
        )}

        {/* Expandable Day-by-Day Preview */}
        {activeOption.days.length > 0 && (
          <details className="group border-t border-[var(--border)] pt-2">
            <summary className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--tx-2)] hover:text-[var(--tx)] cursor-pointer select-none list-none">
              <span>
                Voir l’itinéraire détaillé ({activeOption.days.length} jour
                {activeOption.days.length > 1 ? 's' : ''})
              </span>
              <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-2 space-y-2.5 max-h-56 overflow-y-auto pr-1 panel-scroll">
              {activeOption.days.map((day) => (
                <div key={day.dayNumber} className="space-y-1">
                  <p className="text-[11.5px] font-bold text-[var(--tx)]">
                    Jour {day.dayNumber} — {day.theme}
                  </p>
                  <ul className="space-y-1 pl-2 border-l border-[var(--border-hi)]">
                    {day.stops.map((stop, sIdx) => (
                      <li
                        key={sIdx}
                        className="flex items-start justify-between gap-2 text-[11.5px] text-[var(--tx-2)] leading-snug"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-[var(--tx)]">
                            {stop.startTime ? `${stop.startTime} · ` : ''}
                            {stop.name}
                          </span>
                          <span className="text-[var(--tx-3)]">
                            {' '}
                            · {getTravelModeLabelFr(stop.travelMode)}
                            {stop.estimatedCost && stop.estimatedCost > 0
                              ? ` · ${formatCad(stop.estimatedCost)}`
                              : ''}
                          </span>
                        </div>
                        <a
                          href={buildGoogleMapsPlaceUrl({
                            name: `${stop.name} ${activeOption.destination}`,
                            lat: stop.lat,
                            lng: stop.lng,
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Ouvrir ${stop.name} sur Google Maps`}
                          className="text-[var(--tx-3)] hover:text-[var(--blue)] shrink-0 mt-0.5"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        )}

        {/* Clear Action Row */}
        {onChooseTripOption && (
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={disabled || Boolean(applyingKey)}
              data-testid="draft-trip-option-btn"
              onClick={() => void handleChoose(true)}
              className="flex-1 h-9 px-3 rounded-full bg-[var(--blue-solid)] text-[var(--on-blue)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 g-tap disabled:opacity-50"
            >
              {applyingKey === `${activeOption.id}:draft` ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileEdit className="w-3.5 h-3.5" />
              )}
              <span>Brouillon &amp; personnaliser</span>
            </button>
            <button
              type="button"
              disabled={disabled || Boolean(applyingKey)}
              data-testid="choose-trip-option-btn"
              onClick={() => void handleChoose(false)}
              className="h-9 px-3 rounded-full bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[var(--tx)] text-[12px] font-semibold inline-flex items-center gap-1 whitespace-nowrap g-tap disabled:opacity-50"
            >
              {applyingKey === `${activeOption.id}:plan` ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : chosenId === activeOption.id ? (
                <Check className="w-3.5 h-3.5 text-[var(--green)]" />
              ) : null}
              <span>{chosenId === activeOption.id ? 'Validé' : 'Valider'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

type BrowserSpeechRecognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

export const ConciergePanel: React.FC<ConciergePanelProps> = ({
  tripContextSummary,
  tripCurrency = 'CAD',
  tripDestination,
  tripStartDate,
  tripEndDate,
  weatherContext,
  mapCenter,
  externalRequest,
  onClearExternalRequest,
  messages: controlledMessages,
  onMessagesChange,
  activeSpecialist = 'planner',
  selectedDestination = null,
  departureOrigin,
  gpsLoading = false,
  onChangeDepartureOrigin,
  onLocateDepartureGps,
  showDepartureBar = false,
  hideTitle = false,
  onBusyChange,
  onBeforeAutoApply,
  canUndo = false,
  onUndoLastAiChange,
  onChooseTripOption,
  onExecuteAction,
  onOpenPlan,
  onOpenBudget,
  onFitTripOnMap,
  onSyncCalendar,
}) => {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isDeepThinking, setIsDeepThinking] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [workbenchSignal, setWorkbenchSignal] = useState<{messageId: string; seq: number} | null>(
    null,
  );
  const lastExternalIdRef = useRef<number>(0);
  const autoAppliedMsgIdsRef = useRef<Set<string>>(new Set());
  const abortControllerRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([
    DEFAULT_WELCOME_CHAT_MESSAGE,
  ]);
  const messages = onMessagesChange ? (controlledMessages ?? []) : (controlledMessages ?? localMessages);
  const setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>> =
    onMessagesChange ?? setLocalMessages;

  const feedRef = useRef<HTMLDivElement>(null);

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  const scrollFeedToBottom = () => {
    const el = feedRef.current;
    if (!el) return;
    el.scrollTo({top: el.scrollHeight, behavior: 'smooth'});
  };

  useEffect(() => {
    onBusyChange?.(loading);
  }, [loading, onBusyChange]);

  // Live elapsed-seconds timer during deliberate AI reflection
  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [loading]);

  // Auto-resize multi-line composer textarea cleanly (max 108px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  }, [input]);

  // Clean up speech recognition / fetch on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const handleStopRequest = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoading(false);
    setIsDeepThinking(false);
  };

  const toggleVoiceInput = () => {
    if (!speechSupported) return;
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechCtor) return;
    try {
      const rec = new SpeechCtor();
      rec.lang = 'fr-FR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const sendMessage = async (
    textOverride?: string,
    markAnswered?: {messageId: string; selections: Record<string, string[]>},
    historyOverride?: ChatMessage[],
    options?: {deepPlanning?: boolean; skipDiscovery?: boolean},
  ) => {
    const content = (textOverride ?? input).trim();
    if (!content || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
    };

    const sourceHistory = historyOverride ?? messages;
    const baseMessages = markAnswered
      ? sourceHistory.map((m) =>
          m.id === markAnswered.messageId
            ? {...m, answeredChoices: markAnswered.selections}
            : m,
        )
      : sourceHistory;

    const nextHistory = [...baseMessages, userMsg];
    const specialistMeta = getSpecialistAgentMeta(activeSpecialist);
    const userTurnNumber = nextHistory.filter((m) => m.role === 'user').length;
    const isPlannerDiscoveryTurn =
      activeSpecialist === 'planner' &&
      userTurnNumber === 1 &&
      !options?.skipDiscovery &&
      !markAnswered;
    const deepPlanning = isPlannerDiscoveryTurn
      ? false
      : Boolean(options?.deepPlanning || options?.skipDiscovery || specialistMeta.deepByDefault);

    setMessages(nextHistory);
    setInput('');
    setError(null);
    setIsDeepThinking(deepPlanning);
    setLoading(true);
    setElapsedSec(0);
    setTimeout(scrollFeedToBottom, 40);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({role: m.role, content: m.content}));

      const res = await fetch('/api/ai/agents', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          messages: apiMessages,
          specialist: activeSpecialist,
          selectedDestination: selectedDestination
            ? {
                label: selectedDestination.label,
                lat: selectedDestination.lat,
                lng: selectedDestination.lng,
              }
            : null,
          tripContext: tripContextSummary,
          tripStartDate: tripStartDate || '',
          tripEndDate: tripEndDate || '',
          weatherContext: weatherContext || '',
          coords: mapCenter,
          currency: tripCurrency,
          departureOrigin: departureOrigin || null,
          deepPlanning,
          skipDiscovery: Boolean(options?.skipDiscovery),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 402 || data?.code === 'BILLING_402') {
          setError(
            `BILLING_402::${data.error || 'Crédits prépayés AI Studio épuisés (402). Ajoutez des fonds dans Google AI Studio Billing puis réessayez.'}`,
          );
        } else {
          setError(data.error || "Erreur de l'assistant IA.");
        }
        return;
      }

      const artifacts = (Array.isArray(data.artifacts) ? data.artifacts : []) as TravelArtifact[];
      const actions = (Array.isArray(data.actions) ? data.actions : []) as AgentAppAction[];
      const msgId = `a_${Date.now()}`;

      let autoAppliedSummary = '';
      const autoActions = buildAutoApplyActions(artifacts, actions);
      if (autoActions.length > 0 && !autoAppliedMsgIdsRef.current.has(msgId)) {
        autoAppliedMsgIdsRef.current.add(msgId);
        const plannedSummary = summarizeAutoAppliedActions(autoActions) || 'Modification IA';
        onBeforeAutoApply?.({messageId: msgId, summary: plannedSummary});
        const executed: AgentAppAction[] = [];
        for (const act of autoActions) {
          try {
            await onExecuteAction(act);
            executed.push(act);
          } catch {
            // Continue applying remaining actions cleanly
          }
        }
        autoAppliedSummary = summarizeAutoAppliedActions(executed);
      }

      const assistantMsg: ChatMessage = {
        id: msgId,
        role: 'assistant',
        stage: data.stage || 'refine',
        content: data.summary || 'J’ai mis à jour votre voyage.',
        quickQuestions: Array.isArray(data.quickQuestions) ? data.quickQuestions : [],
        ...(data.finalBrief ? {finalBrief: data.finalBrief as AgentFinalBrief} : {}),
        ...(autoAppliedSummary ? {autoAppliedSummary} : {}),
        artifacts,
        actions,
        followUps: Array.isArray(data.followUps) ? data.followUps : [],
        thoughts: Array.isArray(data.thoughts) ? data.thoughts : [],
        citations: Array.isArray(data.citations) ? data.citations : [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      setTimeout(scrollFeedToBottom, 80);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Erreur réseau');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setLoading(false);
      setIsDeepThinking(false);
    }
  };

  const handleRetryLastTurn = () => {
    if (loading) return;
    const lastUserIdx = [...messages].map((m) => m.role).lastIndexOf('user');
    if (lastUserIdx === -1) return;
    const lastUserPrompt = messages[lastUserIdx].content;
    const trimmedHistory = messages.slice(0, lastUserIdx);
    void sendMessage(lastUserPrompt, undefined, trimmedHistory);
  };

  useEffect(() => {
    if (!externalRequest || externalRequest.id === lastExternalIdRef.current) return;
    lastExternalIdRef.current = externalRequest.id;
    onClearExternalRequest?.();
    void sendMessage(externalRequest.prompt, undefined, undefined, {
      deepPlanning: externalRequest.mode === 'deep_think',
    });
  }, [externalRequest]);

  const userTurns = messages.filter((m) => m.role === 'user').length;
  const visibleMessages = messages.filter((m) => !(messages.length <= 1 && m.id === 'welcome'));
  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');
  const latestArtifactMsg = [...messages]
    .reverse()
    .find(
      (m) =>
        m.role === 'assistant' &&
        Array.isArray(m.artifacts) &&
        (m.artifacts as TravelArtifact[]).some((a) => a.type !== 'trip_options'),
    );
  const latestArtifactCount =
    ((latestArtifactMsg?.artifacts ?? []) as TravelArtifact[]).filter(
      (a) => a.type !== 'trip_options',
    ).length;

  const specialistMeta = getSpecialistAgentMeta(activeSpecialist);
  const effectiveDestLabel = selectedDestination?.label || tripDestination || '';
  const specialistMissions = useMemo(
    () =>
      effectiveDestLabel
        ? buildSpecialistMissions(activeSpecialist, effectiveDestLabel, departureOrigin?.label)
        : [],
    [activeSpecialist, effectiveDestLabel, departureOrigin?.label],
  );

  const isFreshEmptyState = messages.length <= 1 && !loading;
  const showQuickEditBar =
    !loading &&
    activeSpecialist === 'planner' &&
    userTurns >= 1 &&
    lastAssistantMsg?.stage !== 'discover' &&
    lastAssistantMsg?.stage !== 'options';

  const deepStepIdx = Math.min(
    DEEP_THINKING_STEPS.length - 1,
    Math.floor(elapsedSec / 3.5),
  );
  const quickStepIdx = Math.min(
    QUICK_THINKING_STEPS.length - 1,
    Math.floor(elapsedSec / 2.2),
  );

  return (
    <div
      className="flex flex-col h-full min-h-0 space-y-2.5 min-w-0"
      data-testid="concierge-panel"
    >
      {/* Clean quiet header */}
      <div className="flex items-center justify-between gap-2 px-0.5 shrink-0 min-w-0">
        {!hideTitle ? (
          <div className="flex items-center gap-2 min-w-0">
            <SpectralSparkleIcon className="w-4 h-4 shrink-0" />
            <h2 className="font-head text-[15px] font-bold text-[var(--tx)] truncate">
              {specialistMeta.label}
            </h2>
          </div>
        ) : (
          <span className="text-[12px] text-[var(--tx-2)] flex items-center gap-1.5 truncate font-medium">
            <Compass className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
            <span className="truncate">
              {specialistMeta.label}
              {effectiveDestLabel ? ` · ${effectiveDestLabel.split(',')[0]}` : ' · $ CAD'}
            </span>
          </span>
        )}
        <div className="flex items-center gap-1.5 shrink-0">
          {latestArtifactMsg && latestArtifactCount > 0 && (
            <button
              type="button"
              data-testid="concierge-open-workbench-btn"
              onClick={() =>
                setWorkbenchSignal((prev) => ({
                  messageId: latestArtifactMsg.id,
                  seq: (prev?.seq ?? 0) + 1,
                }))
              }
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] text-[11px] font-semibold tabular-nums whitespace-nowrap g-tap g-focus"
            >
              <Maximize2 className="w-3 h-3" />
              Détails ({latestArtifactCount})
            </button>
          )}
          {userTurns > 0 && !loading && (
            <button
              type="button"
              onClick={() => {
                setMessages(onMessagesChange ? [] : [DEFAULT_WELCOME_CHAT_MESSAGE]);
                setError(null);
              }}
              aria-label="Nouvelle discussion"
              title="Nouvelle discussion"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--tx-3)] hover:text-[var(--tx)] shrink-0 g-tap"
            >
              <RotateCcw className="w-3 h-3" />
              Effacer
            </button>
          )}
        </div>
      </div>

      {/* Editable Departure Origin Bar when rendered in standalone drawer / mobile sheet */}
      {showDepartureBar && onChangeDepartureOrigin && onLocateDepartureGps && (
        <div className="shrink-0">
          <DepartureOriginBar
            departureOrigin={departureOrigin ?? null}
            gpsLoading={gpsLoading}
            compact
            onChangeDepartureOrigin={onChangeDepartureOrigin}
            onLocateDepartureGps={onLocateDepartureGps}
          />
        </div>
      )}

      {/* Conversation feed */}
      <div
        ref={feedRef}
        data-testid="concierge-feed"
        className="flex-1 overflow-y-auto panel-scroll space-y-3 pr-0.5 min-h-0"
      >
        {/* Calm, spacious empty state tailored to the active specialist & destination */}
        {isFreshEmptyState && (
          <div
            data-testid="concierge-calm-empty"
            className="flex flex-col justify-center min-h-[260px] px-1 py-6 space-y-5"
          >
            {activeSpecialist === 'planner' ? (
              <>
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--blue)]">
                    <SpectralSparkleIcon className="w-4 h-4" />
                    <span>
                      {effectiveDestLabel
                        ? `Planificateur · ${effectiveDestLabel.split(',')[0]} · $ CAD`
                        : 'Planification sur-mesure · $ CAD'}
                    </span>
                  </div>
                  <h3 className="font-head text-[20px] font-bold text-[var(--tx)] leading-snug">
                    {effectiveDestLabel
                      ? `Planifier ${effectiveDestLabel.split(',')[0]}`
                      : 'Planifier votre voyage'}
                  </h3>
                  <p className="text-[12.5px] text-[var(--tx-2)] leading-relaxed">
                    Quelques questions rapides (budget $ CAD, style, rythme) puis 3 brouillons personnalisables.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    data-testid="start-guided-planning-btn"
                    onClick={() =>
                      void sendMessage(
                        effectiveDestLabel
                          ? `Aide-moi à planifier un voyage sur-mesure à ${effectiveDestLabel} (questions détaillées puis 3 brouillons en $ CAD).`
                          : GUIDED_PLANNING_PROMPT,
                      )
                    }
                    className="w-full h-11 px-4 rounded-[12px] bg-[var(--blue-solid)] text-[var(--on-blue)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 g-tap g-focus"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Démarrer les questions → 3 brouillons</span>
                  </button>

                  {specialistMissions.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        void sendMessage(specialistMissions[1].prompt, undefined, undefined, {
                          deepPlanning: true,
                          skipDiscovery: true,
                        })
                      }
                      className="w-full text-left px-3.5 py-2.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-hi)] text-[12.5px] font-medium text-[var(--tx-2)] hover:text-[var(--tx)] transition-colors g-tap"
                    >
                      {specialistMissions[1].label} (passer les questions)
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold text-[var(--blue)]">
                    Agent dédié · {effectiveDestLabel.split(',')[0] || 'Destination'} · $ CAD
                  </p>
                  <h3 className="font-head text-[20px] font-bold text-[var(--tx)] leading-snug">
                    {specialistMeta.label}
                  </h3>
                  <p className="text-[13.5px] text-[var(--tx-2)] leading-relaxed">
                    {specialistMeta.tagline}
                  </p>
                </div>

                {specialistMissions.length > 0 && (
                  <div className="space-y-2" data-testid="specialist-missions-list">
                    <p className="text-[11.5px] font-medium text-[var(--tx-3)]">
                      Recherches rapides pour {effectiveDestLabel.split(',')[0]}
                    </p>
                    {specialistMissions.map((mission, idx) => (
                      <button
                        key={mission.label}
                        type="button"
                        data-testid={`specialist-mission-${idx}`}
                        onClick={() => void sendMessage(mission.prompt)}
                        className="w-full text-left px-4 py-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--blue)]/60 text-[13px] font-medium text-[var(--tx)] flex items-center justify-between gap-3 transition-colors g-tap g-focus"
                      >
                        <span>{mission.label}</span>
                        <ChevronRight className="w-4 h-4 text-[var(--tx-3)] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {visibleMessages.map((msg, msgIdx) => {
          const isUser = msg.role === 'user';
          const isLatestAssistant = !isUser && msgIdx === visibleMessages.length - 1;
          const artifacts = (msg.artifacts ?? []) as TravelArtifact[];
          const tripOptionsArtifact = artifacts.find(
            (a): a is TripOptionsArtifact => a.type === 'trip_options',
          );
          const otherArtifacts = artifacts.filter((a) => a.type !== 'trip_options');
          const actions = (msg.actions ?? []) as AgentAppAction[];
          const followUps = (msg.followUps ?? []) as AgentFollowUpChip[];
          const quickQuestions = (msg.quickQuestions ?? []) as AgentQuickQuestion[];
          const finalBrief = msg.finalBrief as AgentFinalBrief | undefined;

          return (
            <div
              key={msg.id}
              className={`rounded-[16px] p-3.5 space-y-2.5 min-w-0 ${
                isUser
                  ? 'bg-[var(--blue-bg)] text-[var(--tx)] border border-[var(--blue)]/30 ml-8'
                  : 'bg-[var(--surface-2)] border border-[var(--border)] text-[var(--tx)]'
              }`}
            >
              <FormattedMessageText text={msg.content} isUser={isUser} />

              {!isUser && quickQuestions.length > 0 && (
                <InteractiveQuestionsCard
                  messageId={msg.id}
                  questions={quickQuestions}
                  answeredChoices={msg.answeredChoices}
                  disabled={loading}
                  onSubmitAnswers={(mId, selections, formattedText, deepPlanning) =>
                    void sendMessage(
                      formattedText,
                      {messageId: mId, selections},
                      undefined,
                      {deepPlanning},
                    )
                  }
                  onSkipQuestions={(mId) =>
                    void sendMessage(
                      'Passer les questions : génère directement 3 brouillons de voyage contrastés en $ CAD.',
                      {messageId: mId, selections: {__skipped: ['Passé']}},
                      undefined,
                      {deepPlanning: true, skipDiscovery: true},
                    )
                  }
                />
              )}

              {!isUser && tripOptionsArtifact && (
                <TripOptionsCompareCard
                  artifact={tripOptionsArtifact}
                  disabled={loading}
                  onChooseTripOption={onChooseTripOption}
                />
              )}

              {!isUser &&
                (otherArtifacts.length > 0 ||
                  actions.length > 0 ||
                  finalBrief ||
                  Boolean(msg.autoAppliedSummary) ||
                  (isLatestAssistant &&
                    followUps.length > 0 &&
                    !tripOptionsArtifact &&
                    !(quickQuestions.length > 0 && !msg.answeredChoices))) && (
                  <AgentArtifactsView
                    messageId={msg.id}
                    artifacts={otherArtifacts}
                    actions={actions}
                    followUps={
                      isLatestAssistant &&
                      !tripOptionsArtifact &&
                      !(quickQuestions.length > 0 && !msg.answeredChoices)
                        ? followUps
                        : []
                    }
                    finalBrief={finalBrief}
                    stage={msg.stage}
                    autoAppliedSummary={msg.autoAppliedSummary}
                    canUndo={Boolean(canUndo && isLatestAssistant && msg.autoAppliedSummary)}
                    onUndoLastAiChange={onUndoLastAiChange}
                    tripDestination={tripDestination}
                    tripCurrency={tripCurrency}
                    tripStartDate={tripStartDate}
                    tripEndDate={tripEndDate}
                    openWorkbenchSignal={
                      workbenchSignal?.messageId === msg.id ? workbenchSignal.seq : 0
                    }
                    onExecuteAction={onExecuteAction}
                    onSendFollowUp={(prompt) => void sendMessage(prompt)}
                    onOpenPlan={onOpenPlan}
                    onOpenBudget={onOpenBudget}
                    onFitTripOnMap={onFitTripOnMap}
                    onSyncCalendar={onSyncCalendar}
                  />
                )}

              <div className="flex items-center justify-between gap-2">
                {!isUser && msg.citations && msg.citations.length > 0 ? (
                  <details className="tech-details">
                    <summary className="text-[11px] text-[var(--tx-3)] cursor-pointer select-none">
                      Sources ({msg.citations.length})
                    </summary>
                    <ul className="mt-1.5 space-y-1">
                      {msg.citations.slice(0, 6).map((c, idx) => (
                        <li key={idx} className="text-[11px] truncate">
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--blue)] hover:underline inline-flex items-center gap-1 font-medium"
                          >
                            {c.kind === 'place' ? (
                              <MapPin className="w-3 h-3 shrink-0" />
                            ) : (
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            )}
                            <span className="truncate">{c.title}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <span />
                )}

                {isLatestAssistant && msg.id !== 'welcome' && !loading && userTurns > 0 && (
                  <button
                    type="button"
                    onClick={handleRetryLastTurn}
                    title="Régénérer cette réponse"
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--tx-3)] hover:text-[var(--tx)] g-tap"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Régénérer
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* Deliberate Reflection Progress Card */}
        {loading && (
          <div
            data-testid="concierge-loading"
            className="bg-[var(--surface-2)] border border-[var(--border-hi)] rounded-[16px] p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--blue)] shrink-0" />
                <span className="text-[12.5px] font-semibold text-[var(--tx)] truncate">
                  {isDeepThinking ? 'Réflexion approfondie' : QUICK_THINKING_STEPS[quickStepIdx]}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--tx-3)] tabular-nums">
                  <Clock className="w-3 h-3" />
                  {elapsedSec} s
                </span>
                <button
                  type="button"
                  data-testid="concierge-stop-btn"
                  onClick={handleStopRequest}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--tx-2)] hover:text-[var(--red)] text-[11px] font-semibold g-tap"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  Arrêter
                </button>
              </div>
            </div>

            {isDeepThinking && (
              <ul className="space-y-1.5 pt-1 border-t border-[var(--border)]">
                {(activeSpecialist === 'planner'
                  ? DEEP_THINKING_STEPS
                  : [
                      `Analyse dédiée · ${specialistMeta.label}`,
                      `Vérification terrain et prix en $ CAD (${effectiveDestLabel.split(',')[0] || 'destination'})`,
                      'Tri des meilleures options et alternatives locales',
                      'Synthèse claire et actionnable',
                    ]
                ).map((step, idx) => {
                  const done = idx < deepStepIdx;
                  const active = idx === deepStepIdx;
                  return (
                    <li
                      key={step}
                      className={`flex items-center gap-2 text-[11.5px] transition-colors ${
                        done
                          ? 'text-[var(--green)]'
                          : active
                            ? 'text-[var(--tx)] font-medium'
                            : 'text-[var(--tx-3)]'
                      }`}
                    >
                      {done ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : active ? (
                        <span className="w-2 h-2 rounded-full bg-[var(--blue-solid)] animate-pulse ml-0.5 mr-1 shrink-0" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--border-hi)] ml-1 mr-1 shrink-0" />
                      )}
                      <span className="truncate">{step}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          data-testid="concierge-error-banner"
          className="text-[12px] text-[var(--red)] bg-[var(--red-bg)] border border-[var(--border)] rounded-[12px] p-2.5 shrink-0 space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 break-words leading-snug">
              {error.startsWith('BILLING_402::') ? error.replace('BILLING_402::', '') : error}
            </span>
            {userTurns > 0 && (
              <button
                type="button"
                onClick={handleRetryLastTurn}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--surface)] text-[var(--tx)] text-[11px] font-semibold shrink-0 g-tap"
              >
                <RefreshCw className="w-3 h-3" />
                Réessayer
              </button>
            )}
          </div>
          {error.startsWith('BILLING_402::') && (
            <div className="flex items-center flex-wrap gap-2 pt-1 border-t border-[var(--red)]/20">
              <a
                href="https://aistudio.google.com/billing"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="billing-402-link"
                className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[var(--surface)] border border-[var(--border-hi)] text-[var(--blue)] text-[11px] font-semibold g-tap"
              >
                <ExternalLink className="w-3 h-3" />
                Ouvrir AI Studio Billing
              </a>
              <span className="text-[11px] text-[var(--tx-2)]">
                Mode Éco actif (~0,45 $ CAD / voyage très travaillé)
              </span>
            </div>
          )}
        </div>
      )}

      {/* Subtle quick edit chips — ONLY when actively refining a chosen trip (never during calm empty/interview/options stages) */}
      {showQuickEditBar && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 shrink-0"
          data-testid="concierge-quick-chips"
        >
          {QUICK_EDIT_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => void sendMessage(chip.prompt)}
              className="h-7 px-2.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border)] text-[11px] font-medium text-[var(--tx-2)] hover:text-[var(--tx)] whitespace-nowrap shrink-0 g-tap"
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}

      {/* Auto-growing multi-line composer + optional free fr-FR voice dictation */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="flex items-end gap-1.5 shrink-0 bg-[var(--surface-2)] border border-[var(--border)] focus-within:border-[var(--blue)]/60 rounded-[20px] p-1.5 pl-3 transition-colors"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          aria-label="Discuter avec l'assistant Viamap"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder={specialistMeta.placeholder}
          className="flex-1 min-w-0 py-1.5 text-[16px] sm:text-[13px] leading-snug text-[var(--tx)] placeholder:text-[var(--tx-3)] bg-transparent resize-none outline-none max-h-[108px]"
        />
        {speechSupported && (
          <button
            type="button"
            onClick={toggleVoiceInput}
            aria-label={listening ? 'Arrêter la dictée vocale' : 'Dicter à la voix'}
            title={listening ? 'Arrêter la dictée' : 'Dictée vocale (FR)'}
            className={`w-9 h-9 rounded-full shrink-0 inline-flex items-center justify-center g-tap g-focus transition-colors ${
              listening
                ? 'bg-[var(--red-bg)] text-[var(--red)] animate-pulse'
                : 'text-[var(--tx-3)] hover:text-[var(--tx)] hover:bg-[var(--surface)]'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label="Envoyer"
          className="w-9 h-9 bg-[var(--blue-solid)] text-[var(--on-blue)] disabled:opacity-40 rounded-full shrink-0 inline-flex items-center justify-center g-tap g-focus"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
