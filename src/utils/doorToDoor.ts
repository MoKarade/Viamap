import type {LatLngPoint, TravelMode} from '../types/travel';
import {haversineKm} from './geo';
import {formatDurationMin} from './tripSchedule';

export type DoorToDoorMode = 'DRIVING' | 'TRANSIT' | 'FLIGHT';

export interface DoorToDoorOption {
  mode: DoorToDoorMode;
  labelFr: string;
  available: boolean;
  recommended: boolean;
  distanceKm: number;
  durationMin: number;
  durationLabel: string;
  priceMinEur: number;
  priceMaxEur: number;
  priceMinCad: number;
  priceMaxCad: number;
  priceLabel: string;
  co2Kg: number;
  note: string;
}

const EUR_TO_CAD = 1.49;

export interface DoorToDoorComparison {
  originLabel: string;
  destinationLabel: string;
  straightKm: number;
  recommendedMode: DoorToDoorMode;
  options: DoorToDoorOption[];
}

export function computeDoorToDoorComparison(
  origin: {label: string} & LatLngPoint,
  destination: {label: string} & LatLngPoint,
): DoorToDoorComparison {
  const straightKm = Math.max(1, Math.round(haversineKm(origin, destination)));
  const roadKm = Math.round(straightKm * 1.24);
  const railKm = Math.round(straightKm * 1.18);

  // 1. Driving (average 82 km/h including highway/urban mix + 15 min break every 250 km)
  const driveBreaksMin = Math.floor(roadKm / 250) * 15;
  const driveDurationMin = Math.max(15, Math.round((roadKm / 82) * 60) + driveBreaksMin);
  const driveAvailable = straightKm <= 2200;
  const driveCostBase = Math.round(roadKm * 0.16);
  const drivePriceMin = Math.max(8, Math.round(driveCostBase * 0.8));
  const drivePriceMax = Math.max(drivePriceMin + 10, Math.round(driveCostBase * 1.25));
  const drivePriceMinCad = Math.round(drivePriceMin * EUR_TO_CAD);
  const drivePriceMaxCad = Math.round(drivePriceMax * EUR_TO_CAD);
  const driveCo2 = Math.max(1, Math.round(roadKm * 0.165));

  // 2. Train / Transit
  const railSpeedKmh = railKm < 120 ? 75 : railKm < 350 ? 135 : 175;
  const railOverheadMin = railKm < 80 ? 20 : 35;
  const railDurationMin = Math.max(25, Math.round((railKm / railSpeedKmh) * 60) + railOverheadMin);
  const railAvailable = straightKm <= 1650;
  const railPriceMin = Math.max(12, Math.round(railKm * 0.11));
  const railPriceMax = Math.max(railPriceMin + 15, Math.round(railKm * 0.24));
  const railPriceMinCad = Math.round(railPriceMin * EUR_TO_CAD);
  const railPriceMaxCad = Math.round(railPriceMax * EUR_TO_CAD);
  const railCo2 = Math.max(1, Math.round(railKm * 0.016));

  // 3. Flight
  const flightAvailable = straightKm >= 240;
  const flightAirMin = Math.round((straightKm / 780) * 60) + 25;
  const flightDurationMin = flightAirMin + 145;
  const flightPriceMin = Math.max(55, Math.round(45 + straightKm * 0.09));
  const flightPriceMax = Math.max(flightPriceMin + 45, Math.round(95 + straightKm * 0.19));
  const flightPriceMinCad = Math.round(flightPriceMin * EUR_TO_CAD);
  const flightPriceMaxCad = Math.round(flightPriceMax * EUR_TO_CAD);
  const flightCo2 = Math.max(15, Math.round(straightKm * 0.22));

  let recommendedMode: DoorToDoorMode = 'TRANSIT';
  if (straightKm < 120) {
    recommendedMode = 'DRIVING';
  } else if (straightKm <= 760) {
    recommendedMode = 'TRANSIT';
  } else {
    recommendedMode = 'FLIGHT';
  }

  const options: DoorToDoorOption[] = [
    {
      mode: 'DRIVING',
      labelFr: 'Voiture',
      available: driveAvailable,
      recommended: recommendedMode === 'DRIVING',
      distanceKm: roadKm,
      durationMin: driveDurationMin,
      durationLabel: formatDurationMin(driveDurationMin),
      priceMinEur: drivePriceMin,
      priceMaxEur: drivePriceMax,
      priceMinCad: drivePriceMinCad,
      priceMaxCad: drivePriceMaxCad,
      priceLabel: `${drivePriceMinCad}–${drivePriceMaxCad} $ CAD`,
      co2Kg: driveCo2,
      note: driveAvailable
        ? 'Carburant + péages estimés (pauses incluses)'
        : 'Distance très longue en voiture',
    },
    {
      mode: 'TRANSIT',
      labelFr: 'Train',
      available: railAvailable,
      recommended: recommendedMode === 'TRANSIT',
      distanceKm: railKm,
      durationMin: railDurationMin,
      durationLabel: formatDurationMin(railDurationMin),
      priceMinEur: railPriceMin,
      priceMaxEur: railPriceMax,
      priceMinCad: railPriceMinCad,
      priceMaxCad: railPriceMaxCad,
      priceLabel: `${railPriceMinCad}–${railPriceMaxCad} $ CAD`,
      co2Kg: railCo2,
      note: railAvailable
        ? 'Porte-à-porte gares incluses · très bas carbone'
        : 'Liaison ferroviaire très longue',
    },
    {
      mode: 'FLIGHT',
      labelFr: 'Avion',
      available: flightAvailable,
      recommended: recommendedMode === 'FLIGHT',
      distanceKm: straightKm,
      durationMin: flightDurationMin,
      durationLabel: formatDurationMin(flightDurationMin),
      priceMinEur: flightPriceMin,
      priceMaxEur: flightPriceMax,
      priceMinCad: flightPriceMinCad,
      priceMaxCad: flightPriceMaxCad,
      priceLabel: `${flightPriceMinCad}–${flightPriceMaxCad} $ CAD`,
      co2Kg: flightCo2,
      note: flightAvailable
        ? 'Inclut transferts aéroport & embarquement (~2h25)'
        : 'Trop court pour un vol',
    },
  ];

  return {
    originLabel: origin.label,
    destinationLabel: destination.label,
    straightKm,
    recommendedMode,
    options,
  };
}

export function mapDoorToDoorToTravelMode(mode: DoorToDoorMode): TravelMode {
  return mode;
}
