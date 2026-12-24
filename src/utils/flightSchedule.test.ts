import test from 'node:test';
import assert from 'node:assert/strict';
import type {Expense, Trip, Waypoint} from '../types/travel';
import {
  applySelectedFlightToSchedule,
  buildFlightStopBufferLabel,
  computeAirportBuffers,
  type FlightTransportSearchOption,
} from './flightSchedule';

test('computeAirportBuffers calculates realistic international & domestic check-in and arrival buffers', () => {
  const intl = computeAirportBuffers({
    distanceKm: 5200,
    mode: 'FLIGHT',
    departTime: '20:30',
    arriveTime: '08:15',
  });
  assert.equal(intl.checkInBufferMin, 150);
  assert.equal(intl.checkInTime, '18:00');
  assert.equal(intl.readyAtDestinationTime, '09:40'); // 08:15 + 50 + 35
  assert.ok(intl.summaryFr.includes('18:00'));

  const dom = computeAirportBuffers({
    distanceKm: 540,
    mode: 'FLIGHT',
    departTime: '10:00',
    arriveTime: '11:20',
  });
  assert.equal(dom.checkInBufferMin, 90);
  assert.equal(dom.checkInTime, '08:30');
  assert.equal(dom.readyAtDestinationTime, '12:20'); // 11:20 + 25 + 35

  const train = computeAirportBuffers({
    distanceKm: 260,
    mode: 'TRANSIT',
    departTime: '09:00',
    arriveTime: '12:00',
  });
  assert.equal(train.checkInBufferMin, 30);
  assert.equal(train.checkInTime, '08:30');
});

test('applySelectedFlightToSchedule adapts dates, updates flights with check-in notes, shifts Day 1 stops, and updates CAD budget', () => {
  const trip: Trip = {
    id: 'trip-lisbon',
    ownerId: 'local',
    title: 'Portugal · 10–15 août 2026',
    destination: 'Lisbonne, Portugal',
    startDate: '2026-08-10',
    endDate: '2026-08-15',
    budgetTarget: 3200,
    budgetCurrency: 'CAD',
    status: 'draft',
    offlineCached: false,
  };

  const waypoints: Waypoint[] = [
    {
      id: 'wp-1',
      ownerId: 'local',
      tripId: 'trip-lisbon',
      name: 'Airbnb Alfama',
      lat: 38.711,
      lng: -9.129,
      dayNumber: 1,
      category: 'hotel',
      travelMode: 'TRANSIT',
      startTime: '09:00',
      durationMin: 60,
    },
    {
      id: 'wp-2',
      ownerId: 'local',
      tripId: 'trip-lisbon',
      name: 'Miradouro Santa Luzia',
      lat: 38.7118,
      lng: -9.1304,
      dayNumber: 1,
      category: 'sight',
      travelMode: 'WALKING',
      startTime: '10:00',
      durationMin: 90,
    },
    {
      id: 'wp-3',
      ownerId: 'local',
      tripId: 'trip-lisbon',
      name: 'Tour de Belém',
      lat: 38.6916,
      lng: -9.216,
      dayNumber: 2,
      category: 'sight',
      travelMode: 'TRANSIT',
      startTime: '09:30',
      durationMin: 120,
    },
  ];

  const expenses: Expense[] = [
    {
      id: 'exp-1',
      ownerId: 'local',
      tripId: 'trip-lisbon',
      title: 'Vol estimé',
      category: 'transport',
      amount: 1250,
      currency: 'CAD',
      date: '2026-08-10',
    },
  ];

  const option: FlightTransportSearchOption = {
    id: 'opt-ts480',
    mode: 'FLIGHT',
    carrier: 'Air Transat',
    serviceNumber: 'TS 480',
    origin: 'Montréal (YUL)',
    destination: 'Lisbonne (LIS)',
    departDate: '2026-08-12',
    departTime: '20:45',
    arriveTime: '08:30',
    returnDate: '2026-08-18',
    returnDepartTime: '11:30',
    returnArriveTime: '14:15',
    durationLabel: '6h45',
    durationMin: 405,
    stopsCount: 0,
    stopsLabel: 'Direct',
    priceCad: 940,
    checkInBufferMin: 150,
    arrivalBufferMin: 45,
    recommended: true,
  };

  const result = applySelectedFlightToSchedule({
    trip,
    waypoints,
    expenses,
    option,
    legScope: 'roundtrip',
    destinationCoords: {lat: 38.7742, lng: -9.1342},
    originCoords: {lat: 45.4706, lng: -73.7408},
  });

  assert.equal(result.startDate, '2026-08-12');
  assert.equal(result.endDate, '2026-08-18');
  assert.equal(result.shiftedCount, 2); // 09:00 and 10:00 shifted after 08:30 + 45 + 35 = 09:50

  const hotel = result.waypoints.find((w) => w.id === 'wp-1');
  assert.equal(hotel?.startTime, '09:50');

  const outbound = result.waypoints.find((w) => w.name.includes('TS 480') && w.dayNumber === 1);
  assert.ok(outbound);
  assert.ok(outbound.notes?.includes('18:15')); // 20:45 - 2h30 = 18:15 check-in

  const retStop = result.waypoints.find((w) => w.name.includes('Vol retour') && w.dayNumber === 2);
  assert.ok(retStop);
  assert.ok(retStop.notes?.includes('09:00')); // 11:30 - 2h30 = 09:00 check-in

  const transportExp = result.expenses.find((e) => e.category === 'transport');
  assert.equal(transportExp?.amount, 940);
  assert.equal(transportExp?.currency, 'CAD');

  const label = buildFlightStopBufferLabel(outbound);
  assert.ok(label && label.includes('18:15'));
});
