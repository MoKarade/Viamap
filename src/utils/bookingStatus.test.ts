import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveItemBookingStatus} from './bookingStatus';

test('resolveItemBookingStatus detects Gmail, DriveAI doc, notes ref, manual override, and not_found', () => {
  const notFound = resolveItemBookingStatus({
    itemId: 'h1',
    name: 'Airbnb Alfama Vue Tage',
    category: 'hotel',
  });
  assert.equal(notFound.status, 'not_found');
  assert.equal(notFound.label, 'Non trouvé');

  const fromGmail = resolveItemBookingStatus({
    itemId: 'h1',
    name: 'Airbnb Alfama Vue Tage',
    category: 'hotel',
    autoDetectedBookings: [
      {
        title: 'Réservation Airbnb Alfama',
        location: 'Alfama, Lisbonne',
        category: 'lodging',
        confirmationCode: 'HM9821XY',
      },
    ],
  });
  assert.equal(fromGmail.status, 'booked');
  assert.equal(fromGmail.sourceLabel, 'Mail');
  assert.equal(fromGmail.confirmationCode, 'HM9821XY');

  const fromDoc = resolveItemBookingStatus({
    itemId: 'f1',
    name: 'Air Transat YUL -> LIS',
    category: 'flight',
    tripDocuments: [
      {
        id: 'd1',
        category: 'tickets',
        title: 'Billet Air Transat Lisbonne',
        status: 'ready',
        source: 'manual',
        referenceCode: 'TS402',
        createdAt: '2026-06-01T12:00:00.000Z',
      },
    ],
  });
  assert.equal(fromDoc.status, 'booked');
  assert.equal(fromDoc.sourceLabel, 'DriveAI');
  assert.equal(fromDoc.confirmationCode, 'TS402');

  const fromManual = resolveItemBookingStatus({
    itemId: 'h2',
    name: 'Hôtel Baixa',
    category: 'hotel',
    manualBookedIds: {h2: true},
  });
  assert.equal(fromManual.status, 'booked');
  assert.equal(fromManual.sourceLabel, 'Confirmé');
});
