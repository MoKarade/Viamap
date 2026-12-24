import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAnimatedRouteTimeline,
  computeBearingDeg,
  getAnimatedModeVehicleGlyph,
  interpolateHeadingDeg,
  sampleRouteAtProgress,
  sliceTrailToProgress,
} from './routeAnimation';

test('computeBearingDeg computes cardinal compass headings accurately', () => {
  const north = computeBearingDeg({lat: 45.0, lng: -73.0}, {lat: 46.0, lng: -73.0});
  const east = computeBearingDeg({lat: 45.0, lng: -73.0}, {lat: 45.0, lng: -72.0});
  const south = computeBearingDeg({lat: 46.0, lng: -73.0}, {lat: 45.0, lng: -73.0});
  assert.ok(north < 1 || north > 359);
  assert.ok(Math.abs(east - 90) < 1);
  assert.ok(Math.abs(south - 180) < 1);
});

test('interpolateHeadingDeg wraps cleanly across 0/360 north boundary', () => {
  const mid = interpolateHeadingDeg(350, 10, 0.5);
  assert.ok(mid < 1 || mid > 359, `Expected ~0 deg, got ${mid}`);
  const quarter = interpolateHeadingDeg(10, 350, 0.5);
  assert.ok(quarter < 1 || quarter > 359, `Expected ~0 deg, got ${quarter}`);
});

test('buildAnimatedRouteTimeline deduplicates points and samples smoothly at 0, 0.5, and 1', () => {
  const pts = [
    {lat: 45.5, lng: -73.5, altitude: 0},
    {lat: 45.5, lng: -73.5, altitude: 0}, // duplicate
    {lat: 45.6, lng: -73.5, altitude: 100},
    {lat: 45.7, lng: -73.5, altitude: 200},
  ];
  const tl = buildAnimatedRouteTimeline(pts, 'DRIVING');
  assert.equal(tl.points.length, 3);
  assert.ok(tl.totalKm > 20 && tl.totalKm < 25);

  const start = sampleRouteAtProgress(tl, 0);
  const mid = sampleRouteAtProgress(tl, 0.5);
  const end = sampleRouteAtProgress(tl, 1);

  assert.ok(start && mid && end);
  assert.equal(start.position.lat, 45.5);
  assert.ok(Math.abs(mid.position.lat - 45.6) < 0.002);
  assert.ok(Math.abs((mid.position.altitude ?? 0) - 100) < 2);
  assert.equal(end.position.lat, 45.7);
  assert.equal(end.remainingKm, 0);
});

test('sliceTrailToProgress produces growing trail matching interpolated head', () => {
  const tl = buildAnimatedRouteTimeline(
    [
      {lat: 45.0, lng: -73.0},
      {lat: 45.1, lng: -73.0},
      {lat: 45.2, lng: -73.0},
    ],
    'WALKING',
  );
  const trailQuarter = sliceTrailToProgress(tl, 0.25);
  assert.equal(trailQuarter.length, 2);
  assert.ok(Math.abs(trailQuarter[1].lat - 45.05) < 0.002);

  const trailFull = sliceTrailToProgress(tl, 1);
  assert.equal(trailFull.length, 3);
  assert.equal(getAnimatedModeVehicleGlyph('FLIGHT'), '✈');
});
