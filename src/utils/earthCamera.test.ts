import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  buildElevated3DFlightPath,
  clampRangeMeters,
  clampTilt,
  computeBounds3DCamera,
  normalizeHeading,
  offsetCenterForLeftPanel,
  rangeMetersToZoom,
  zoomToRangeMeters,
} from './earthCamera.ts';

describe('earthCamera pure 3D utilities', () => {
  it('clamps tilt within 0..82 degrees and handles non-finite inputs', () => {
    assert.equal(clampTilt(-10), 0);
    assert.equal(clampTilt(95), 82);
    assert.equal(clampTilt(62.34), 62.3);
    assert.equal(clampTilt(Number.NaN), 62);
  });

  it('normalizes compass headings into [0, 360)', () => {
    assert.equal(normalizeHeading(0), 0);
    assert.equal(normalizeHeading(360), 0);
    assert.equal(normalizeHeading(-45), 315);
    assert.equal(normalizeHeading(405), 45);
  });

  it('converts 2D zoom levels to physically scaled 3D ranges and round-trips cleanly', () => {
    const chamonixOverview = zoomToRangeMeters(11, 45.92);
    const townView = zoomToRangeMeters(13, 45.92);
    const streetView = zoomToRangeMeters(15, 45.92);
    assert.ok(chamonixOverview > 10_000 && chamonixOverview < 16_000);
    assert.ok(townView < chamonixOverview / 3);
    assert.ok(streetView < townView / 3);

    // Round-trip zoom consistency
    assert.equal(rangeMetersToZoom(chamonixOverview, 45.92), 11);
    assert.equal(rangeMetersToZoom(townView, 45.92), 13);
    assert.equal(rangeMetersToZoom(streetView, 45.92), 15);
  });

  it('clamps extreme range values safely', () => {
    assert.equal(clampRangeMeters(10), 220);
    assert.equal(clampRangeMeters(99_000_000), 18_000_000);
  });

  it('frames a single point and multi-point mountain itinerary properly in 3D', () => {
    assert.equal(computeBounds3DCamera([]), null);

    const single = computeBounds3DCamera([{lat: 45.9237, lng: 6.8694}]);
    assert.ok(single);
    assert.equal(single.center.lat, 45.9237);
    assert.ok(single.range >= 2_800);

    const alps = computeBounds3DCamera([
      {lat: 45.9237, lng: 6.8694}, // Chamonix
      {lat: 45.9822, lng: 6.8935}, // Lac Blanc
      {lat: 45.9788, lng: 6.9242}, // Argentiere
    ]);
    assert.ok(alps);
    assert.ok(alps.center.lat > 45.92 && alps.center.lat < 45.99);
    assert.ok(alps.range > 5_000 && alps.range < 40_000);
    assert.equal(alps.tilt, 62);
  });

  it('eases tilt automatically on continental/global bounding boxes', () => {
    const transAtlantic = computeBounds3DCamera([
      {lat: 48.8566, lng: 2.3522}, // Paris
      {lat: 40.7128, lng: -74.006}, // New York
    ]);
    assert.ok(transAtlantic);
    assert.ok(transAtlantic.range > 1_500_000);
    assert.ok(transAtlantic.tilt <= 22);
  });

  it('generates a true spherical 3D parabolic flight arc peaking at midpoint and separates outbound/return laterally', () => {
    const paris = {lat: 48.8566, lng: 2.3522};
    const tokyo = {lat: 35.6762, lng: 139.6503};
    const arc = buildElevated3DFlightPath(paris, tokyo, 20);
    assert.equal(arc.length, 21);
    assert.equal(arc[0].altitude, 60);
    assert.equal(arc[20].altitude, 60);
    const mid = arc[10];
    assert.ok(mid.altitude > 100_000, `Expected high stratospheric arc, got ${mid.altitude}`);
    assert.ok(mid.altitude > arc[5].altitude);
    assert.ok(mid.altitude > arc[15].altitude);

    // Transatlantic outbound (+North) vs return (-South) must separate cleanly at mid-flight and touch endpoints
    const mtl = {lat: 45.47, lng: -73.74};
    const lis = {lat: 38.77, lng: -9.13};
    const outArc = buildElevated3DFlightPath(mtl, lis, 40, {lateralOffsetFraction: 0.032});
    const retArc = buildElevated3DFlightPath(lis, mtl, 40, {lateralOffsetFraction: -0.032});
    assert.ok(
      outArc[20].lat > retArc[20].lat + 0.4,
      `Expected outbound mid lat (${outArc[20].lat}) north of return mid lat (${retArc[20].lat})`,
    );
    assert.ok(Math.abs(outArc[0].lat - mtl.lat) < 0.01);
    assert.ok(Math.abs(outArc[40].lat - lis.lat) < 0.01);
  });

  it('offsets camera center leftward when a left panel covers part of the desktop viewport', () => {
    const lisbon = {lat: 38.7223, lng: -9.1393};
    // No left panel -> unchanged
    const unchanged = offsetCenterForLeftPanel(lisbon, {
      leftInsetPx: 0,
      viewportWidthPx: 1440,
      rangeMeters: 15_000,
      headingDeg: 0,
    });
    assert.deepEqual(unchanged, lisbon);

    // 700px left panel on 1440px viewport with North-up heading -> camera shifts West (lower lng) so Lisbon appears centered in right half
    const shifted3D = offsetCenterForLeftPanel(lisbon, {
      leftInsetPx: 700,
      viewportWidthPx: 1440,
      rangeMeters: 20_000,
      headingDeg: 0,
    });
    assert.ok(shifted3D.lng < lisbon.lng - 0.02, `Expected westward lng shift, got ${shifted3D.lng}`);

    const shifted2D = offsetCenterForLeftPanel(lisbon, {
      leftInsetPx: 700,
      viewportWidthPx: 1440,
      zoom: 12,
      headingDeg: 0,
    });
    assert.ok(shifted2D.lng < lisbon.lng - 0.05, `Expected 2D westward lng shift, got ${shifted2D.lng}`);
  });
});
