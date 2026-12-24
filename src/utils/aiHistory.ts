import type {Expense, RecordedTrack, Trip, TripNote, Waypoint} from '../types/travel';
import type {TripChecklistItem} from './tripInsights';

export interface TripWorkspaceSnapshot {
  trips: Trip[];
  waypoints: Record<string, Waypoint[]>;
  notes: Record<string, TripNote[]>;
  tracks: Record<string, RecordedTrack[]>;
  expenses: Record<string, Expense[]>;
  activeTripId: string | null;
  checklistByTrip: Record<string, TripChecklistItem[]>;
}

export interface AiChangeHistoryEntry {
  id: string;
  createdAt: string;
  summary: string;
  tripTitle: string;
  messageId?: string;
  before: TripWorkspaceSnapshot;
}

export function cloneWorkspaceSnapshot(snapshot: TripWorkspaceSnapshot): TripWorkspaceSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as TripWorkspaceSnapshot;
}

export function pushAiHistoryEntry(
  history: AiChangeHistoryEntry[],
  entry: AiChangeHistoryEntry,
  maxEntries = 10,
): AiChangeHistoryEntry[] {
  const safeMax = Math.max(1, maxEntries);
  const filtered = history.filter((item) => item.id !== entry.id);
  return [
    {
      ...entry,
      before: cloneWorkspaceSnapshot(entry.before),
    },
    ...filtered,
  ].slice(0, safeMax);
}

export function removeAiHistoryEntriesThrough(
  history: AiChangeHistoryEntry[],
  targetId: string,
): {restored: AiChangeHistoryEntry | null; remaining: AiChangeHistoryEntry[]} {
  const idx = history.findIndex((item) => item.id === targetId);
  if (idx === -1) return {restored: null, remaining: history};
  return {
    restored: history[idx],
    remaining: history.slice(idx + 1),
  };
}
