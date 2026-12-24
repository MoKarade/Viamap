import React, {useEffect} from 'react';
import {ShieldAlert, X} from 'lucide-react';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  details,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4 g-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-[20px] shadow-[var(--shadow)] overflow-hidden g-modal-in">
        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert
              className={`w-5 h-5 shrink-0 ${
                tone === 'danger' ? 'text-[var(--red)]' : 'text-[var(--blue)]'
              }`}
            />
            <h3
              id="confirm-dialog-title"
              className="font-head text-[16px] font-bold text-[var(--tx)] line-clamp-2"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Fermer la confirmation"
            className="p-1.5 text-[var(--tx-3)] hover:text-[var(--tx)] hover:bg-[var(--surface-2)] rounded-full g-tap g-focus"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-4 text-[14px] text-[var(--tx-2)] leading-relaxed">
          <p>{description}</p>
          {details && details.length > 0 && (
            <ul className="mt-3 space-y-1 bg-[var(--surface-2)] border border-[var(--border)] rounded-[12px] p-3 text-[12px] text-[var(--tx-2)]">
              {details.map((item, idx) => (
                <li key={idx} className="truncate">
                  • {item}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-[var(--surface-2)] border-t border-[var(--border)]">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="h-9 px-4 text-[13px] font-medium text-[var(--tx)] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hi)] rounded-full g-tap g-focus whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`h-9 px-4 text-[13px] font-semibold rounded-full g-tap g-focus whitespace-nowrap shrink-0 disabled:opacity-60 ${
              tone === 'danger'
                ? 'bg-[var(--red)] text-[#0F1012]'
                : 'bg-[var(--blue-solid)] text-[var(--on-blue)]'
            }`}
          >
            {busy ? 'Exécution...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
