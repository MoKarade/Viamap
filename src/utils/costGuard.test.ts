import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSpendMetric,
  computeBudgetSummary,
  createDefaultBudgetState,
  normalizeBudgetState,
  recordMetricUsage,
  shouldUsePaidGroundingInEcoMode,
} from './costGuard';

test('Google Maps 3D loads and Places stay $0 inside free monthly tiers', () => {
  let state = createDefaultBudgetState('2026-12', 5);
  state = recordMetricUsage(state, 'maps_3d_load', 450);
  state = recordMetricUsage(state, 'maps_routes', 250);
  state = recordMetricUsage(state, 'maps_place_details', 120);

  const summary = computeBudgetSummary(state);
  assert.equal(summary.estimatedSpendUsd, 0);
  assert.equal(summary.hardBlocked, false);
  assert.equal(summary.remainingUsd, 5);
});

test('Cost guard enters strict conservation at 80% and hard-blocks at $5 cap', () => {
  let state = createDefaultBudgetState('2026-12', 5);
  // 115 grounding calls * $0.035 = $4.025 (>= 80% of $5)
  state = recordMetricUsage(state, 'ai_grounding', 115);

  const midCheck = canSpendMetric(state, 'ai_grounding', 1);
  assert.equal(midCheck.summary.strictConservation, true);
  assert.equal(midCheck.allowed, false);

  // Regular Gemini Flash chat ($0.0025) is still allowed while under $5
  const chatCheck = canSpendMetric(state, 'ai_chat', 1);
  assert.equal(chatCheck.allowed, true);

  // Push past $5.00 cap
  state = recordMetricUsage(state, 'ai_chat', 400);
  const blocked = canSpendMetric(state, 'ai_chat', 1);
  assert.equal(blocked.summary.hardBlocked, true);
  assert.equal(blocked.allowed, false);

  // Free Maps tier calls remain allowed even when paid spend hits $5
  const freeMapsCheck = canSpendMetric(state, 'maps_3d_load', 1);
  assert.equal(freeMapsCheck.allowed, true);
});

test('Month rollover resets usage counts while preserving custom cap and ecoMode', () => {
  const prev = recordMetricUsage(createDefaultBudgetState('2026-11', 3), 'ai_chat', 50);
  prev.ecoMode = true;
  const rolled = normalizeBudgetState(prev, '2026-12');
  assert.equal(rolled.monthKey, '2026-12');
  assert.equal(rolled.monthlyCapUsd, 3);
  assert.equal(rolled.counts.ai_chat, 0);
});

test('shouldUsePaidGroundingInEcoMode skips grounding on simple trip edits and limits to 1 source', () => {
  assert.equal(
    shouldUsePaidGroundingInEcoMode('Retire l’étape 2 et allège le rythme', 2, true, false),
    'none',
  );
  assert.equal(
    shouldUsePaidGroundingInEcoMode('Compare les prix TGV et avion depuis Lyon', 1, true, false),
    'search',
  );
  assert.equal(
    shouldUsePaidGroundingInEcoMode('Ajoute un bon resto savoyard à Chamonix', 2, true, false),
    'maps',
  );
  assert.equal(
    shouldUsePaidGroundingInEcoMode('Compare les prix TGV et avion depuis Lyon', 1, true, true),
    'none',
  );
});

test('estimateDetailedTripCostCad shows Eco mode keeps heavily worked trips well under $1 CAD', async () => {
  const {estimateDetailedTripCostCad} = await import('./costGuard');
  const eco50 = estimateDetailedTripCostCad({iterations: 50, ecoMode: true});
  const std50 = estimateDetailedTripCostCad({iterations: 50, ecoMode: false});
  const eco100 = estimateDetailedTripCostCad({iterations: 100, ecoMode: true});

  assert.equal(eco50.mapsAndWeatherCad, 0);
  assert.ok(eco50.totalCad > 0.1 && eco50.totalCad < 0.75, `eco50=${eco50.totalCad}`);
  assert.ok(std50.totalCad > eco50.totalCad * 3, `std50=${std50.totalCad} vs eco50=${eco50.totalCad}`);
  assert.ok(eco100.totalCad < 1.0, `eco100=${eco100.totalCad}`);
  assert.ok(eco50.tripsPer5Cad >= 8);
});

