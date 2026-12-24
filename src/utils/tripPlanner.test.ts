import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import type {Waypoint} from '../types/travel';
import {
  addDaysToIso,
  buildQuickTripPayload,
  extractCountryFromDestination,
  formatDayDateFr,
  formatTripDateRangeFr,
  formatTripDisplayTitle,
  getSeasonLabelFr,
  getTravelModeLabelFr,
  getTripDurationDays,
  groupWaypointsByDay,
} from './tripPlanner';

describe('tripPlanner utilities', () => {
  it('computes inclusive duration and formats French date ranges cleanly', () => {
    assert.equal(getTripDurationDays('2026-12-21', '2026-12-28'), 8);
    assert.equal(formatTripDateRangeFr('2026-12-21', '2026-12-28'), '21–28 déc.');
    assert.equal(formatTripDateRangeFr('2026-12-29', '2027-01-03'), '29 déc. – 3 janv.');
    assert.equal(addDaysToIso('2026-12-30', 3), '2027-01-02');
    assert.equal(formatDayDateFr('2026-12-21', 1), 'lun. 21 déc.');
    assert.equal(formatDayDateFr('2026-12-21', 2), 'mar. 22 déc.');
  });

  it('groups waypoints by day in ascending order with localized day labels', () => {
    const waypoints: Waypoint[] = [
      {
        id: 'w2',
        ownerId: 'u',
        tripId: 't',
        name: 'Aiguille du Midi',
        category: 'sight',
        lat: 45.879,
        lng: 6.887,
        dayNumber: 2,
        travelMode: 'TRANSIT',
      },
      {
        id: 'w1',
        ownerId: 'u',
        tripId: 't',
        name: 'Chamonix Centre',
        category: 'hike',
        lat: 45.923,
        lng: 6.869,
        dayNumber: 1,
        travelMode: 'HIKING',
      },
      {
        id: 'w3',
        ownerId: 'u',
        tripId: 't',
        name: 'Lac Blanc',
        category: 'hike',
        lat: 45.978,
        lng: 6.893,
        dayNumber: 1,
        travelMode: 'HIKING',
      },
    ];

    const groups = groupWaypointsByDay(waypoints, '2026-12-21');
    assert.equal(groups.length, 2);
    assert.equal(groups[0].dayNumber, 1);
    assert.equal(groups[0].dateLabel, 'lun. 21 déc.');
    assert.deepEqual(
      groups[0].waypoints.map((w) => w.id),
      ['w1', 'w3'],
    );
    assert.equal(groups[1].dayNumber, 2);
    assert.deepEqual(
      groups[1].waypoints.map((w) => w.id),
      ['w2'],
    );
  });

  it('extracts destination country, season, and formats Country + Date trip titles', () => {
    assert.equal(extractCountryFromDestination('Lisbonne, Portugal'), 'Portugal');
    assert.equal(extractCountryFromDestination('Toronto, ON, Canada'), 'Canada');
    assert.equal(extractCountryFromDestination('Princeville, QC'), 'Canada');
    assert.equal(extractCountryFromDestination('Kyoto'), 'Japon');
    assert.equal(extractCountryFromDestination('New York, NY'), 'États-Unis');
    assert.equal(getSeasonLabelFr('2026-07-15'), 'Été');
    assert.equal(getSeasonLabelFr('2026-01-12'), 'Hiver');
    assert.equal(getSeasonLabelFr('2026-04-10'), 'Printemps');
    assert.equal(getSeasonLabelFr('2026-10-05'), 'Automne');
    assert.equal(
      formatTripDisplayTitle('Lisbonne, Portugal', '2026-07-12', '2026-07-18'),
      'Portugal · 12–18 juil. 2026',
    );
  });

  it('builds a quick trip payload with standardized Country + Date title when no custom title is given', () => {
    assert.equal(
      buildQuickTripPayload({destination: '   ', startDate: '2026-12-21', durationDays: 3}),
      null,
    );

    const payload = buildQuickTripPayload({
      destination: 'Lisbonne, Portugal',
      startDate: '2026-12-21',
      durationDays: 5,
      budgetTarget: 1100,
    });
    assert.deepEqual(payload, {
      title: 'Portugal · 21–25 déc. 2026',
      destination: 'Lisbonne, Portugal',
      startDate: '2026-12-21',
      endDate: '2026-12-25',
      budgetCurrency: 'CAD',
      budgetTarget: 1100,
    });
    assert.equal(getTravelModeLabelFr('HIKING'), 'Rando');
    assert.equal(getTravelModeLabelFr('FLIGHT'), 'Vol');
  });
});
