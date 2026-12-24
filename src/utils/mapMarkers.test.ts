import test from 'node:test';
import assert from 'node:assert/strict';
import type {Waypoint} from '../types/travel';
import {buildSpreadWaypointMarkers} from './mapMarkers';

test('buildSpreadWaypointMarkers assigns unique step numbers per day and fans out overlapping stops', () => {
  const waypoints: Waypoint[] = [
    {
      id: 'w1',
      ownerId: 'u',
      tripId: 't',
      name: 'Tour CN',
      category: 'sight',
      lat: 43.6426,
      lng: -79.3871,
      dayNumber: 1,
      startTime: '09:00',
      travelMode: 'WALKING',
    },
    {
      id: 'w2',
      ownerId: 'u',
      tripId: 't',
      name: 'Aquarium Ripley',
      category: 'sight',
      lat: 43.6426,
      lng: -79.3871, // identical coords to w1
      dayNumber: 1,
      startTime: '11:00',
      travelMode: 'WALKING',
    },
    {
      id: 'w3',
      ownerId: 'u',
      tripId: 't',
      name: 'Hôtel Centre-Ville',
      category: 'hotel',
      lat: 43.64262,
      lng: -79.38712, // < 10m from w1
      dayNumber: 1,
      startTime: '20:00',
      travelMode: 'WALKING',
    },
    {
      id: 'w4',
      ownerId: 'u',
      tripId: 't',
      name: 'Vol YUL → LIS',
      category: 'flight',
      lat: 38.7742,
      lng: -9.1342,
      dayNumber: 2,
      startTime: '08:00',
      travelMode: 'FLIGHT',
    },
  ];

  const markers = buildSpreadWaypointMarkers(waypoints);
  assert.equal(markers.length, 4);
  assert.equal(markers[0].glyphText, '1');
  assert.equal(markers[1].glyphText, '2');
  assert.equal(markers[2].glyphText, 'H');
  assert.equal(markers[3].glyphText, '✈');

  // Overlapping stops must be spread apart and staggered in altitude
  assert.equal(markers[0].wasSpread, false);
  assert.equal(markers[1].wasSpread, true);
  assert.equal(markers[2].wasSpread, true);
  assert.notEqual(markers[0].lat, markers[1].lat);
  assert.notEqual(markers[1].lat, markers[2].lat);
  assert.notEqual(markers[0].altitude, markers[1].altitude);
  assert.ok(markers[0].shortLabel.startsWith('J1.1'));
  assert.ok(markers[1].shortLabel.startsWith('J1.2'));
  assert.ok(markers[2].shortLabel.startsWith('🏨'));
});
