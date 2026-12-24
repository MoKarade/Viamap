import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertCurrency,
  FALLBACK_RATES_EUR,
  formatExchangeRateBadge,
  normalizeCurrencyCode,
} from './currency';
import {aggregateExpensesByCategory} from './budget';

test('normalizeCurrencyCode handles symbols and casing', () => {
  assert.equal(normalizeCurrencyCode('€'), 'EUR');
  assert.equal(normalizeCurrencyCode('$'), 'USD');
  assert.equal(normalizeCurrencyCode(' usd '), 'USD');
  assert.equal(normalizeCurrencyCode('¥'), 'JPY');
});

test('convertCurrency converts foreign currencies accurately via EUR base', () => {
  const rates = {EUR: 1, USD: 1.1, JPY: 165, CHF: 0.95};
  assert.equal(convertCurrency(110, 'USD', 'EUR', rates), 100);
  assert.equal(convertCurrency(100, 'EUR', 'USD', rates), 110);
  assert.equal(convertCurrency(16500, 'JPY', 'EUR', rates), 100);
  assert.equal(convertCurrency(50, 'EUR', 'EUR', rates), 50);
  assert.equal(convertCurrency(0, 'USD', 'EUR', rates), 0);
});

test('formatExchangeRateBadge returns null for same currency and formatted string otherwise', () => {
  assert.equal(formatExchangeRateBadge('EUR', 'EUR', FALLBACK_RATES_EUR), null);
  const badge = formatExchangeRateBadge('USD', 'EUR', {EUR: 1, USD: 1.09});
  assert.ok(badge && badge.startsWith('1 USD ≈ ') && badge.endsWith(' EUR'));
});

test('aggregateExpensesByCategory converts multi-currency expenses into targetCurrency', () => {
  const rates = {EUR: 1, USD: 1.1, JPY: 165};
  const slices = aggregateExpensesByCategory(
    [
      {category: 'lodging', amount: 110, currency: 'USD'}, // 100 EUR
      {category: 'food', amount: 16500, currency: 'JPY'}, // 100 EUR
      {category: 'transport', amount: 50, currency: 'EUR'}, // 50 EUR
    ],
    'EUR',
    rates,
  );
  assert.equal(slices.length, 3);
  const lodging = slices.find((s) => s.category === 'lodging');
  const food = slices.find((s) => s.category === 'food');
  const transport = slices.find((s) => s.category === 'transport');
  assert.equal(lodging?.amount, 100);
  assert.equal(food?.amount, 100);
  assert.equal(transport?.amount, 50);
  assert.equal(lodging?.percentage, 40);
});
