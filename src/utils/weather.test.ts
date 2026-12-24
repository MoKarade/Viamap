import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWeatherAdaptPrompt,
  buildWeatherSummaryForAi,
  mapGoogleWeatherType,
  mapWmoCodeToWeather,
} from './weather';

test('mapWmoCodeToWeather and mapGoogleWeatherType classify rainy and sunny days', () => {
  assert.equal(mapWmoCodeToWeather(0).isRainy, false);
  assert.equal(mapWmoCodeToWeather(63).isRainy, true);
  assert.equal(mapGoogleWeatherType('HEAVY_RAIN').isRainy, true);
  assert.equal(mapGoogleWeatherType('CLEAR').iconKind, 'sun');
});

test('buildWeatherSummaryForAi and buildWeatherAdaptPrompt include forecast details', () => {
  const days = [
    {
      date: '2026-07-10',
      dayShortFr: 'Ven 10',
      tempMin: 12,
      tempMax: 22,
      precipProb: 75,
      conditionLabel: 'Pluie',
      iconKind: 'rain' as const,
      isRainy: true,
    },
    {
      date: '2026-07-11',
      dayShortFr: 'Sam 11',
      tempMin: 14,
      tempMax: 25,
      precipProb: 10,
      conditionLabel: 'Ensoleillé',
      iconKind: 'sun' as const,
      isRainy: false,
    },
  ];
  const digest = buildWeatherSummaryForAi('Lisbonne', days);
  assert.ok(digest.includes('Lisbonne') && digest.includes('Pluie'));
  const prompt = buildWeatherAdaptPrompt('Lisbonne', days);
  assert.ok(prompt.includes('couverts') && prompt.includes('HH:MM'));
});
