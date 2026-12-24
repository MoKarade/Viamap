import React, {useMemo} from 'react';
import {Cell, Pie, PieChart, ResponsiveContainer, Tooltip} from 'recharts';
import {PieChart as PieChartIcon} from 'lucide-react';
import type {Expense, ExpenseCategory} from '../types/travel';
import {aggregateExpensesByCategory, type CategoryExpenseSlice} from '../utils/budget';

interface ExpenseCategoryChartProps {
  expenses: Expense[];
  currency: string;
  fxRates?: Record<string, number>;
  selectedCategory: ExpenseCategory | null;
  onSelectCategory: (category: ExpenseCategory | null) => void;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{payload: CategoryExpenseSlice}>;
  currency: string;
}

const CategoryTooltip: React.FC<CustomTooltipProps> = ({active, payload, currency}) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  return (
    <div className="bg-[var(--surface)] border border-[var(--border-hi)] rounded-[12px] shadow-[var(--shadow)] px-3 py-2 text-[12px] pointer-events-none">
      <div className="flex items-center gap-1.5 font-semibold text-[var(--tx)]">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{backgroundColor: item.colorVar}}
        />
        <span>{item.label}</span>
      </div>
      <p className="text-[var(--tx-2)] tabular-nums mt-0.5">
        {item.amount.toFixed(2)} {currency} · {item.percentage.toFixed(0)} %
      </p>
    </div>
  );
};

export const ExpenseCategoryChart: React.FC<ExpenseCategoryChartProps> = ({
  expenses,
  currency,
  fxRates,
  selectedCategory,
  onSelectCategory,
}) => {
  const slices = useMemo(
    () => aggregateExpensesByCategory(expenses, currency, fxRates),
    [expenses, currency, fxRates],
  );
  const totalSpent = useMemo(
    () => slices.reduce((sum, s) => sum + s.amount, 0),
    [slices],
  );

  if (slices.length === 0) {
    return (
      <div
        data-testid="expense-category-chart-empty"
        className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-4 text-center space-y-1.5"
      >
        <PieChartIcon className="w-5 h-5 text-[var(--tx-3)] mx-auto" />
        <p className="text-[12px] text-[var(--tx-3)]">
          Ajoutez une dépense pour afficher la répartition par catégorie.
        </p>
      </div>
    );
  }

  const activeSlice = selectedCategory
    ? slices.find((s) => s.category === selectedCategory) ?? null
    : null;

  const toggleCategory = (cat: ExpenseCategory) => {
    onSelectCategory(selectedCategory === cat ? null : cat);
  };

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <div
      data-testid="expense-category-chart"
      className="bg-[var(--surface-2)] border border-[var(--border)] rounded-[20px] p-3.5 space-y-3 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--tx-3)]">
          Répartition par catégorie
        </span>
        {activeSlice && (
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className="px-2.5 py-0.5 text-[11px] font-medium text-[var(--blue)] bg-[var(--blue-bg)] rounded-full g-tap g-focus"
          >
            Tout afficher
          </button>
        )}
      </div>

      <div className="relative w-full h-[156px] min-w-0">
        <ResponsiveContainer width="100%" height={156}>
          <PieChart>
            <Pie
              data={slices}
              dataKey="amount"
              nameKey="label"
              cx="50%"
              cy="50%"
              startAngle={90}
              endAngle={-270}
              innerRadius={46}
              outerRadius={68}
              paddingAngle={slices.length > 1 ? 2 : 0}
              stroke="var(--surface-2)"
              strokeWidth={2}
              isAnimationActive={!prefersReducedMotion}
              animationBegin={0}
              animationDuration={380}
              animationEasing="ease-out"
              onClick={(_data, idx) => {
                const slice = slices[idx];
                if (slice) toggleCategory(slice.category);
              }}
              style={{cursor: 'pointer', outline: 'none'}}
            >
              {slices.map((slice) => {
                const dimmed = selectedCategory !== null && selectedCategory !== slice.category;
                return (
                  <Cell
                    key={slice.category}
                    fill={slice.colorVar}
                    fillOpacity={dimmed ? 0.3 : 1}
                  />
                );
              })}
            </Pie>
            <Tooltip
              content={<CategoryTooltip currency={currency} />}
              wrapperStyle={{zIndex: 20, outline: 'none'}}
            />
          </PieChart>
        </ResponsiveContainer>

        {/* Centered KPI inside the donut ring */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          <span className="font-head text-[15px] font-bold text-[var(--tx)] tabular-nums leading-tight">
            {(activeSlice ? activeSlice.amount : totalSpent).toFixed(0)} {currency}
          </span>
          <span className="text-[11px] text-[var(--tx-3)] truncate max-w-[90px] mt-0.5">
            {activeSlice ? activeSlice.label : 'Total'}
          </span>
        </div>
      </div>

      {/* Compact interactive category legend */}
      <ul className="space-y-1">
        {slices.map((slice) => {
          const isSelected = selectedCategory === slice.category;
          return (
            <li key={slice.category}>
              <button
                type="button"
                onClick={() => toggleCategory(slice.category)}
                aria-pressed={isSelected}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[12px] text-[12px] g-tap g-focus ${
                  isSelected
                    ? 'bg-[var(--blue-bg)] text-[var(--tx)]'
                    : 'hover:bg-[var(--surface-3)]/50 text-[var(--tx-2)]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{backgroundColor: slice.colorVar}}
                  />
                  <span className="font-medium text-[var(--tx)] truncate">{slice.label}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="text-[var(--tx-3)] text-[11px]">
                    {slice.percentage.toFixed(0)} %
                  </span>
                  <span className="font-semibold text-[var(--tx)]">
                    {slice.amount.toFixed(0)} {currency}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
