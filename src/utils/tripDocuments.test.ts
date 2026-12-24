import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultTripDocuments,
  computeDocumentsReadiness,
  convertAutoBookingToDocument,
  formatFileSizeLabel,
  getNextDocumentStatus,
} from './tripDocuments';

test('buildDefaultTripDocuments seeds essential travel vault items including passport, tickets, lodging, insurance', () => {
  const docs = buildDefaultTripDocuments('Montréal, QC');
  assert.equal(docs.length, 5);
  assert.ok(docs.some((d) => d.category === 'identity' && /Passeport/i.test(d.title)));
  assert.ok(docs.some((d) => d.category === 'tickets' && /aller-retour/i.test(d.title)));
  assert.ok(docs.some((d) => d.category === 'lodging'));
  assert.ok(docs.some((d) => d.category === 'insurance'));
  assert.ok(docs.some((d) => d.category === 'activities'));
});

test('status transitions and readiness calculation work accurately', () => {
  assert.equal(getNextDocumentStatus('missing'), 'ready');
  assert.equal(getNextDocumentStatus('ready'), 'verified');
  assert.equal(getNextDocumentStatus('verified'), 'missing');

  const docs = buildDefaultTripDocuments('Québec');
  docs[0].status = 'verified';
  docs[1].status = 'ready';
  const stats = computeDocumentsReadiness(docs);
  assert.equal(stats.total, 5);
  assert.equal(stats.ready, 2);
  assert.equal(stats.verified, 1);
  assert.equal(stats.percent, 40);
});

test('convertAutoBookingToDocument maps Gmail bookings into categorized vault items', () => {
  const hotelDoc = convertAutoBookingToDocument({
    title: 'Airbnb Vieux-Montréal',
    category: 'hotel',
    confirmationCode: 'HM49ZK',
    date: '2026-07-12',
    amount: 420,
    currency: 'CAD',
  });
  assert.equal(hotelDoc.category, 'lodging');
  assert.equal(hotelDoc.status, 'ready');
  assert.equal(hotelDoc.referenceCode, 'HM49ZK');
  assert.equal(hotelDoc.source, 'gmail');

  const flightDoc = convertAutoBookingToDocument({
    title: 'Vol Air Canada YUL -> CDG',
    category: 'flight',
    confirmationCode: 'AC870',
  });
  assert.equal(flightDoc.category, 'tickets');
  assert.equal(formatFileSizeLabel(245760), '240 Ko');
});
