import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoApplyActions,
  buildMapPointTripPrompt,
  computeArtifactBriefStats,
  detectNeededCapabilities,
  formatQuestionAnswersMessage,
  normalizeStructuredAgentResponse,
  summarizeArtifactTab,
  summarizeAutoAppliedActions,
  type AgentAppAction,
  type AgentQuickQuestion,
  type TravelArtifact,
} from './travelAgents';

test('detectNeededCapabilities triggers fast discovery on short open turn-1 prompt', () => {
  const res = detectNeededCapabilities('Aide-moi à organiser un voyage à Lisbonne', 1);
  assert.equal(res.likelyNeedsDiscovery, true);
  assert.equal(res.runScout, false);
  assert.equal(res.runTransport, false);
  assert.equal(res.runBudget, false);
});

test('detectNeededCapabilities enforces turn-1 discovery for planner unless skipped or already answered', () => {
  const full = detectNeededCapabilities(
    'Construis un voyage complet prêt à partir de 3 jours à Chamonix',
    1,
    {specialist: 'planner'},
  );
  assert.equal(full.likelyNeedsDiscovery, true);
  assert.equal(full.shouldProposeThreeOptions, false);

  const skipped = detectNeededCapabilities(
    'Construis un voyage complet prêt à partir de 3 jours à Chamonix',
    1,
    {specialist: 'planner', skipDiscovery: true},
  );
  assert.equal(skipped.likelyNeedsDiscovery, false);
  assert.equal(skipped.shouldProposeThreeOptions, true);
  assert.equal(skipped.runScout, true);
  assert.equal(skipped.runTransport, true);
  assert.equal(skipped.runBudget, true);

  const transportOnly = detectNeededCapabilities('Compare les prix TGV et avion vers Lyon', 2);
  assert.equal(transportOnly.runTransport, true);
  assert.equal(transportOnly.runBudget, true);
});

test('formatQuestionAnswersMessage formats multi-question answers cleanly in French', () => {
  const questions: AgentQuickQuestion[] = [
    {id: 'pace', question: 'Quel rythme préférez-vous ?', options: ['Détendu', 'Équilibré', 'Intense']},
    {id: 'mode', question: 'Comment y aller ?', options: ['Train', 'Avion']},
  ];
  const msg = formatQuestionAnswersMessage(
    questions,
    {pace: ['Équilibré'], mode: ['Train']},
    'Avec 1 rando nature',
  );
  assert.equal(
    msg,
    'Quel rythme préférez-vous : Équilibré · Comment y aller : Train · Avec 1 rando nature',
  );
});

test('normalizeStructuredAgentResponse normalizes quickQuestions, stage, and auto-generates finalBrief', () => {
  const discovery = normalizeStructuredAgentResponse(
    {
      summary: 'Super idée ! Précisons 2 points pour bâtir le séjour idéal.',
      stage: 'discover',
      quickQuestions: [
        {id: 'q1', question: 'Quel rythme ?', options: ['Détendu', 'Équilibré', 'Intense']},
        {id: 'q2', question: 'Mode d’accès ?', options: ['Train', 'Avion', 'Voiture']},
      ],
      followUps: [],
    },
    'team',
    'EUR',
  );
  assert.equal(discovery.stage, 'discover');
  assert.equal(discovery.quickQuestions.length, 2);
  assert.equal(discovery.finalBrief, undefined);

  const ready = normalizeStructuredAgentResponse(
    {
      summary: 'Votre séjour de 2 jours est prêt à appliquer !',
      stage: 'ready',
      artifacts: [
        {
          type: 'day_plan',
          title: 'Plan 2 jours',
          days: [
            {
              dayNumber: 1,
              theme: 'Centre & lac',
              stops: [
                {name: 'Téléphérique', category: 'sight', travelMode: 'WALKING', startTime: '09:00', tip: 'Arriver tôt'},
                {name: 'Bistrot local', category: 'restaurant', travelMode: 'WALKING', startTime: '12:30', tip: 'Menu du midi'},
              ],
            },
          ],
        },
        {
          type: 'budget_estimate',
          title: 'Budget estimé',
          currency: 'EUR',
          items: [
            {label: 'Hôtel 2 nuits', category: 'lodging', amount: 280},
            {label: 'Repas', category: 'food', amount: 120},
          ],
        },
      ],
    },
    'team',
    'EUR',
  );

  assert.equal(ready.stage, 'ready');
  assert.ok(ready.finalBrief);
  assert.equal(ready.finalBrief?.readyToApply, true);
  assert.ok(ready.finalBrief?.highlights.some((h) => h.includes('400 EUR')));

  const stats = computeArtifactBriefStats(ready.artifacts, 'EUR');
  assert.equal(stats.stopsCount, 2);
  assert.equal(stats.budgetTotal, 400);
});

test('summarizeArtifactTab produces compact tab labels and KPI counts for every artifact type', () => {
  const dayTab = summarizeArtifactTab(
    {
      type: 'day_plan',
      title: 'Plan Alpes',
      days: [
        {
          dayNumber: 1,
          theme: 'Sommet',
          stops: [{name: 'Aiguille', category: 'sight', travelMode: 'WALKING', tip: 'Vue panoramique'}],
        },
        {
          dayNumber: 2,
          theme: 'Lac',
          stops: [
            {name: 'Lac Blanc', category: 'hike', travelMode: 'HIKING', tip: 'Départ tôt'},
            {name: 'Refuge', category: 'restaurant', travelMode: 'WALKING', tip: 'Pause midi'},
          ],
        },
      ],
    },
    0,
  );
  assert.equal(dayTab.label, 'Programme');
  assert.equal(dayTab.badge, '2j · 3');

  const budgetTab = summarizeArtifactTab(
    {
      type: 'budget_estimate',
      title: 'Budget',
      currency: 'EUR',
      items: [
        {label: 'Train', category: 'transport', amount: 110},
        {label: 'Hôtel', category: 'lodging', amount: 240},
      ],
    },
    1,
  );
  assert.equal(budgetTab.label, 'Budget');
  assert.equal(budgetTab.badge, '350 EUR');

  const checkTab = summarizeArtifactTab(
    {type: 'checklist', title: 'Prépa', items: ['Gants', 'Billets']},
    2,
  );
  assert.equal(checkTab.label, 'Prépa');
  assert.equal(checkTab.badge, '2');
});

test('buildMapPointTripPrompt includes destination, coordinates, and departure origin and works with skipDiscovery', () => {
  const prompt = buildMapPointTripPrompt(
    {label: 'Annecy, France', lat: 45.8992, lng: 6.1294},
    {label: 'Lyon, France', lat: 45.764, lng: 4.8357, source: 'custom'},
  );
  assert.ok(prompt.includes('Annecy, France'));
  assert.ok(prompt.includes('45.8992, 6.1294'));
  assert.ok(prompt.includes('au départ de Lyon, France'));

  const caps = detectNeededCapabilities(prompt, 1, {specialist: 'planner', skipDiscovery: true});
  assert.equal(caps.likelyNeedsDiscovery, false);
  assert.equal(caps.runScout, true);
  assert.equal(caps.runTransport, true);
  assert.equal(caps.runBudget, true);
});

test('buildAutoApplyActions orders create_trip first, deduplicates stops/expenses/checklist, and ignores view-only actions', () => {
  const artifacts: TravelArtifact[] = [
    {
      type: 'day_plan',
      title: 'Plan Annecy',
      days: [
        {
          dayNumber: 1,
          theme: 'Vieille ville',
          stops: [
            {name: 'Palais de l’Île', category: 'sight', travelMode: 'WALKING', tip: 'Matin'},
            {name: 'Palais de l’Île', category: 'sight', travelMode: 'WALKING', tip: 'Doublon'},
            {name: 'Lac d’Annecy', category: 'hike', travelMode: 'WALKING', tip: 'Balade'},
          ],
        },
      ],
    },
    {
      type: 'places',
      title: 'Autres lieux',
      items: [{name: 'Ignored when day_plan exists', kind: 'Spot', category: 'sight', tip: 'Test'}],
    },
    {
      type: 'budget_estimate',
      title: 'Budget',
      currency: 'EUR',
      items: [
        {label: 'Train TER Lyon-Annecy', category: 'transport', amount: 38},
        {label: 'Hôtel centre', category: 'lodging', amount: 180},
      ],
    },
    {
      type: 'checklist',
      title: 'Prépa',
      group: 'booking',
      items: ['Réserver TER', 'Maillot de bain'],
    },
  ];

  const actions: AgentAppAction[] = [
    {
      id: 'act_1',
      type: 'focus_map',
      label: 'Carte',
      payload: {label: 'Annecy', lat: 45.9, lng: 6.12},
    },
    {
      id: 'act_2',
      type: 'create_trip',
      label: 'Créer Annecy',
      payload: {
        title: 'Escapade Annecy',
        destination: 'Annecy',
        startDate: '2026-07-01',
        endDate: '2026-07-03',
        budgetTarget: 450,
        budgetCurrency: 'EUR',
      },
    },
    {
      id: 'act_3',
      type: 'add_checklist_items',
      label: 'Prépa',
      payload: {
        items: [
          {label: 'Réserver TER', group: 'booking'},
          {label: 'Crème solaire', group: 'packing'},
        ],
      },
    },
  ];

  const autoActions = buildAutoApplyActions(artifacts, actions);
  assert.deepEqual(
    autoActions.map((a) => a.type),
    ['create_trip', 'add_stops', 'add_expenses', 'add_checklist_items'],
  );

  const stopsAct = autoActions[1];
  assert.equal(stopsAct.type, 'add_stops');
  if (stopsAct.type === 'add_stops') {
    assert.equal(stopsAct.payload.stops.length, 2);
  }

  const checkAct = autoActions[3];
  assert.equal(checkAct.type, 'add_checklist_items');
  if (checkAct.type === 'add_checklist_items') {
    assert.equal(checkAct.payload.items.length, 3);
  }

  const summary = summarizeAutoAppliedActions(autoActions);
  assert.ok(summary.includes('Voyage créé'));
  assert.ok(summary.includes('2 étapes'));
  assert.ok(summary.includes('2 postes budget'));
  assert.ok(summary.includes('3 tâches Prépa'));
});

test('buildMultiPointCircuitPrompt formats ordered stops with departure origin and activates full grounding', async () => {
  const {buildMultiPointCircuitPrompt} = await import('./travelAgents');
  const prompt = buildMultiPointCircuitPrompt(
    [
      {id: 'p1', label: 'Annecy, France', lat: 45.8992, lng: 6.1294},
      {id: 'p2', label: 'Chamonix, France', lat: 45.9237, lng: 6.8694},
      {id: 'p3', label: 'Genève, Suisse', lat: 46.2044, lng: 6.1432},
    ],
    {label: 'Lyon, France', lat: 45.764, lng: 4.8357, source: 'custom'},
  );
  assert.ok(prompt.includes('au départ de Lyon, France'));
  assert.ok(prompt.includes('1. Annecy, France'));
  assert.ok(prompt.includes('2. Chamonix, France'));
  assert.ok(prompt.includes('3. Genève, Suisse'));

  const caps = detectNeededCapabilities(prompt, 1, {specialist: 'planner', skipDiscovery: true});
  assert.equal(caps.likelyNeedsDiscovery, false);
  assert.equal(caps.runScout, true);
  assert.equal(caps.runTransport, true);
  assert.equal(caps.runBudget, true);
});

test('normalizeStructuredAgentResponse supports 5 discovery questions and 3-option CAD trip_options without premature auto-apply', () => {
  const discovery5 = normalizeStructuredAgentResponse(
    {
      summary: 'Prenons 30 secondes pour cerner votre voyage.',
      stage: 'discover',
      quickQuestions: [
        {id: 'q1', question: 'Durée souhaitée ?', options: ['3-4 jours', '1 semaine', '10-14 jours']},
        {id: 'q2', question: 'Budget approximatif en $ CAD ?', options: ['< 1 200 $ CAD', '1 200–2 500 $ CAD', '2 500+ $ CAD']},
        {id: 'q3', question: 'Avec qui voyagez-vous ?', options: ['Solo', 'En couple', 'Famille']},
        {id: 'q4', question: 'Style principal ?', options: ['Nature', 'Gastronomie', 'Culture'], multiSelect: true},
        {id: 'q5', question: 'Transport privilégié ?', options: ['Train', 'Avion', 'Voiture']},
      ],
    },
    'team',
    'CAD',
  );
  assert.equal(discovery5.stage, 'discover');
  assert.equal(discovery5.quickQuestions.length, 5);

  const optionsRes = normalizeStructuredAgentResponse(
    {
      summary: 'Voici 3 options travaillées en $ CAD.',
      stage: 'options',
      artifacts: [
        {
          type: 'trip_options',
          title: '3 itinéraires sur-mesure',
          options: [
            {
              id: 'opt_1',
              title: 'Charlevoix & Fjords',
              angle: 'Nature & Budget doux',
              whyItFits: 'Idéal pour un rythme calme sans vol.',
              destination: 'Charlevoix, Québec',
              durationDays: 5,
              totalBudgetCad: 1180,
              budgetBreakdown: {transport: 180, lodging: 520, food: 320, activities: 160},
              transportSummary: 'Route panoramique depuis Montréal (4h30)',
              highlights: ['Parc des Hautes-Gorges', 'Baie-Saint-Paul', 'Route du Fleuve'],
              tradeOff: 'Voiture recommandée sur place.',
              days: [
                {
                  dayNumber: 1,
                  theme: 'Arrivée & Baie-Saint-Paul',
                  stops: [
                    {name: 'Baie-Saint-Paul', category: 'sight', travelMode: 'DRIVING', startTime: '14:00', tip: 'Galeries'},
                  ],
                },
              ],
              checklist: ['Pass Sépaq'],
            },
            {
              id: 'opt_2',
              title: 'Gaspésie Complète',
              angle: 'Grand Road Trip',
              whyItFits: 'Grands paysages côtiers.',
              destination: 'Percé, Québec',
              durationDays: 6,
              totalBudgetCad: 1650,
              budgetBreakdown: {transport: 290, lodging: 740, food: 420, activities: 200},
              transportSummary: 'Route côtière 132',
              highlights: ['Rocher Percé', 'Forillon'],
              tradeOff: 'Plus de kilomètres de route.',
              days: [
                {
                  dayNumber: 1,
                  theme: 'Cap vers Rimouski',
                  stops: [{name: 'Parc du Bic', category: 'hike', travelMode: 'DRIVING', tip: 'Phoques'}],
                },
              ],
              checklist: ['Coupe-vent'],
            },
            {
              id: 'opt_3',
              title: 'Lisbonne & Sintra',
              angle: 'Évasion Europe',
              whyItFits: 'Culture et soleil en vol direct.',
              destination: 'Lisbonne, Portugal',
              durationDays: 7,
              totalBudgetCad: 2450,
              budgetBreakdown: {transport: 980, lodging: 780, food: 440, activities: 250},
              transportSummary: 'Vol direct depuis Montréal (6h45)',
              highlights: ['Alfama', 'Sintra'],
              tradeOff: 'Vol transatlantique.',
              days: [
                {
                  dayNumber: 1,
                  theme: 'Vieille ville',
                  stops: [{name: 'Alfama', category: 'sight', travelMode: 'WALKING', tip: 'Tram 28'}],
                },
              ],
              checklist: ['Passeport valide'],
            },
          ],
        },
      ],
    },
    'team',
    'CAD',
  );

  assert.equal(optionsRes.stage, 'options');
  assert.equal(optionsRes.artifacts.length, 1);
  assert.equal(optionsRes.artifacts[0].type, 'trip_options');
  if (optionsRes.artifacts[0].type === 'trip_options') {
    assert.equal(optionsRes.artifacts[0].options.length, 3);
    assert.equal(optionsRes.artifacts[0].options[0].budgetCurrency, 'CAD');
    assert.equal(optionsRes.artifacts[0].options[0].totalBudgetCad, 1180);
  }
  assert.deepEqual(buildAutoApplyActions(optionsRes.artifacts, optionsRes.actions), []);

  const followUpCaps = detectNeededCapabilities(
    'Durée : 1 semaine · Budget approximatif en $ CAD : 1 500–2 500 $ CAD · Rythme : Équilibré',
    2,
  );
  assert.equal(followUpCaps.shouldProposeThreeOptions, true);
});

test('SPECIALIST_AGENTS exposes all 9 dedicated travel agents with CAD focus and valid grounding preferences', async () => {
  const {SPECIALIST_AGENTS, getSpecialistAgentMeta, buildSpecialistMissions} = await import(
    './travelAgents'
  );

  assert.equal(SPECIALIST_AGENTS.length, 9);
  const expectedIds = [
    'planner',
    'lodging',
    'flights',
    'transit',
    'sights',
    'avoid',
    'food',
    'budget',
    'practical',
  ];
  assert.deepEqual(
    SPECIALIST_AGENTS.map((a) => a.id),
    expectedIds,
  );

  // Unknown id falls back safely to planner
  assert.equal(getSpecialistAgentMeta('unknown_role' as never).id, 'planner');
  assert.equal(getSpecialistAgentMeta('avoid').deepByDefault, true);
  assert.equal(getSpecialistAgentMeta('budget').deepByDefault, true);
  assert.equal(getSpecialistAgentMeta('lodging').groundingPreference, 'search');
  assert.equal(getSpecialistAgentMeta('flights').groundingPreference, 'search');

  // Every specialist produces destination-scoped CAD missions
  for (const agent of SPECIALIST_AGENTS) {
    const missions = buildSpecialistMissions(agent.id, 'Kyoto, Japon', 'Montréal, Canada');
    assert.ok(missions.length >= 2, `Expected >=2 missions for ${agent.id}`);
    assert.ok(
      missions.some((m) => m.prompt.includes('Kyoto')),
      `Expected Kyoto in missions for ${agent.id}`,
    );
  }
  const flightMissions = buildSpecialistMissions('flights', 'Kyoto, Japon', 'Montréal, Canada');
  assert.ok(
    flightMissions.some((m) => m.prompt.includes('Montréal') && m.prompt.includes('$ CAD')),
    'Flights mission should reference departure origin and $ CAD',
  );
});

test('normalizeStructuredAgentResponse normalizes multi-platform lodging_compare and detailed events artifacts', () => {
  const res = normalizeStructuredAgentResponse(
    {
      summary: 'Sélection multi-plateformes et concerts à Montréal en $ CAD.',
      stage: 'refine',
      artifacts: [
        {
          type: 'lodging_compare',
          title: 'Logements comparés (Airbnb, Booking, Vrbo)',
          destination: 'Montréal, Québec',
          platformsChecked: ['Airbnb', 'Booking.com', 'Vrbo', 'Expedia', 'Google Hôtels'],
          listings: [
            {
              name: 'Loft Plateau Mont-Royal',
              platform: 'Airbnb',
              propertyType: 'Appartement entier',
              neighborhood: 'Le Plateau',
              pricePerNightCad: 185,
              rating: '4.92 ★ (140)',
              featured: true,
              highlight: 'Balcon calme à 5 min du métro',
              cancellation: 'Annulation flexible 48h',
              lat: 45.5225,
              lng: -73.5778,
            },
            {
              name: 'Hôtel Saint-Paul',
              platform: 'Booking.com',
              propertyType: 'Hôtel boutique 4★',
              neighborhood: 'Vieux-Montréal',
              pricePerNightCad: 260,
              featured: false,
              highlight: 'Design historique près du Vieux-Port',
            },
          ],
        },
        {
          type: 'events',
          title: 'Concerts & spectacles',
          items: [
            {
              title: 'Concert Symphonique d’été',
              kind: 'Concert',
              who: 'Orchestre symphonique de Montréal',
              when: 'Samedi 18 juillet à 20h00',
              venue: 'Maison symphonique',
              address: '1600 Rue Saint-Urbain, Montréal',
              priceCad: '55–145 $ CAD',
              ticketSeller: 'Place des Arts (officiel)',
              ticketUrl: 'https://placedesarts.com',
              bookingTip: 'Réserver au balcon 2 semaines avant',
              lat: 45.5081,
              lng: -73.5673,
            },
          ],
        },
      ],
    },
    'lodging',
    'CAD',
  );

  assert.equal(res.artifacts.length, 2);
  assert.equal(res.artifacts[0].type, 'lodging_compare');
  if (res.artifacts[0].type === 'lodging_compare') {
    assert.equal(res.artifacts[0].listings.length, 2);
    assert.equal(res.artifacts[0].listings[0].featured, true);
    assert.equal(res.artifacts[0].listings[0].platform, 'Airbnb');
  }
  assert.equal(res.artifacts[1].type, 'events');
  if (res.artifacts[1].type === 'events') {
    assert.equal(res.artifacts[1].items[0].who, 'Orchestre symphonique de Montréal');
    assert.equal(res.artifacts[1].items[0].priceCad, '55–145 $ CAD');
  }

  const lodgingTab = summarizeArtifactTab(res.artifacts[0], 0);
  assert.equal(lodgingTab.label, 'Logements');
  assert.equal(lodgingTab.badge, '2 dispos');

  const eventsTab = summarizeArtifactTab(res.artifacts[1], 1);
  assert.equal(eventsTab.label, 'Événements');
  assert.equal(eventsTab.badge, '1');
});



