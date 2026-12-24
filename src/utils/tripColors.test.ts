import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTripAnchorPoint,
  getTripColorTheme,
  getTripDayColor,
  getTripPrimaryColor,
  TRIP_COLOR_PALETTE,
} from './tripColors';
import type {Waypoint} from '../types/travel';

describe('tripColors', () => {
  it('assigns distinct primary colors to different trips in the user list', () => {
    const trips = [{id: 'trip-a'}, {id: 'trip-b'}, {id: 'trip-c'}, {id: 'trip-d'}];
    const colors = trips.map((t) => getTripPrimaryColor(t.id, trips, 'dark'));
    const unique = new Set(colors);
    assert.equal(unique.size, trips.length);
  });

  it('assigns distinct colors for consecutive days within a trip and different day-1 colors across trips', () => {
    const trips = [{id: 'trip-1'}, {id: 'trip-2'}];
    const trip1Days = [1, 2, 3, 4, 5].map((d) => getTripDayColor('trip-1', trips, d, 'dark'));
    assert.equal(new Set(trip1Days).size, 5);

    const trip1Day1 = getTripDayColor('trip-1', trips, 1, 'dark');
    const trip2Day1 = getTripDayColor('trip-2', trips, 1, 'dark');
    assert.notEqual(trip1Day1, trip2Day1);
  });

  it('falls back gracefully when tripId is missing or not in the list', () => {
    assert.equal(getTripColorTheme(null, []).id, TRIP_COLOR_PALETTE[0].id);
    const orphan = getTripColorTheme('custom-trip-xyz', []);
    assert.ok(orphan.primaryDark.startsWith('#'));
    assert.ok(orphan.primaryLight.startsWith('#'));
  });

  it('computes trip anchor point preferring lodging hotel or centroid', () => {
    const wps: Waypoint[] = [
      {
        id: 'w1',
        ownerId: 'u1',
        tripId: 't1',
        name: 'CN Tower',
        lat: 43.6426,
        lng: -79.3871,
        dayNumber: 1,
        category: 'sight',
        travelMode: 'DRIVING',
      },
      {
        id: 'w2',
        ownerId: 'u1',
        tripId: 't1',
        name: 'Hôtel Centre',
        lat: 43.651,
        lng: -79.381,
        dayNumber: 1,
        category: 'hotel',
        travelMode: 'DRIVING',
      },
    ];
    const anchor = computeTripAnchorPoint(wps);
    assert.deepEqual(anchor, {lat: 43.651, lng: -79.381});

    const fallback = computeTripAnchorPoint([], {lat: 45.5017, lng: -73.5673});
    assert.deepEqual(fallback, {lat: 45.5017, lng: -73.5673});
  });
});
