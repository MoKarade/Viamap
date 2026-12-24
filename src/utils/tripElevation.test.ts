import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTripElevationBatch,
  buildTripElevationSignature,
  computeElevationDeltaFromProfile,
  computeTripDailyMetricsSummary,
  formatElevationMeters,
  isHikingDayGroup,
  type DayGroupMetricsInput,
} from './tripElevation';

test('buildTripElevationBatch samples non-flight legs and skips flight legs', () => {
  const groups: DayGroupMetricsInput[] = [
    {
      dayNumber: 1,
      dateLabel: 'lun. 21 déc.',
      waypoints: [
        {lat: 45.9237, lng: 6.8694, travelMode: 'HIKING'},
        {lat: 45.9822, lng: 6.8935, travelMode: 'HIKING'},
      ],
    },
    {
      dayNumber: 2,
      dateLabel: 'mar. 22 déc.',
      waypoints: [
        {lat: 48.8566, lng: 2.3522, travelMode: 'FLIGHT'},
        {lat: 43.2965, lng: 5.3698, travelMode: 'FLIGHT'},
      ],
    },
  ];

  const batch = buildTripElevationBatch(groups, 40);
  assert.ok(batch.points.length >= 2);
  assert.equal(batch.spans.length, 2);
  assert.equal(batch.spans[0].legRanges.length, 1);
  // Flight leg should not generate terrain elevation sample ranges
  assert.equal(batch.spans[1].legRanges.length, 0);
});

test('computeElevationDeltaFromProfile computes D+, D-, min, max and filters noise < 2m', () => {
  const profile = [1035, 1036.2, 1450, 2352, 2351.1, 1800, 1035];
  const res = computeElevationDeltaFromProfile(profile);
  // 1036.2 -> 1450 (+413.8), 1450 -> 2352 (+902) => ~1316m gain; 2351.1 -> 1800 -> 1035 => ~1316m loss
  assert.equal(res.gainM, 1316);
  assert.equal(res.lossM, 1316);
  assert.equal(res.minM, 1035);
  assert.equal(res.maxM, 2352);
});

test('computeTripDailyMetricsSummary computes cumulative ascent/descent, slope, coords, and hiking detection', () => {
  const groups: DayGroupMetricsInput[] = [
    {
      dayNumber: 1,
      dateLabel: 'lun. 21 déc.',
      waypoints: [
        {name: 'Chamonix', lat: 45.9237, lng: 6.8694, travelMode: 'HIKING', category: 'hike'},
        {name: 'Lac Blanc', lat: 45.9822, lng: 6.8935, travelMode: 'HIKING', category: 'hike'},
        {name: 'Centre', lat: 45.9231, lng: 6.8689, travelMode: 'WALKING', category: 'restaurant'},
      ],
    },
    {
      dayNumber: 2,
      dateLabel: 'mar. 22 déc.',
      waypoints: [
        {name: 'Centre', lat: 45.9231, lng: 6.8689, travelMode: 'WALKING', category: 'sight'},
      ],
    },
  ];

  const batch = buildTripElevationBatch(groups, 24);
  // Synthesize elevations for every sampled point: Day 1 climbs 1000 -> 2350 then descends 2350 -> 1000; Day 2 single point at 1035m
  const elevations = batch.points.map((_, idx) => {
    const d1Leg1 = batch.spans[0].legRanges[0];
    const d1Leg2 = batch.spans[0].legRanges[1];
    if (idx >= d1Leg1.start && idx < d1Leg1.start + d1Leg1.count) {
      const t = (idx - d1Leg1.start) / Math.max(1, d1Leg1.count - 1);
      return 1000 + 1350 * t;
    }
    if (idx >= d1Leg2.start && idx < d1Leg2.start + d1Leg2.count) {
      const t = (idx - d1Leg2.start) / Math.max(1, d1Leg2.count - 1);
      return 2350 - 1350 * t;
    }
    return 1035;
  });

  const summary = computeTripDailyMetricsSummary(groups, batch, elevations);
  assert.equal(summary.days.length, 2);
  assert.equal(summary.days[0].isHikingDay, true);
  assert.equal(summary.days[1].isHikingDay, false);
  assert.ok(summary.days[0].distanceKm > 12);
  assert.equal(summary.days[0].elevationGainM, 1350);
  assert.equal(summary.days[0].elevationLossM, 1350);
  assert.equal(summary.days[0].minAltitudeM, 1000);
  assert.equal(summary.days[0].maxAltitudeM, 2350);

  const prof = summary.days[0].profile;
  assert.ok(prof.length >= 4);
  assert.equal(prof[0].km, 0);
  assert.equal(prof[0].stopName, 'Chamonix');
  assert.equal(prof[0].cumulativeGainM, 0);
  assert.equal(prof[0].cumulativeLossM, 0);
  assert.equal(prof[0].gradePct, 0);
  assert.ok(typeof prof[0].lat === 'number' && typeof prof[0].lng === 'number');

  // Peak (Lac Blanc) should have full climb (1350m) and 0 descent, positive grade
  const peak = prof.find((p) => p.stopName === 'Lac Blanc');
  assert.ok(peak);
  assert.equal(peak.elevationM, 2350);
  assert.equal(peak.cumulativeGainM, 1350);
  assert.equal(peak.cumulativeLossM, 0);
  assert.ok(peak.gradePct > 0);

  // Final point (Centre) should match day total D+ and D- with negative descent grade
  const last = prof[prof.length - 1];
  assert.equal(last.stopName, 'Centre');
  assert.equal(last.cumulativeGainM, summary.days[0].elevationGainM);
  assert.equal(last.cumulativeLossM, summary.days[0].elevationLossM);
  assert.ok(last.gradePct < 0);

  // Cumulative gain, loss, and km must be monotonically non-decreasing
  assert.ok(
    prof.every(
      (pt, i, arr) =>
        i === 0 ||
        (pt.km >= arr[i - 1].km &&
          pt.cumulativeGainM >= arr[i - 1].cumulativeGainM &&
          pt.cumulativeLossM >= arr[i - 1].cumulativeLossM),
    ),
  );

  assert.equal(summary.days[1].distanceKm, 0);
  assert.equal(summary.days[1].elevationGainM, 0);
  assert.equal(summary.days[1].minAltitudeM, 1035);
  assert.equal(summary.totalElevationGainM, 1350);
  assert.equal(summary.totalDistanceKm, summary.days[0].distanceKm);
});

test('isHikingDayGroup detects hike category or HIKING travelMode', () => {
  assert.equal(
    isHikingDayGroup([{lat: 45.9, lng: 6.8, travelMode: 'WALKING', category: 'hike'}]),
    true,
  );
  assert.equal(
    isHikingDayGroup([{lat: 45.9, lng: 6.8, travelMode: 'HIKING', category: 'sight'}]),
    true,
  );
  assert.equal(
    isHikingDayGroup([{lat: 45.9, lng: 6.8, travelMode: 'WALKING', category: 'restaurant'}]),
    false,
  );
});

test('formatElevationMeters and buildTripElevationSignature format reliably', () => {
  assert.equal(formatElevationMeters(1320, '+'), '+1\u00A0320 m');
  assert.equal(formatElevationMeters(450, '-'), '-450 m');
  assert.equal(formatElevationMeters(0, '+'), '0 m');

  const sig = buildTripElevationSignature([
    {dayNumber: 1, waypoints: [{lat: 45.92371, lng: 6.86942, travelMode: 'HIKING'}]},
  ]);
  assert.equal(sig, 'd1:45.9237,6.8694,HIKING');
});
