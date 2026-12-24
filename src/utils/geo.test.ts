import test from 'node:test';
import assert from 'node:assert/strict';
import {
  haversineKm,
  generateFlightArc,
  estimateFlightMetrics,
  computeTrackStats,
  downsamplePoints,
  parseTrackFile,
  exportTrackToGpx,
  exportTrackToGeoJson,
  createSampleAlpineTrack,
  formatDuration,
  formatDistance,
} from './geo';

test('haversineKm computes Paris to New York distance accurately', () => {
  const paris = {lat: 48.8566, lng: 2.3522};
  const nyc = {lat: 40.7128, lng: -74.006};
  const km = haversineKm(paris, nyc);
  assert.ok(km > 5800 && km < 5900, `Expected ~5837km, got ${km}`);
});

test('generateFlightArc produces great-circle path starting and ending at endpoints', () => {
  const cdg = {lat: 49.0097, lng: 2.5479};
  const hnd = {lat: 35.5494, lng: 139.7798};
  const arc = generateFlightArc(cdg, hnd, 32);
  assert.equal(arc.length, 33);
  assert.ok(Math.abs(arc[0].lat - cdg.lat) < 0.001);
  assert.ok(Math.abs(arc[arc.length - 1].lng - hnd.lng) < 0.001);
  // Great-circle Paris-Tokyo curves far north (>60°N)
  const maxLat = Math.max(...arc.map((p) => p.lat));
  assert.ok(maxLat > 60, `Expected northern great-circle arc, got maxLat ${maxLat}`);
});

test('estimateFlightMetrics returns realistic distance, duration, and CO2', () => {
  const metrics = estimateFlightMetrics({lat: 49.0097, lng: 2.5479}, {lat: 41.2974, lng: 2.0833});
  assert.ok(metrics.distanceMeters > 800_000 && metrics.distanceMeters < 920_000);
  assert.ok(metrics.durationMillis > 5_000_000 && metrics.durationMillis < 7_000_000);
  assert.ok(metrics.co2Kg > 100 && metrics.co2Kg < 200);
});

test('parseTrackFile parses Google Takeout Records.json with E7 coordinates', () => {
  const takeoutRecords = JSON.stringify({
    locations: [
      {latitudeE7: 459489000, longitudeE7: 68902000, altitude: 1368, timestamp: '2026-07-14T08:00:00Z'},
      {latitudeE7: 459589000, longitudeE7: 68861000, altitude: 1735, timestamp: '2026-07-14T09:00:00Z'},
      {latitudeE7: 459822000, longitudeE7: 68935000, altitude: 2352, timestamp: '2026-07-14T11:00:00Z'},
    ],
  });
  const parsed = parseTrackFile(takeoutRecords, 'Records.json');
  assert.equal(parsed.sourceFormat, 'takeout');
  assert.equal(parsed.points.length, 3);
  assert.ok(parsed.stats.distanceKm > 3);
  assert.equal(parsed.stats.elevationGainM, 984);
  assert.equal(parsed.stats.durationMinutes, 180);
});

test('parseTrackFile parses Google Timeline semanticSegments format', () => {
  const timeline = JSON.stringify({
    semanticSegments: [
      {
        startTime: '2026-08-01T09:00:00Z',
        endTime: '2026-08-01T10:30:00Z',
        timelinePath: [
          {point: '48.8566°, 2.3522°', time: '2026-08-01T09:00:00Z'},
          {point: '48.8606°, 2.3376°', time: '2026-08-01T09:20:00Z'},
          {point: '48.8584°, 2.2945°', time: '2026-08-01T10:00:00Z'},
        ],
      },
    ],
  });
  const parsed = parseTrackFile(timeline, 'Timeline.json');
  assert.equal(parsed.sourceFormat, 'takeout');
  assert.equal(parsed.points.length, 3);
  assert.equal(parsed.stats.durationMinutes, 60);
  assert.ok(parsed.stats.distanceKm > 4);
});

test('GPX export and re-import roundtrip preserves points and elevation gain', () => {
  const sample = createSampleAlpineTrack();
  const gpxXml = exportTrackToGpx(sample.name, sample.points);
  const reimported = parseTrackFile(gpxXml, 'lac-blanc.gpx');
  assert.equal(reimported.sourceFormat, 'gpx');
  assert.equal(reimported.points.length, sample.points.length);
  assert.equal(reimported.stats.elevationGainM, sample.stats.elevationGainM);
  assert.ok(reimported.stats.elevationGainM > 900);
});

test('GeoJSON export and re-import preserves geometry', () => {
  const sample = createSampleAlpineTrack();
  const geojson = exportTrackToGeoJson(sample.name, sample.points);
  const parsed = parseTrackFile(geojson, 'alpine.geojson');
  assert.equal(parsed.sourceFormat, 'geojson');
  assert.equal(parsed.points.length, sample.points.length);
});

test('downsamplePoints caps length while preserving start and end', () => {
  const big = Array.from({length: 1000}, (_, i) => ({
    lat: 45 + i * 0.001,
    lng: 6 + i * 0.001,
    ele: 1000 + i,
  }));
  const sampled = downsamplePoints(big, 200);
  assert.equal(sampled.length, 200);
  assert.deepEqual(sampled[0], big[0]);
  assert.deepEqual(sampled[sampled.length - 1], big[big.length - 1]);
});

test('format helpers produce clean human labels', () => {
  assert.equal(formatDuration(95 * 60 * 1000), '1 h 35');
  assert.equal(formatDuration(45 * 60 * 1000), '45 min');
  assert.equal(formatDistance(850), '850 m');
  assert.equal(formatDistance(12450), '12.4 km');
});
