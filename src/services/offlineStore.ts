import type {Expense, RecordedTrack, Trip, TripNote, Waypoint} from '../types/travel';

const DB_NAME = 'viamap_offline_db';
const DB_VERSION = 1;
const STORE_PACKS = 'trip_packs';
const STORE_LOCAL_STATE = 'local_workspace';

export interface OfflineTripPack {
  tripId: string;
  savedAt: string;
  trip: Trip;
  waypoints: Waypoint[];
  notes: TripNote[];
  tracks: RecordedTrack[];
  expenses: Expense[];
  sizeBytes: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB indisponible'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, {keyPath: 'tripId'});
        }
        if (!db.objectStoreNames.contains(STORE_LOCAL_STATE)) {
          db.createObjectStore(STORE_LOCAL_STATE, {keyPath: 'key'});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

export async function saveOfflineTripPack(
  pack: Omit<OfflineTripPack, 'savedAt' | 'sizeBytes'>,
): Promise<OfflineTripPack> {
  const serialized = JSON.stringify(pack);
  const fullPack: OfflineTripPack = {
    ...pack,
    savedAt: new Date().toISOString(),
    sizeBytes: new Blob([serialized]).size,
  };
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PACKS, 'readwrite');
    tx.objectStore(STORE_PACKS).put(fullPack);
    tx.oncomplete = () => resolve(fullPack);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllOfflinePacks(): Promise<OfflineTripPack[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const req = tx.objectStore(STORE_PACKS).getAll();
      req.onsuccess = () => resolve((req.result as OfflineTripPack[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteOfflineTripPack(tripId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PACKS, 'readwrite');
    tx.objectStore(STORE_PACKS).delete(tripId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveLocalStateSnapshot(key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_LOCAL_STATE, 'readwrite');
      tx.objectStore(STORE_LOCAL_STATE).put({key, value, updatedAt: new Date().toISOString()});
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Silent fallback when storage quota or private mode blocks IDB
  }
}

export async function loadLocalStateSnapshot<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LOCAL_STATE, 'readonly');
      const req = tx.objectStore(STORE_LOCAL_STATE).get(key);
      req.onsuccess = () => resolve((req.result?.value as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}
