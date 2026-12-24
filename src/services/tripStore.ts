import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {db, handleFirestoreError, OperationType} from './firebase';
import type {
  Expense,
  RecordedTrack,
  Trip,
  TripNote,
  TripStatus,
  Waypoint,
} from '../types/travel';
import {downsamplePoints} from '../utils/geo';

function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export async function upsertUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}) {
  const path = `users/${user.uid}`;
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        displayName: (user.displayName || 'Voyageur').slice(0, 120),
        email: (user.email || 'user@example.com').slice(0, 200),
        ...(user.photoURL ? {photoURL: user.photoURL.slice(0, 500)} : {}),
        preferredUnit: 'metric',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {merge: false},
    );
  } catch (err) {
    // If profile already exists, perform minimal compliant update
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: (user.displayName || 'Voyageur').slice(0, 120),
        ...(user.photoURL ? {photoURL: user.photoURL.slice(0, 500)} : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (updateErr) {
      handleFirestoreError(updateErr ?? err, OperationType.WRITE, path);
    }
  }
}

export function subscribeUserTrips(
  uid: string,
  onData: (trips: Trip[]) => void,
): () => void {
  const path = 'trips';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: Trip[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Trip, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeTripSubcollection<T extends {id: string}>(
  uid: string,
  tripId: string,
  subcollection: 'waypoints' | 'notes' | 'tracks' | 'expenses',
  onData: (items: T[]) => void,
): () => void {
  const path = `trips/${tripId}/${subcollection}`;
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<T, 'id'>),
      })) as T[];
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function createTripInFirestore(
  uid: string,
  input: {
    title: string;
    destination: string;
    startDate: string;
    endDate: string;
    budgetCurrency: string;
    budgetTarget: number;
    summary?: string;
    status?: TripStatus;
  },
): Promise<string> {
  const tripId = makeSafeId('trip');
  const path = `trips/${tripId}`;
  try {
    await setDoc(doc(db, 'trips', tripId), {
      ownerId: uid,
      title: input.title.trim().slice(0, 120) || 'Mon voyage',
      destination: input.destination.trim().slice(0, 160) || 'Destination',
      startDate: input.startDate.slice(0, 32),
      endDate: input.endDate.slice(0, 32),
      status: (input.status ?? 'planned') as TripStatus,
      budgetCurrency: (input.budgetCurrency || 'CAD').slice(0, 8),
      budgetTarget: Math.max(0, Math.min(10000000, Number(input.budgetTarget) || 0)),
      ...(input.summary?.trim() ? {summary: input.summary.trim().slice(0, 1000)} : {}),
      offlineCached: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return tripId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTripOfflineFlag(tripId: string, offlineCached: boolean): Promise<void> {
  const path = `trips/${tripId}`;
  try {
    await updateDoc(doc(db, 'trips', tripId), {
      offlineCached,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateTripStatus(tripId: string, status: TripStatus): Promise<void> {
  const path = `trips/${tripId}`;
  try {
    await updateDoc(doc(db, 'trips', tripId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateTripDetailsInFirestore(
  tripId: string,
  updates: {
    title?: string;
    destination?: string;
    startDate?: string;
    endDate?: string;
    budgetTarget?: number;
    budgetCurrency?: string;
  },
): Promise<void> {
  const path = `trips/${tripId}`;
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof updates.title === 'string' && updates.title.trim()) {
    payload.title = updates.title.trim().slice(0, 120);
  }
  if (typeof updates.destination === 'string' && updates.destination.trim()) {
    payload.destination = updates.destination.trim().slice(0, 160);
  }
  if (typeof updates.startDate === 'string' && updates.startDate.trim()) {
    payload.startDate = updates.startDate.trim().slice(0, 32);
  }
  if (typeof updates.endDate === 'string' && updates.endDate.trim()) {
    payload.endDate = updates.endDate.trim().slice(0, 32);
  }
  if (typeof updates.budgetTarget === 'number' && Number.isFinite(updates.budgetTarget)) {
    payload.budgetTarget = Math.max(0, Math.min(10000000, updates.budgetTarget));
  }
  if (typeof updates.budgetCurrency === 'string' && updates.budgetCurrency.trim()) {
    payload.budgetCurrency = updates.budgetCurrency.trim().slice(0, 8);
  }
  try {
    await updateDoc(doc(db, 'trips', tripId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTripInFirestore(tripId: string): Promise<void> {
  const path = `trips/${tripId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createWaypointInFirestore(
  uid: string,
  tripId: string,
  input: Omit<Waypoint, 'id' | 'ownerId' | 'tripId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const wpId = makeSafeId('wp');
  const path = `trips/${tripId}/waypoints/${wpId}`;
  try {
    await setDoc(doc(db, 'trips', tripId, 'waypoints', wpId), {
      ownerId: uid,
      tripId,
      name: input.name.trim().slice(0, 160) || 'Étape',
      ...(input.address?.trim() ? {address: input.address.trim().slice(0, 300)} : {}),
      category: input.category,
      lat: Number(input.lat),
      lng: Number(input.lng),
      dayNumber: Math.max(1, Math.min(365, Math.round(input.dayNumber || 1))),
      travelMode: input.travelMode,
      ...(input.notes?.trim() ? {notes: input.notes.trim().slice(0, 1500)} : {}),
      ...(input.placeId?.trim() ? {placeId: input.placeId.trim().slice(0, 200)} : {}),
      ...(typeof input.estimatedCost === 'number' && input.estimatedCost >= 0
        ? {estimatedCost: Math.min(1000000, input.estimatedCost)}
        : {}),
      ...(input.startTime?.trim() ? {startTime: input.startTime.trim().slice(0, 8)} : {}),
      ...(typeof input.durationMin === 'number' && input.durationMin >= 15
        ? {durationMin: Math.min(720, Math.round(input.durationMin))}
        : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return wpId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateWaypointDayInFirestore(
  tripId: string,
  waypointId: string,
  dayNumber: number,
): Promise<void> {
  const path = `trips/${tripId}/waypoints/${waypointId}`;
  const clampedDay = Math.max(1, Math.min(365, Math.round(dayNumber || 1)));
  try {
    await updateDoc(doc(db, 'trips', tripId, 'waypoints', waypointId), {
      dayNumber: clampedDay,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateWaypointModeInFirestore(
  tripId: string,
  waypointId: string,
  travelMode: Waypoint['travelMode'],
): Promise<void> {
  const path = `trips/${tripId}/waypoints/${waypointId}`;
  try {
    await updateDoc(doc(db, 'trips', tripId, 'waypoints', waypointId), {
      travelMode,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateWaypointNotesInFirestore(
  tripId: string,
  waypointId: string,
  notes: string,
): Promise<void> {
  const path = `trips/${tripId}/waypoints/${waypointId}`;
  try {
    await updateDoc(doc(db, 'trips', tripId, 'waypoints', waypointId), {
      notes: notes.trim().slice(0, 1500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateWaypointScheduleInFirestore(
  tripId: string,
  waypointId: string,
  schedule: {startTime?: string; durationMin?: number},
): Promise<void> {
  const path = `trips/${tripId}/waypoints/${waypointId}`;
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof schedule.startTime === 'string') {
    payload.startTime = schedule.startTime.trim().slice(0, 8);
  }
  if (typeof schedule.durationMin === 'number' && Number.isFinite(schedule.durationMin)) {
    payload.durationMin = Math.max(15, Math.min(720, Math.round(schedule.durationMin)));
  }
  try {
    await updateDoc(doc(db, 'trips', tripId, 'waypoints', waypointId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteWaypointInFirestore(tripId: string, waypointId: string): Promise<void> {
  const path = `trips/${tripId}/waypoints/${waypointId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'waypoints', waypointId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createNoteInFirestore(
  uid: string,
  tripId: string,
  input: Omit<TripNote, 'id' | 'ownerId' | 'tripId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const noteId = makeSafeId('note');
  const path = `trips/${tripId}/notes/${noteId}`;
  const cleanTags = (input.tags ?? [])
    .map((t) => String(t).trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 10);
  try {
    await setDoc(doc(db, 'trips', tripId, 'notes', noteId), {
      ownerId: uid,
      tripId,
      title: input.title.trim().slice(0, 160) || 'Note de voyage',
      content: input.content.slice(0, 25000),
      category: input.category,
      tags: cleanTags,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return noteId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateNoteInFirestore(
  tripId: string,
  noteId: string,
  input: Pick<TripNote, 'title' | 'content' | 'category' | 'tags'>,
): Promise<void> {
  const path = `trips/${tripId}/notes/${noteId}`;
  const cleanTags = (input.tags ?? [])
    .map((t) => String(t).trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 10);
  try {
    await updateDoc(doc(db, 'trips', tripId, 'notes', noteId), {
      title: input.title.trim().slice(0, 160),
      content: input.content.slice(0, 25000),
      category: input.category,
      tags: cleanTags,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteNoteInFirestore(tripId: string, noteId: string): Promise<void> {
  const path = `trips/${tripId}/notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'notes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createTrackInFirestore(
  uid: string,
  tripId: string,
  input: Omit<RecordedTrack, 'id' | 'ownerId' | 'tripId' | 'createdAt' | 'fullPoints'>,
): Promise<string> {
  const trackId = makeSafeId('trk');
  const path = `trips/${tripId}/tracks/${trackId}`;
  const sampled = downsamplePoints(input.sampledPoints, 220).map((p) => ({
    lat: Number(p.lat),
    lng: Number(p.lng),
    ...(typeof p.ele === 'number' && Number.isFinite(p.ele) ? {ele: Math.round(p.ele * 10) / 10} : {}),
    ...(p.ts ? {ts: p.ts.slice(0, 40)} : {}),
  }));
  try {
    await setDoc(doc(db, 'trips', tripId, 'tracks', trackId), {
      ownerId: uid,
      tripId,
      name: input.name.trim().slice(0, 160) || 'Trace GPS',
      sourceFormat: input.sourceFormat,
      travelMode: input.travelMode,
      distanceKm: Math.max(0, Math.min(50000, Number(input.distanceKm) || 0)),
      elevationGainM: Math.max(0, Math.min(100000, Number(input.elevationGainM) || 0)),
      durationMinutes: Math.max(0, Math.min(525600, Number(input.durationMinutes) || 0)),
      pointCount: Math.max(0, Math.min(500000, Number(input.pointCount) || 0)),
      ...(input.startedAt ? {startedAt: input.startedAt.slice(0, 64)} : {}),
      ...(input.endedAt ? {endedAt: input.endedAt.slice(0, 64)} : {}),
      sampledPoints: sampled,
      createdAt: serverTimestamp(),
    });
    return trackId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteTrackInFirestore(tripId: string, trackId: string): Promise<void> {
  const path = `trips/${tripId}/tracks/${trackId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'tracks', trackId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createExpenseInFirestore(
  uid: string,
  tripId: string,
  input: Omit<Expense, 'id' | 'ownerId' | 'tripId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const expId = makeSafeId('exp');
  const path = `trips/${tripId}/expenses/${expId}`;
  try {
    await setDoc(doc(db, 'trips', tripId, 'expenses', expId), {
      ownerId: uid,
      tripId,
      title: input.title.trim().slice(0, 160) || 'Dépense',
      category: input.category,
      amount: Math.max(0, Math.min(1000000, Number(input.amount) || 0)),
      currency: (input.currency || 'CAD').slice(0, 8),
      date: (input.date || new Date().toISOString().slice(0, 10)).slice(0, 32),
      ...(input.sourceRef?.trim() ? {sourceRef: input.sourceRef.trim().slice(0, 300)} : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return expId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteExpenseInFirestore(tripId: string, expenseId: string): Promise<void> {
  const path = `trips/${tripId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'expenses', expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
