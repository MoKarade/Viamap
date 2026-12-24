import alpesCover from '../assets/images/alpes_chamonix_cover_1798036709148.jpg';
import amalfiCover from '../assets/images/amalfi_coast_cover_1798036708257.jpg';
import kyotoCover from '../assets/images/kyoto_autumn_cover_1798036708756.jpg';
import type {TravelMode, WaypointCategory} from '../types/travel';

export interface StarterTripWaypointInput {
  name: string;
  address?: string;
  category: WaypointCategory;
  lat: number;
  lng: number;
  dayNumber: number;
  travelMode: TravelMode;
  startTime: string;
  durationMin: number;
  notes?: string;
  estimatedCost?: number;
}

export interface StarterTripOption {
  id: 'alpes' | 'amalfi' | 'kyoto';
  title: string;
  shortTitle: string;
  tagline: string;
  destination: string;
  durationDays: number;
  budgetTarget: number;
  budgetCurrency: string;
  primaryModeLabel: string;
  coverUrl: string;
  center: {lat: number; lng: number};
  waypoints: StarterTripWaypointInput[];
}

export const STARTER_TRIP_OPTIONS: StarterTripOption[] = [
  {
    id: 'alpes',
    title: 'Alpes & Lac Blanc',
    shortTitle: 'Alpes & Mont-Blanc',
    tagline: 'Rando panoramique, train de montagne & fondue savoyarde',
    destination: 'Chamonix-Mont-Blanc, France',
    durationDays: 3,
    budgetTarget: 980,
    budgetCurrency: 'CAD',
    primaryModeLabel: 'Rando & Train',
    coverUrl: alpesCover,
    center: {lat: 45.9237, lng: 6.8694},
    waypoints: [
      {
        name: 'Gare de Chamonix — Arrivée',
        address: 'Place de la Gare, Chamonix-Mont-Blanc',
        category: 'transport',
        lat: 45.9226,
        lng: 6.8736,
        dayNumber: 1,
        travelMode: 'TRANSIT',
        startTime: '09:00',
        durationMin: 45,
        notes: 'Dépose bagages puis départ vers la télécabine de la Flégère',
      },
      {
        name: 'Télécabine de la Flégère — Départ sentier',
        address: 'Les Praz, Chamonix-Mont-Blanc',
        category: 'hike',
        lat: 45.9403,
        lng: 6.8856,
        dayNumber: 1,
        travelMode: 'HIKING',
        startTime: '10:00',
        durationMin: 120,
        notes: 'Montée panoramique face au massif du Mont-Blanc',
        estimatedCost: 24,
      },
      {
        name: 'Refuge du Lac Blanc (2352 m)',
        address: 'Réserve des Aiguilles Rouges',
        category: 'hike',
        lat: 45.9808,
        lng: 6.8906,
        dayNumber: 1,
        travelMode: 'HIKING',
        startTime: '12:45',
        durationMin: 120,
        notes: 'Vue miroir sur le Mont-Blanc et pique-nique au lac',
      },
      {
        name: 'Aiguille du Midi (3842 m)',
        address: '100 Place de l’Aiguille du Midi, Chamonix',
        category: 'sight',
        lat: 45.8789,
        lng: 6.8874,
        dayNumber: 2,
        travelMode: 'TRANSIT',
        startTime: '08:30',
        durationMin: 150,
        notes: 'Téléphérique matinal + terrasse panoramique Pas dans le Vide',
        estimatedCost: 75,
      },
      {
        name: 'Train du Montenvers & Mer de Glace',
        address: '35 Place de la Mer de Glace, Chamonix',
        category: 'sight',
        lat: 45.9325,
        lng: 6.9178,
        dayNumber: 2,
        travelMode: 'TRANSIT',
        startTime: '14:00',
        durationMin: 150,
        notes: 'Train à crémaillère rouge jusqu’au glacier',
        estimatedCost: 39,
      },
      {
        name: 'Centre de Chamonix — Dîner savoyard',
        address: 'Rue du Docteur Paccard, Chamonix',
        category: 'restaurant',
        lat: 45.9237,
        lng: 6.8694,
        dayNumber: 3,
        travelMode: 'WALKING',
        startTime: '12:00',
        durationMin: 90,
        notes: 'Spécialités locales avant le trajet retour',
        estimatedCost: 38,
      },
    ],
  },
  {
    id: 'amalfi',
    title: 'Road-Trip Côte Amalfitaine',
    shortTitle: 'Côte Amalfitaine',
    tagline: 'Villages perchés, route côtière mythique & criques turquoise',
    destination: 'Positano & Amalfi, Italie',
    durationDays: 3,
    budgetTarget: 1280,
    budgetCurrency: 'CAD',
    primaryModeLabel: 'Voiture & Balade',
    coverUrl: amalfiCover,
    center: {lat: 40.6281, lng: 14.485},
    waypoints: [
      {
        name: 'Sorrente — Belvédère & départ côtier',
        address: 'Piazza Tasso, Sorrento',
        category: 'sight',
        lat: 40.6263,
        lng: 14.3758,
        dayNumber: 1,
        travelMode: 'DRIVING',
        startTime: '09:30',
        durationMin: 90,
        notes: 'Café sur la falaise avant d’emprunter la route SS163',
      },
      {
        name: 'Positano — Spiaggia Grande',
        address: 'Via Marina Grande, Positano',
        category: 'sight',
        lat: 40.6281,
        lng: 14.485,
        dayNumber: 1,
        travelMode: 'DRIVING',
        startTime: '12:00',
        durationMin: 180,
        notes: 'Ruelles colorées, plage principale et déjeuner vue mer',
        estimatedCost: 45,
      },
      {
        name: 'Sentier des Dieux (Bomerano → Nocelle)',
        address: 'Piazza Paolo Capasso, Agerola',
        category: 'hike',
        lat: 40.6268,
        lng: 14.5446,
        dayNumber: 2,
        travelMode: 'HIKING',
        startTime: '08:30',
        durationMin: 180,
        notes: 'Randonnée panoramique au-dessus de la mer Tyrrhénienne',
      },
      {
        name: 'Amalfi — Cathédrale Sant’Andrea',
        address: 'Piazza Duomo, Amalfi',
        category: 'sight',
        lat: 40.634,
        lng: 14.6027,
        dayNumber: 2,
        travelMode: 'DRIVING',
        startTime: '14:30',
        durationMin: 150,
        notes: 'Cloître du Paradis et granita au citron d’Amalfi',
        estimatedCost: 20,
      },
      {
        name: 'Ravello — Jardins de Villa Cimbrone',
        address: 'Via Santa Chiara 26, Ravello',
        category: 'sight',
        lat: 40.6462,
        lng: 14.6114,
        dayNumber: 3,
        travelMode: 'DRIVING',
        startTime: '10:00',
        durationMin: 150,
        notes: 'Terrasse de l’Infini surplombant tout le golfe',
        estimatedCost: 12,
      },
      {
        name: 'Atrani — Déjeuner en bord de plage',
        address: 'Piazza Umberto I, Atrani',
        category: 'restaurant',
        lat: 40.6361,
        lng: 14.6085,
        dayNumber: 3,
        travelMode: 'WALKING',
        startTime: '13:30',
        durationMin: 90,
        notes: 'Village authentique à 5 min d’Amalfi',
        estimatedCost: 35,
      },
    ],
  },
  {
    id: 'kyoto',
    title: 'Escapade Kyoto & Nara',
    shortTitle: 'Kyoto & Nara',
    tagline: 'Temples au lever du soleil, bambouseraie & trains rapides',
    destination: 'Kyoto, Japon',
    durationDays: 3,
    budgetTarget: 1650,
    budgetCurrency: 'CAD',
    primaryModeLabel: 'Train & Marche',
    coverUrl: kyotoCover,
    center: {lat: 35.0116, lng: 135.7681},
    waypoints: [
      {
        name: 'Sanctuaire Fushimi Inari-taisha',
        address: '68 Fukakusa Yabunouchicho, Fushimi Ward, Kyoto',
        category: 'sight',
        lat: 34.9671,
        lng: 135.7727,
        dayNumber: 1,
        travelMode: 'TRANSIT',
        startTime: '08:00',
        durationMin: 120,
        notes: 'Arriver tôt pour parcourir les milliers de torii vermillon',
      },
      {
        name: 'Quartier de Gion & Kiyomizu-dera',
        address: 'Higashiyama Ward, Kyoto',
        category: 'sight',
        lat: 34.9949,
        lng: 135.785,
        dayNumber: 1,
        travelMode: 'WALKING',
        startTime: '13:30',
        durationMin: 180,
        notes: 'Ruelles en bois Ninenzaka et maisons de thé traditionnelles',
        estimatedCost: 25,
      },
      {
        name: 'Bambouseraie d’Arashiyama & Tenryu-ji',
        address: 'Sagaogurayama, Ukyo Ward, Kyoto',
        category: 'hike',
        lat: 35.0168,
        lng: 135.6713,
        dayNumber: 2,
        travelMode: 'TRANSIT',
        startTime: '08:30',
        durationMin: 150,
        notes: 'Train JR Sagano depuis Kyoto Station (17 min)',
        estimatedCost: 15,
      },
      {
        name: 'Marché Nishiki — Street-food',
        address: 'Nakagyo Ward, Kyoto',
        category: 'restaurant',
        lat: 35.005,
        lng: 135.7649,
        dayNumber: 2,
        travelMode: 'TRANSIT',
        startTime: '13:00',
        durationMin: 90,
        notes: 'Dégustation matcha, brochettes et spécialités de Kyoto',
        estimatedCost: 22,
      },
      {
        name: 'Parc de Nara & Temple Todai-ji',
        address: 'Zoshicho, Nara',
        category: 'sight',
        lat: 34.689,
        lng: 135.8398,
        dayNumber: 3,
        travelMode: 'TRANSIT',
        startTime: '09:30',
        durationMin: 210,
        notes: '45 min en train JR Nara Line — daims en liberté et Grand Bouddha',
        estimatedCost: 18,
      },
      {
        name: 'Pontocho Alley — Dîner au bord de la Kamo',
        address: 'Pontocho, Nakagyo Ward, Kyoto',
        category: 'restaurant',
        lat: 35.0061,
        lng: 135.7711,
        dayNumber: 3,
        travelMode: 'TRANSIT',
        startTime: '18:30',
        durationMin: 90,
        notes: 'Allée illuminée aux lanternes pour conclure le séjour',
        estimatedCost: 40,
      },
    ],
  },
];

export function resolveTripCoverImage(destination?: string, title?: string): string {
  const hay = `${destination || ''} ${title || ''}`.toLowerCase();
  if (
    /(alpe|chamonix|mont[- ]blanc|montagne|rando|pyr[eé]n|suisse|dolomit|norv[eè]ge|islande|canada|patagon|trek|lac|neige)/.test(
      hay,
    )
  ) {
    return alpesCover;
  }
  if (
    /(amalfi|positano|italie|mer|plage|c[oô]te|corse|gr[eè]ce|portugal|espagne|croatie|sicile|sardaigne|nice|marseille|bretagne|road)/.test(
      hay,
    )
  ) {
    return amalfiCover;
  }
  if (
    /(kyoto|nara|japon|tokyo|asie|temple|bali|vietnam|cor[eé]e|tha[iï]|paris|londres|rome|lisbonne|prague|ville|city)/.test(
      hay,
    )
  ) {
    return kyotoCover;
  }
  return alpesCover;
}
