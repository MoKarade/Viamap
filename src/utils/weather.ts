export type WeatherIconKind = 'sun' | 'partly' | 'cloud' | 'rain' | 'storm' | 'snow';

export interface DailyWeatherForecast {
  date: string;
  dayShortFr: string;
  tempMin: number;
  tempMax: number;
  precipProb: number;
  conditionLabel: string;
  iconKind: WeatherIconKind;
  isRainy: boolean;
}

export interface TripWeatherPayload {
  locationLabel?: string;
  source: 'google_weather' | 'open_meteo';
  days: DailyWeatherForecast[];
  fetchedAt: string;
}

const WEEKDAYS_FR = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

export function formatWeatherWeekdayFr(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${WEEKDAYS_FR[d.getUTCDay()]} ${d.getUTCDate()}`;
}

/**
 * Maps WMO weather codes (Open-Meteo) to concise French conditions.
 */
export function mapWmoCodeToWeather(code: number): {
  conditionLabel: string;
  iconKind: WeatherIconKind;
  isRainy: boolean;
} {
  if (code === 0) return {conditionLabel: 'Ensoleillé', iconKind: 'sun', isRainy: false};
  if (code === 1 || code === 2) {
    return {conditionLabel: 'Éclaircies', iconKind: 'partly', isRainy: false};
  }
  if (code === 3 || code === 45 || code === 48) {
    return {conditionLabel: 'Nuageux', iconKind: 'cloud', isRainy: false};
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return {conditionLabel: 'Pluie', iconKind: 'rain', isRainy: true};
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return {conditionLabel: 'Neige', iconKind: 'snow', isRainy: true};
  }
  if (code >= 95) {
    return {conditionLabel: 'Orage', iconKind: 'storm', isRainy: true};
  }
  return {conditionLabel: 'Variable', iconKind: 'partly', isRainy: false};
}

/**
 * Maps Google Maps Platform Weather API `weatherCondition.type` values to concise French conditions.
 */
export function mapGoogleWeatherType(type?: string): {
  conditionLabel: string;
  iconKind: WeatherIconKind;
  isRainy: boolean;
} {
  const up = (type || '').toUpperCase();
  if (up === 'CLEAR' || up === 'MOSTLY_CLEAR') {
    return {conditionLabel: 'Ensoleillé', iconKind: 'sun', isRainy: false};
  }
  if (up.includes('PARTLY_CLOUDY')) {
    return {conditionLabel: 'Éclaircies', iconKind: 'partly', isRainy: false};
  }
  if (up.includes('CLOUD') || up.includes('FOG') || up.includes('HAZE')) {
    return {conditionLabel: 'Nuageux', iconKind: 'cloud', isRainy: false};
  }
  if (up.includes('THUNDER') || up.includes('STORM')) {
    return {conditionLabel: 'Orage', iconKind: 'storm', isRainy: true};
  }
  if (up.includes('SNOW') || up.includes('SLEET') || up.includes('ICE')) {
    return {conditionLabel: 'Neige', iconKind: 'snow', isRainy: true};
  }
  if (up.includes('RAIN') || up.includes('SHOWERS') || up.includes('DRIZZLE')) {
    return {conditionLabel: 'Pluie', iconKind: 'rain', isRainy: true};
  }
  return {conditionLabel: 'Variable', iconKind: 'partly', isRainy: false};
}

export function buildWeatherSummaryForAi(
  destination: string,
  days: DailyWeatherForecast[],
): string {
  if (!days || days.length === 0) return '';
  const summaryParts = days.slice(0, 4).map(
    (d) =>
      `${d.dayShortFr}: ${d.conditionLabel} ${Math.round(d.tempMin)}–${Math.round(d.tempMax)}°C (pluie ${Math.round(d.precipProb)}%)`,
  );
  return `Météo locale réelle à ${destination} : ${summaryParts.join(' | ')}.`;
}

export function buildWeatherAdaptPrompt(
  destination: string,
  days: DailyWeatherForecast[],
): string {
  const hasRain = days.some((d) => d.isRainy || d.precipProb >= 45);
  const digest = buildWeatherSummaryForAi(destination, days);
  if (hasRain) {
    return `${digest} Adapte mon programme jour par jour : bascule les créneaux pluvieux vers des lieux couverts (musées, marchés, cafés, visites abritées) et garde les balades/nature sur les créneaux secs. Donne des horaires précis (HH:MM).`;
  }
  return `${digest} Optimise mon programme jour par jour pour profiter des créneaux ensoleillés (nature, points de vue, balades le matin/fin d'après-midi) avec horaires précis (HH:MM) et pauses adaptées.`;
}
