export const DEFAULT_CURRENCY = 'CAD';

export const SUPPORTED_CURRENCIES = [
  'CAD',
  'USD',
  'EUR',
  'CHF',
  'GBP',
  'JPY',
  'AUD',
  'MAD',
  'THB',
  'BRL',
  'NOK',
  'SEK',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

/**
 * Deterministic fallback FX table expressed as units per 1 EUR.
 * Overridden at runtime by live rates from GET /api/fx/rates.
 */
export const FALLBACK_RATES_EUR: Record<string, number> = {
  EUR: 1,
  USD: 1.09,
  CHF: 0.94,
  GBP: 0.84,
  JPY: 165.0,
  CAD: 1.49,
  AUD: 1.66,
  MAD: 10.8,
  THB: 37.5,
  BRL: 6.1,
  NOK: 11.6,
  SEK: 11.4,
};

export interface FxRatesSnapshot {
  base: string;
  rates: Record<string, number>;
  updatedAt: string;
  live: boolean;
}

export function formatCad(amount: number, decimals = 0): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted =
    decimals > 0
      ? safe.toFixed(decimals).replace('.', ',')
      : Math.round(safe).toLocaleString('fr-CA');
  return `${formatted} $ CAD`;
}

export function normalizeCurrencyCode(code?: string): string {
  const clean = (code || DEFAULT_CURRENCY).trim().toUpperCase();
  if (!clean) return DEFAULT_CURRENCY;
  if (clean === '€') return 'EUR';
  if (clean === '$') return 'USD';
  if (clean === '$ CA' || clean === '$ CAD' || clean === 'CA$') return 'CAD';
  if (clean === '£') return 'GBP';
  if (clean === '¥') return 'JPY';
  return clean.slice(0, 8);
}

/**
 * Converts an amount from `fromCurrency` to `toCurrency` using a map of rates
 * keyed by currency code relative to EUR (1 EUR = rates[code]).
 */
export function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  ratesEur: Record<string, number> = FALLBACK_RATES_EUR,
): number {
  const safeAmount = Number(amount);
  if (!Number.isFinite(safeAmount) || safeAmount === 0) return 0;

  const from = normalizeCurrencyCode(fromCurrency);
  const to = normalizeCurrencyCode(toCurrency);
  if (from === to) return Math.round(safeAmount * 100) / 100;

  const rateFrom = ratesEur[from] ?? FALLBACK_RATES_EUR[from];
  const rateTo = ratesEur[to] ?? FALLBACK_RATES_EUR[to];

  if (!rateFrom || !rateTo || rateFrom <= 0 || rateTo <= 0) {
    return Math.round(safeAmount * 100) / 100;
  }

  const inEur = safeAmount / rateFrom;
  const converted = inEur * rateTo;
  return Math.round(converted * 100) / 100;
}

export function formatExchangeRateBadge(
  fromCurrency: string,
  toCurrency: string,
  ratesEur: Record<string, number> = FALLBACK_RATES_EUR,
): string | null {
  const from = normalizeCurrencyCode(fromCurrency);
  const to = normalizeCurrencyCode(toCurrency);
  if (from === to) return null;
  const unit = convertCurrency(1, from, to, ratesEur);
  if (!Number.isFinite(unit) || unit <= 0) return null;
  const formatted =
    unit >= 10 ? unit.toFixed(1).replace('.', ',') : unit.toFixed(2).replace('.', ',');
  return `1 ${from} ≈ ${formatted} ${to}`;
}
