import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultTripChecklist,
  computeDailyBudgetStats,
  computeDayTotalDistanceKm,
  computeLegDistanceKm,
  computePointsCentroid,
  computeTripCountdown,
  computeTripReadiness,
  formatDistanceShort,
  nextTravelMode,
} from './tripInsights';

describe('tripInsights pure trip planning calculations', () => {
  it('computes countdown badges for future, active, and past trips', () => {
    assert.deepEqual(computeTripCountdown('2026-12-26', '2026-12-30', '2026-12-21'), {
      label: 'J-5',
      tone: 'blue',
    });
    assert.deepEqual(computeTripCountdown('2026-12-21', '2026-12-25', '2026-12-21'), {
      label: "Départ aujourd'hui",
      tone: 'green',
    });
    assert.deepEqual(computeTripCountdown('2026-12-20', '2026-12-25', '2026-12-22'), {
      label: 'En cours · J3',
      tone: 'green',
    });
    assert.deepEqual(computeTripCountdown('2026-12-01', '2026-12-05', '2026-12-21'), {
      label: 'Passé',
      tone: 'neutral',
    });
  });

  it('computes readiness percentage and actionable next hint', () => {
    const empty = computeTripReadiness({
      waypointsCount: 0,
      coveredDays: 0,
      totalDays: 4,
      expensesCount: 0,
      checklistDone: 0,
      checklistTotal: 6,
      isCached: false,
    });
    assert.equal(empty.percent, 0);
    assert.match(empty.nextHint, /Programme IA/);

    const full = computeTripReadiness({
      waypointsCount: 5,
      coveredDays: 3,
      totalDays: 4,
      expensesCount: 4,
      checklistDone: 4,
      checklistTotal: 6,
      isCached: true,
    });
    assert.equal(full.percent, 100);
    assert.equal(full.completedChecks, 4);
  });

  it('computes Haversine leg distance, daily total, centroid zoom, and French formatting', () => {
    const chamonix = {lat: 45.9237, lng: 6.8694};
    const lacBlanc = {lat: 45.9806, lng: 6.8939};
    const argent = {lat: 45.9817, lng: 6.9277};
    const km = computeLegDistanceKm(chamonix, lacBlanc);
    assert.ok(km > 6 && km < 7.5, `Expected ~6.6 km, got ${km}`);
    assert.equal(formatDistanceShort(0.42), '400 m');
    assert.equal(formatDistanceShort(6.64), '6,6 km');
    assert.equal(formatDistanceShort(42.3), '42 km');

    const totalKm = computeDayTotalDistanceKm([chamonix, lacBlanc, argent]);
    assert.ok(totalKm > 8 && totalKm < 11, `Expected ~9.2 km, got ${totalKm}`);
    assert.equal(computeDayTotalDistanceKm([chamonix]), 0);

    const view = computePointsCentroid([chamonix, lacBlanc]);
    assert.ok(view !== null);
    assert.equal(view.zoom, 12);
    assert.ok(Math.abs(view.center.lat - 45.95215) < 0.001);
  });

  it('calculates daily budget spend, remaining allowance, and mode cycle', () => {
    const stats = computeDailyBudgetStats(400, 1000, 5);
    assert.equal(stats.perDaySpent, 80);
    assert.equal(stats.perDayRemaining, 120);
    assert.equal(stats.percentUsed, 40);
    assert.equal(stats.overBudget, false);

    assert.equal(nextTravelMode('WALKING'), 'HIKING');
    assert.equal(nextTravelMode('FLIGHT'), 'WALKING');
    assert.equal(buildDefaultTripChecklist('Lisbonne, Portugal').length, 6);
  });
});
