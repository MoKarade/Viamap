import type {Expense, ExpenseCategory} from '../types/travel';
import {convertCurrency, FALLBACK_RATES_EUR} from './currency';

export interface CategoryMeta {
  label: string;
  colorVar: string;
}

export interface CategoryExpenseSlice {
  category: ExpenseCategory;
  label: string;
  amount: number;
  percentage: number;
  colorVar: string;
}

// Exclusively mapped to @google (2026) CSS tokens (dark + light WCAG compliant)
export const EXPENSE_CATEGORY_META: Record<ExpenseCategory, CategoryMeta> = {
  lodging: {label: 'Hébergement', colorVar: 'var(--blue)'},
  transport: {label: 'Transport', colorVar: 'var(--green)'},
  flight: {label: 'Vols', colorVar: 'var(--purple)'},
  food: {label: 'Repas', colorVar: 'var(--amber)'},
  activity: {label: 'Activités', colorVar: 'var(--red)'},
  gear: {label: 'Matériel', colorVar: 'var(--blue-solid)'},
  other: {label: 'Autre', colorVar: 'var(--tx-3)'},
};

export function getExpenseCategoryLabel(category: ExpenseCategory): string {
  return EXPENSE_CATEGORY_META[category]?.label ?? 'Autre';
}

export function aggregateExpensesByCategory(
  expenses: Array<Pick<Expense, 'category' | 'amount'> & {currency?: string}>,
  targetCurrency?: string,
  fxRates: Record<string, number> = FALLBACK_RATES_EUR,
): CategoryExpenseSlice[] {
  const totals = new Map<ExpenseCategory, number>();

  for (const item of expenses) {
    const rawVal = Number(item.amount);
    if (!Number.isFinite(rawVal) || rawVal <= 0) continue;
    const val =
      targetCurrency && item.currency
        ? convertCurrency(rawVal, item.currency, targetCurrency, fxRates)
        : rawVal;
    const cat: ExpenseCategory = EXPENSE_CATEGORY_META[item.category] ? item.category : 'other';
    totals.set(cat, (totals.get(cat) ?? 0) + val);
  }

  const grandTotal = Array.from(totals.values()).reduce((sum, v) => sum + v, 0);
  if (grandTotal <= 0) return [];

  return Array.from(totals.entries())
    .map(([category, rawAmount]) => {
      const amount = Math.round(rawAmount * 100) / 100;
      const percentage = Math.round((rawAmount / grandTotal) * 1000) / 10;
      const meta = EXPENSE_CATEGORY_META[category];
      return {
        category,
        label: meta.label,
        amount,
        percentage,
        colorVar: meta.colorVar,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}
