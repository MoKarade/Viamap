import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pushAiHistoryEntry,
  removeAiHistoryEntriesThrough,
  type AiChangeHistoryEntry,
  type TripWorkspaceSnapshot,
} from './aiHistory';

function makeSnapshot(tripTitle: string): TripWorkspaceSnapshot {
  return {
    trips: [
      {
        id: 't1',
        ownerId: 'local',
        title: tripTitle,
        destination: 'Chamonix',
        startDate: '2026-06-01',
        endDate: '2026-06-04',
        status: 'planned',
        budgetCurrency: 'EUR',
        budgetTarget: 900,
        offlineCached: false,
      },
    ],
    waypoints: {t1: []},
    notes: {t1: []},
    tracks: {t1: []},
    expenses: {t1: []},
    activeTripId: 't1',
    checklistByTrip: {t1: []},
  };
}

test('pushAiHistoryEntry clones snapshots immutably and caps length', () => {
  let history: AiChangeHistoryEntry[] = [];
  const snap = makeSnapshot('Initial');
  history = pushAiHistoryEntry(
    history,
    {
      id: 'h1',
      createdAt: '2026-12-22T12:00:00.000Z',
      summary: '3 étapes ajoutées',
      tripTitle: 'Initial',
      before: snap,
    },
    2,
  );
  // Mutating original should not mutate stored history
  snap.trips[0].title = 'Mutated';
  assert.equal(history[0].before.trips[0].title, 'Initial');

  history = pushAiHistoryEntry(
    history,
    {
      id: 'h2',
      createdAt: '2026-12-22T12:01:00.000Z',
      summary: 'Budget mis à jour',
      tripTitle: 'Initial',
      before: makeSnapshot('Step 2'),
    },
    2,
  );
  history = pushAiHistoryEntry(
    history,
    {
      id: 'h3',
      createdAt: '2026-12-22T12:02:00.000Z',
      summary: 'Checklist mise à jour',
      tripTitle: 'Initial',
      before: makeSnapshot('Step 3'),
    },
    2,
  );
  assert.equal(history.length, 2);
  assert.equal(history[0].id, 'h3');
  assert.equal(history[1].id, 'h2');
});

test('removeAiHistoryEntriesThrough restores chosen entry and drops newer entries', () => {
  let history: AiChangeHistoryEntry[] = [];
  history = pushAiHistoryEntry(history, {
    id: 'h1',
    createdAt: '2026-12-22T12:00:00.000Z',
    summary: 'Modif 1',
    tripTitle: 'V1',
    before: makeSnapshot('V1'),
  });
  history = pushAiHistoryEntry(history, {
    id: 'h2',
    createdAt: '2026-12-22T12:01:00.000Z',
    summary: 'Modif 2',
    tripTitle: 'V2',
    before: makeSnapshot('V2'),
  });
  const {restored, remaining} = removeAiHistoryEntriesThrough(history, 'h1');
  assert.equal(restored?.id, 'h1');
  assert.equal(restored?.before.trips[0].title, 'V1');
  assert.equal(remaining.length, 0);
});
