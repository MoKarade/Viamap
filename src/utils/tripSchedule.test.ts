import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAirbnbSearchUrl,
  buildCalendarTimedEventPayload,
  buildGoogleFlightsUrl,
  buildGoogleMapsDayUrl,
  buildGoogleMapsLegDirectionsUrl,
  buildGoogleMapsPlaceUrl,
  buildHotelBookingUrl,
  buildLodgingPlatformUrls,
  computeBookingTripDay,
  computeDayScheduleSummary,
  estimateLegTravelMinutes,
  formatDurationMin,
  normalizeTimeHHMM,
  resolveRealLodgingUrl,
  sortWaypointsChronologically,
} from './tripSchedule';

test('normalizeTimeHHMM parses French and ISO times cleanly', () => {
  assert.equal(normalizeTimeHHMM('9h30'), '09:30');
  assert.equal(normalizeTimeHHMM('14:05'), '14:05');
  assert.equal(normalizeTimeHHMM('25:99'), undefined);
  assert.equal(normalizeTimeHHMM(''), undefined);
});

test('estimateLegTravelMinutes and formatDurationMin produce realistic durations', () => {
  assert.equal(estimateLegTravelMinutes(4.5, 'WALKING'), 60);
  assert.equal(estimateLegTravelMinutes(7, 'HIKING'), 120);
  assert.ok(estimateLegTravelMinutes(500, 'FLIGHT') >= 90);
  assert.equal(formatDurationMin(45), '45 min');
  assert.equal(formatDurationMin(60), '1h');
  assert.equal(formatDurationMin(85), '1h25');
});

test('sortWaypointsChronologically orders timed stops ascending and keeps untimed stops after', () => {
  const list = [
    {id: 'a', startTime: '14:30'},
    {id: 'b', startTime: undefined},
    {id: 'c', startTime: '09:00'},
    {id: 'd', startTime: '12:15'},
  ];
  const sorted = sortWaypointsChronologically(list);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['c', 'd', 'a', 'b'],
  );
});

test('buildGoogleMapsDayUrl creates official multi-stop Google Maps directions deep link', () => {
  const url = buildGoogleMapsDayUrl([
    {name: 'Gare', lat: 45.923, lng: 6.869, travelMode: 'WALKING'},
    {name: 'Aiguille', lat: 45.918, lng: 6.87, travelMode: 'WALKING'},
    {name: 'Refuge', lat: 45.95, lng: 6.89, travelMode: 'HIKING'},
  ]);
  assert.ok(url && url.startsWith('https://www.google.com/maps/dir/?'));
  assert.ok(url.includes('origin=45.92300%2C6.86900'));
  assert.ok(url.includes('waypoints=45.91800%2C6.87000'));
  assert.ok(url.includes('destination=45.95000%2C6.89000'));
});

test('buildGoogleMapsPlaceUrl and buildGoogleMapsLegDirectionsUrl generate exact official Maps links', () => {
  const byPlaceId = buildGoogleMapsPlaceUrl({
    name: 'Parc du Mont-Royal',
    lat: 45.5048,
    lng: -73.5874,
    placeId: 'ChIJ_test123',
  });
  assert.ok(byPlaceId.startsWith('https://www.google.com/maps/search/?api=1'));
  assert.ok(byPlaceId.includes('query_place_id=ChIJ_test123'));

  const byCoords = buildGoogleMapsPlaceUrl({
    name: 'Vieux-Port',
    lat: 45.5075,
    lng: -73.5544,
  });
  assert.ok(byCoords.includes('45.50750%2C-73.55440'));

  const legUrl = buildGoogleMapsLegDirectionsUrl(
    {name: 'Gare', lat: 45.5, lng: -73.56},
    {name: 'Belvédère', lat: 45.51, lng: -73.59},
    'TRANSIT',
  );
  assert.ok(legUrl.startsWith('https://www.google.com/maps/dir/?api=1'));
  assert.ok(legUrl.includes('travelmode=transit'));
});

test('buildLodgingPlatformUrls builds CAD links for Airbnb, Booking, Vrbo, Expedia and Google Hotels', () => {
  const links = buildLodgingPlatformUrls('Lisbonne, Portugal', '2026-08-10', '2026-08-14');
  assert.equal(links.length, 5);
  assert.deepEqual(
    links.map((l) => l.id),
    ['airbnb', 'booking', 'vrbo', 'expedia', 'google_hotels'],
  );
  assert.ok(links[0].url.includes('airbnb.ca') && links[0].url.includes('currency=CAD'));
  assert.ok(links[1].url.includes('booking.com') && links[1].url.includes('selected_currency=CAD'));
});

test('buildHotelBookingUrl creates Google Travel Hotels search link with dates', () => {
  const url = buildHotelBookingUrl('Hôtel Mont-Blanc', 'Chamonix, France', '2026-07-10', '2026-07-13');
  assert.ok(url.startsWith('https://www.google.com/travel/hotels?'));
  assert.ok(url.includes('checkin=2026-07-10'));
  assert.ok(url.includes('checkout=2026-07-13'));
});

test('computeBookingTripDay maps booking date to exact trip day', () => {
  assert.equal(computeBookingTripDay('2026-07-12', '2026-07-10', 5), 3);
  assert.equal(computeBookingTripDay('2026-07-08', '2026-07-10', 5), 1);
  assert.equal(computeBookingTripDay('2026-07-20', '2026-07-10', 5), 5);
});

test('computeDayScheduleSummary and buildCalendarTimedEventPayload compute totals and dates', () => {
  const summary = computeDayScheduleSummary([
    {lat: 45.9237, lng: 6.8694, travelMode: 'WALKING'},
    {lat: 45.9337, lng: 6.8694, travelMode: 'WALKING'},
  ]);
  assert.ok(summary.totalKm > 1 && summary.totalTravelMin >= 10);

  const cal = buildCalendarTimedEventPayload(
    {title: 'Alpes', destination: 'Chamonix', startDate: '2026-07-10'},
    {
      name: 'Téléphérique',
      dayNumber: 2,
      travelMode: 'WALKING',
      startTime: '09:30',
      durationMin: 120,
      notes: 'Réserver tôt',
    },
  );
  assert.equal(cal.dateIso, '2026-07-11');
  assert.equal(cal.startTime, '09:30');
  assert.equal(cal.durationMin, 120);
});

test('buildGoogleMapsLegDirectionsUrl routes flights to Google Flights and matches driving/transit modes', () => {
  const flightUrl = buildGoogleMapsLegDirectionsUrl(
    {name: 'Princeville, QC', lat: 46.17, lng: -71.88},
    {name: 'Aeroporto de Lisboa', lat: 38.77, lng: -9.13},
    'FLIGHT',
    {departDate: '2026-07-12'},
  );
  assert.ok(flightUrl.startsWith('https://www.google.com/travel/flights?'));
  assert.ok(flightUrl.includes('curr=CAD'));
  assert.ok(flightUrl.includes('2026-07-12'));

  // Long intercity leg marked WALKING by mistake must automatically upgrade to driving
  const roadUrl = buildGoogleMapsLegDirectionsUrl(
    {name: 'Montréal', lat: 45.5017, lng: -73.5673},
    {name: 'Toronto', lat: 43.6532, lng: -79.3832},
    'WALKING',
  );
  assert.ok(roadUrl.includes('travelmode=driving'));

  // Day URL with a driving leg must pick driving (not walking)
  const dayDriveUrl = buildGoogleMapsDayUrl([
    {name: 'Princeville', lat: 46.17, lng: -71.88, travelMode: 'WALKING'},
    {name: 'Kingston', lat: 44.23, lng: -76.48, travelMode: 'DRIVING'},
    {name: 'Toronto', lat: 43.65, lng: -79.38, travelMode: 'DRIVING'},
  ]);
  assert.ok(dayDriveUrl && dayDriveUrl.includes('travelmode=driving'));

  const directFlight = buildGoogleFlightsUrl('Montréal', 'Lisbonne', '2026-07-12', '2026-07-18');
  assert.ok(directFlight.startsWith('https://www.google.com/travel/flights?q='));
  assert.ok(directFlight.includes('curr=CAD'));
  assert.ok(directFlight.includes('hl=fr'));
  assert.ok(
    decodeURIComponent(directFlight).includes('Flights to LIS from YUL on 2026-07-12 through 2026-07-18'),
  );

  // Raw street addresses + terminal noise must sanitize cleanly into valid airports
  const noisyFlight = buildGoogleFlightsUrl(
    'Division Placage Husky, 125 Bd Carignan O, Princeville, Quebec G6L 4M3',
    'Portfolio, Zona No Schengen, Aeroporto de Lisboa T1, 1700-008 Lisboa, Portugal',
    '2026-07-12',
  );
  assert.ok(
    decodeURIComponent(noisyFlight).includes('Flights to LIS from YUL on 2026-07-12 one way'),
  );
  assert.ok(!noisyFlight.includes('Division'));
  assert.ok(!noisyFlight.includes('Schengen'));
});

test('resolveRealLodgingUrl keeps direct Airbnb /rooms/ listings and builds clean location-only Airbnb search URLs', () => {
  const direct = resolveRealLodgingUrl(
    {
      name: 'Loft Alfama',
      platform: 'Airbnb',
      url: 'https://www.airbnb.ca/rooms/53124901',
    },
    'Lisbonne, Portugal',
    '2026-07-12',
    '2026-07-18',
  );
  assert.equal(direct.isDirectListing, true);
  assert.equal(direct.platformLabel, 'Annonce Airbnb');
  assert.ok(direct.url.includes('/rooms/53124901'));
  assert.ok(direct.url.includes('currency=CAD'));

  const fallback = resolveRealLodgingUrl(
    {
      name: 'Superbe Loft Vue Fleuve Superhost',
      platform: 'Airbnb',
      neighborhood: 'Alfama',
      pricePerNightCad: 160,
    },
    'Lisbonne, Portugal',
    '2026-07-12',
    '2026-07-18',
  );
  assert.equal(fallback.isDirectListing, false);
  assert.ok(fallback.url.startsWith('https://www.airbnb.ca/s/homes?'));
  assert.ok(fallback.url.includes('query=Alfama%2C+Lisbonne%2C+Portugal'));
  assert.ok(!fallback.url.includes('Superhost'));
  assert.ok(fallback.url.includes('price_max=200'));

  // Placeholder/fake Airbnb IDs must be rejected and converted to real search URL
  const fakeId = resolveRealLodgingUrl(
    {
      name: 'Appartement Test',
      platform: 'Airbnb',
      url: 'https://www.airbnb.com/rooms/12345678',
    },
    'Lisbonne, Portugal',
  );
  assert.equal(fakeId.isDirectListing, false);
  assert.ok(fakeId.url.startsWith('https://www.airbnb.ca/s/homes?'));

  const search = buildAirbnbSearchUrl('Toronto, ON, Canada', {
    checkIn: '2026-07-15',
    checkOut: '2026-07-17',
  });
  assert.ok(search.startsWith('https://www.airbnb.ca/s/homes?'));
  assert.ok(search.includes('query=Toronto%2C+ON%2C+Canada'));
});
