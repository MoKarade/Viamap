import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arePathsVisuallyDistinct,
  buildBowedFlightAlternativePath,
  buildModeComparisonStrip,
  buildTravelModeOptions,
  getRouteOptionColor,
  hasSparseStraightJumps,
  normalizeModeDurationMillis,
} from './routeOptions';

test('normalizeModeDurationMillis fixes bike vs car identical duration when DRIVING fallback or car speed leaks into BICYCLING', () => {
  const car = normalizeModeDurationMillis('DRIVING', 'DRIVING', 100_000, 4_200_000);
  const bikeFallback = normalizeModeDurationMillis('BICYCLING', 'DRIVING', 100_000, 4_200_000);
  const bikeLeakedSpeed = normalizeModeDurationMillis('BICYCLING', 'BICYCLING', 100_000, 4_200_000);

  assert.equal(car.wasRecalculated, false);
  assert.equal(bikeFallback.wasRecalculated, true);
  assert.equal(bikeLeakedSpeed.wasRecalculated, true);
  assert.ok(
    bikeFallback.durationMillis >= car.durationMillis * 3.5,
    `Expected bike (${bikeFallback.durationMillis}ms) to be >= 3.5x car (${car.durationMillis}ms)`,
  );
  assert.equal(bikeFallback.durationMillis, bikeLeakedSpeed.durationMillis);
});

test('normalizeModeDurationMillis enforces realistic walking and hiking speeds when street snapping uses BICYCLING/DRIVING', () => {
  const walk = normalizeModeDurationMillis('WALKING', 'BICYCLING', 10_000, 2_040_000);
  assert.equal(walk.wasRecalculated, true);
  assert.ok(walk.durationMillis >= 115 * 60_000 && walk.durationMillis <= 135 * 60_000);

  const hike = normalizeModeDurationMillis('HIKING', 'WALKING', 10_000, 120 * 60_000, 600);
  assert.ok(hike.durationMillis > walk.durationMillis);
});

test('buildTravelModeOptions produces multiple distinct options with CAD prices and breakdowns for every mode', () => {
  const modes = ['DRIVING', 'TRANSIT', 'BICYCLING', 'WALKING', 'HIKING', 'FLIGHT'] as const;
  for (const mode of modes) {
    const distM = mode === 'FLIGHT' ? 5_200_000 : mode === 'WALKING' || mode === 'HIKING' ? 8_000 : 120_000;
    const rawMs = mode === 'FLIGHT' ? 7 * 3_600_000 : 75 * 60_000;
    const opts = buildTravelModeOptions({
      travelMode: mode,
      primaryDistanceMeters: distM,
      primaryDurationMillis: rawMs,
      usedSdkMode: mode === 'BICYCLING' ? 'DRIVING' : mode,
      elevationGainM: mode === 'BICYCLING' || mode === 'HIKING' || mode === 'WALKING' ? 320 : undefined,
    });

    assert.ok(opts.length >= 2, `Expected >= 2 options for ${mode}, got ${opts.length}`);
    for (const opt of opts) {
      assert.ok(opt.title.length > 0);
      assert.ok(opt.costLabel.length > 0);
      assert.ok(opt.durationMillis > 0);
      assert.ok(Array.isArray(opt.costBreakdown) && opt.costBreakdown.length >= 1);
    }
  }

  // Unified WALKING/HIKING returns walk-direct, walk-hike (Randonnée), and walk-fast
  const walkHikeOpts = buildTravelModeOptions({
    travelMode: 'WALKING',
    primaryDistanceMeters: 10_000,
    primaryDurationMillis: 125 * 60_000,
    usedSdkMode: 'WALKING',
    elevationGainM: 420,
  });
  assert.equal(walkHikeOpts.length, 3);
  assert.equal(walkHikeOpts[0].id, 'walk-direct');
  assert.equal(walkHikeOpts[1].id, 'walk-hike');
  assert.ok(walkHikeOpts[1].title.includes('Randonnée'));
  assert.equal(walkHikeOpts[2].id, 'walk-fast');
  assert.ok(walkHikeOpts[1].durationMillis > walkHikeOpts[0].durationMillis);
  assert.ok(walkHikeOpts[2].durationMillis < walkHikeOpts[0].durationMillis);

  // Verify bike vs car options on the exact same 120 km distance have completely different durations & prices
  const driveOpts = buildTravelModeOptions({
    travelMode: 'DRIVING',
    primaryDistanceMeters: 120_000,
    primaryDurationMillis: 85 * 60_000,
    usedSdkMode: 'DRIVING',
  });
  const bikeOpts = buildTravelModeOptions({
    travelMode: 'BICYCLING',
    primaryDistanceMeters: 120_000,
    primaryDurationMillis: 85 * 60_000,
    usedSdkMode: 'DRIVING',
  });
  assert.ok(bikeOpts[0].durationMillis > driveOpts[0].durationMillis * 4);
  assert.equal(bikeOpts[0].estimatedCostCad, 0);
  assert.ok(driveOpts[0].estimatedCostCad > 0);
  assert.ok(bikeOpts[1].durationMillis < bikeOpts[0].durationMillis);
  assert.ok(bikeOpts[1].estimatedCostCad > 0);
});

test('hasSparseStraightJumps detects station-to-station transit chords cutting across fields while accepting detailed road polylines', () => {
  const sparseTransitChord = [
    {lat: 45.5017, lng: -73.5673},
    {lat: 45.85, lng: -72.85},
    {lat: 46.34, lng: -72.54},
    {lat: 46.8139, lng: -71.208},
  ];
  assert.equal(hasSparseStraightJumps(sparseTransitChord, 250_000), true);

  const denseRoad = Array.from({length: 65}, (_, i) => ({
    lat: 45.5 + (i / 64) * 0.45,
    lng: -73.5 + (i / 64) * 0.25 + Math.sin(i * 0.3) * 0.004,
  }));
  assert.equal(hasSparseStraightJumps(denseRoad, 50_000), false);
});

test('buildBowedFlightAlternativePath and arePathsVisuallyDistinct create visually separated route trajectories', () => {
  const directArc = Array.from({length: 25}, (_, i) => ({
    lat: 45.5 + (i / 24) * 3.3,
    lng: -73.5 + (i / 24) * 75.8,
  }));
  const bowedAlt = buildBowedFlightAlternativePath(directArc, 0.12);
  assert.ok(bowedAlt);
  assert.equal(bowedAlt.length, directArc.length);
  assert.deepEqual(bowedAlt[0], directArc[0]);
  assert.deepEqual(bowedAlt[bowedAlt.length - 1], directArc[directArc.length - 1]);
  assert.equal(arePathsVisuallyDistinct(directArc, bowedAlt), true);
  assert.equal(arePathsVisuallyDistinct(directArc, directArc), false);
  assert.match(getRouteOptionColor(0, 'dark'), /^#[0-9A-F]{6}$/i);
  assert.match(getRouteOptionColor(1, 'light'), /^#[0-9A-F]{6}$/i);
});

test('buildModeComparisonStrip compares modes with realistic durations and CAD costs', () => {
  const strip = buildModeComparisonStrip({
    roadDistanceMeters: 80_000,
    directDistanceKm: 68,
    activeMode: 'DRIVING',
    activeDurationMillis: 58 * 60_000,
  });

  assert.equal(strip.DRIVING.durationMillis, 58 * 60_000);
  assert.ok(strip.BICYCLING.durationMillis > strip.DRIVING.durationMillis * 3.5);
  assert.ok(strip.WALKING.durationMillis > strip.BICYCLING.durationMillis * 2.5);
  assert.ok(strip.DRIVING.estimatedCostCad > 0);
  assert.ok(strip.TRANSIT.estimatedCostCad > 0);
  assert.equal(strip.BICYCLING.estimatedCostCad, 0);
  assert.equal(strip.FLIGHT.feasible, false);
});
