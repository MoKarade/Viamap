import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOutboundAndReturnLegs,
  buildTripDayRouteSpecs,
  findLodgingForDay,
  getRouteFallbackModes,
  isReasonableStreetDetour,
  shouldUseFlightArc,
} from './routeSolver';
import type {Waypoint} from '../types/travel';

const princevilleOrigin = {
  label: 'Princeville, QC, Canada',
  lat: 46.1714,
  lng: -71.8758,
  source: 'custom' as const,
};

const montrealOrigin = {
  label: 'Montréal, QC, Canada',
  lat: 45.5017,
  lng: -73.5673,
  source: 'custom' as const,
};

const sampleTripWaypoints: Waypoint[] = [
  {
    id: 'w1',
    ownerId: 'u1',
    tripId: 't1',
    name: 'Hôtel Le Germain Toronto',
    lat: 43.6458,
    lng: -79.3908,
    dayNumber: 1,
    startTime: '15:00',
    category: 'hotel',
    travelMode: 'DRIVING',
  },
  {
    id: 'w2',
    ownerId: 'u1',
    tripId: 't1',
    name: 'CN Tower',
    lat: 43.6426,
    lng: -79.3871,
    dayNumber: 1,
    startTime: '17:00',
    category: 'sight',
    travelMode: 'WALKING',
  },
  {
    id: 'w3',
    ownerId: 'u1',
    tripId: 't1',
    name: 'Queen Street West',
    lat: 43.6489,
    lng: -79.3965,
    dayNumber: 1,
    startTime: '19:30',
    category: 'restaurant',
    travelMode: 'WALKING',
  },
  {
    id: 'w4',
    ownerId: 'u1',
    tripId: 't1',
    name: 'Distillery District',
    lat: 43.6503,
    lng: -79.3596,
    dayNumber: 2,
    startTime: '10:00',
    category: 'sight',
    travelMode: 'DRIVING',
  },
];

describe('routeSolver', () => {
  it('treats 650km Toronto ↔ Princeville road trip as DRIVING highway, NOT a flight arc', () => {
    const {outbound, returnLeg} = buildOutboundAndReturnLegs(sampleTripWaypoints, princevilleOrigin);
    assert.ok(outbound);
    assert.ok(returnLeg);
    assert.equal(outbound!.isLongFlight, false);
    assert.equal(outbound!.travelMode, 'DRIVING');
    assert.equal(outbound!.toLabel, 'Hôtel Le Germain Toronto');
    assert.equal(returnLeg!.isLongFlight, false);
    assert.equal(returnLeg!.travelMode, 'DRIVING');
    assert.equal(returnLeg!.fromLabel, 'Distillery District');
    assert.ok(returnLeg!.distanceKm > 550 && returnLeg!.distanceKm < 750);
  });

  it('uses flight arc when distance >= 1500 km or travelMode is explicitly FLIGHT', () => {
    assert.equal(shouldUseFlightArc('DRIVING', 650), false);
    assert.equal(shouldUseFlightArc('DRIVING', 1650), true);
    assert.equal(shouldUseFlightArc('FLIGHT', 400), true);

    const tokyoStop: Waypoint[] = [
      {
        id: 't1',
        ownerId: 'u1',
        tripId: 't2',
        name: 'Shibuya Crossing',
        lat: 35.6595,
        lng: 139.7004,
        dayNumber: 1,
        startTime: '14:00',
        category: 'sight',
        travelMode: 'DRIVING',
      },
    ];
    const {outbound, returnLeg} = buildOutboundAndReturnLegs(tokyoStop, montrealOrigin);
    assert.equal(outbound!.isLongFlight, true);
    assert.equal(returnLeg!.isLongFlight, true);
  });

  it('automatically appends an end-of-day return-to-lodging leg on overnight days', () => {
    const specs = buildTripDayRouteSpecs(sampleTripWaypoints, {departureOrigin: princevilleOrigin});
    assert.equal(specs.length, 2);

    // Day 1 ends at Queen Street West -> must automatically add return leg to Hôtel Le Germain!
    const day1 = specs[0];
    assert.equal(day1.lodgingEnd?.id, 'w1');
    const lastLegDay1 = day1.legs[day1.legs.length - 1];
    assert.equal(lastLegDay1.isLodgingReturn, true);
    assert.equal(lastLegDay1.from.id, 'w3');
    assert.equal(lastLegDay1.to.id, 'w1');

    // Day 2 is the final day with a departureOrigin (going home to Princeville), so it should NOT loop back to hotel
    const day2 = specs[1];
    assert.equal(day2.legs.some((l) => l.isLodgingReturn), false);
  });

  it('connects a single-stop Return day back home from the previous day without flight shortcut', () => {
    const withReturnStop: Waypoint[] = [
      ...sampleTripWaypoints,
      {
        id: 'w5',
        ownerId: 'u1',
        tripId: 't1',
        name: 'Retour Toronto → Princeville',
        lat: princevilleOrigin.lat,
        lng: princevilleOrigin.lng,
        dayNumber: 3,
        startTime: '10:00',
        category: 'transport',
        travelMode: 'DRIVING',
      },
    ];
    const specs = buildTripDayRouteSpecs(withReturnStop, {departureOrigin: princevilleOrigin});
    assert.equal(specs.length, 3);
    // Day 2 is now an overnight day -> ends at hotel!
    assert.equal(specs[1].legs[specs[1].legs.length - 1].isLodgingReturn, true);
    // Day 3 has the real highway leg from Toronto hotel -> Princeville (not a flight!)
    assert.equal(specs[2].legs.length, 1);
    assert.equal(specs[2].legs[0].isLongFlight, false);
    assert.equal(specs[2].legs[0].mode, 'DRIVING');
    assert.equal(specs[2].legs[0].to.id, 'w5');
  });

  it('prefers outdoor street modes for urban walking to prevent cutting through buildings', () => {
    assert.deepEqual(getRouteFallbackModes('WALKING', 0.65), ['BICYCLING', 'DRIVING', 'WALKING']);
    assert.deepEqual(getRouteFallbackModes('HIKING', 8), ['WALKING', 'BICYCLING', 'DRIVING']);
    assert.deepEqual(getRouteFallbackModes('DRIVING', 650), ['DRIVING', 'BICYCLING', 'WALKING']);
    assert.equal(isReasonableStreetDetour(900, 0.5), true);
    assert.equal(isReasonableStreetDetour(3500, 0.5), false);
  });

  it('finds lodging for a day across multi-night stays', () => {
    assert.equal(findLodgingForDay(sampleTripWaypoints, 1)?.id, 'w1');
    assert.equal(findLodgingForDay(sampleTripWaypoints, 2)?.id, 'w1');
  });
});
