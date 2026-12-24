import test from 'node:test';
import assert from 'node:assert/strict';
import {computeDoorToDoorComparison} from './doorToDoor';

test('computeDoorToDoorComparison recommends driving on short alpine hop (<120 km)', () => {
  const res = computeDoorToDoorComparison(
    {label: 'Annecy, France', lat: 45.8992, lng: 6.1294},
    {label: 'Chamonix-Mont-Blanc, France', lat: 45.9237, lng: 6.8694},
  );
  assert.ok(res.straightKm > 50 && res.straightKm < 70);
  assert.equal(res.recommendedMode, 'DRIVING');
  const flight = res.options.find((o) => o.mode === 'FLIGHT');
  assert.equal(flight?.available, false);
  const car = res.options.find((o) => o.mode === 'DRIVING');
  assert.equal(car?.recommended, true);
  assert.ok((car?.durationMin ?? 0) >= 40);
});

test('computeDoorToDoorComparison recommends train on medium intercity trip (Paris -> Lyon)', () => {
  const res = computeDoorToDoorComparison(
    {label: 'Paris, France', lat: 48.8566, lng: 2.3522},
    {label: 'Lyon, France', lat: 45.764, lng: 4.8357},
  );
  assert.ok(res.straightKm > 380 && res.straightKm < 420);
  assert.equal(res.recommendedMode, 'TRANSIT');
  const train = res.options.find((o) => o.mode === 'TRANSIT');
  const flight = res.options.find((o) => o.mode === 'FLIGHT');
  assert.equal(train?.recommended, true);
  assert.equal(train?.available, true);
  assert.equal(flight?.available, true);
  assert.ok((train?.co2Kg ?? 999) < (flight?.co2Kg ?? 0));
});

test('computeDoorToDoorComparison recommends flight on long international distance (Paris -> Lisbonne)', () => {
  const res = computeDoorToDoorComparison(
    {label: 'Paris, France', lat: 48.8566, lng: 2.3522},
    {label: 'Lisbonne, Portugal', lat: 38.7223, lng: -9.1393},
  );
  assert.ok(res.straightKm > 1400);
  assert.equal(res.recommendedMode, 'FLIGHT');
  const flight = res.options.find((o) => o.mode === 'FLIGHT');
  assert.equal(flight?.recommended, true);
  assert.equal(flight?.available, true);
  assert.ok(flight!.priceMinEur > 50 && flight!.priceMaxEur > flight!.priceMinEur);
});
