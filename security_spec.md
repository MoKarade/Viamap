# Viamap Firestore Security Specification

## Data Invariants
1. Every `/users/{userId}` document contains private PII (`email`) and is readable/writable strictly by `request.auth.uid == userId` with `email_verified == true`.
2. Every `/trips/{tripId}` document is owned by `ownerId == request.auth.uid`. `ownerId` and `createdAt` are immutable after creation.
3. Once a trip reaches terminal status `'completed'`, status cannot be mutated further by standard updates.
4. Every subcollection document (`waypoints`, `notes`, `tracks`, `expenses`) under `/trips/{tripId}` enforces the Master Gate: parent `/trips/{tripId}` must exist and its `ownerId` must equal `request.auth.uid`, and `incoming().tripId == tripId` and `incoming().ownerId == request.auth.uid`.
5. Every document ID on single-doc operations matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), every string has explicit `.size()` bounds, arrays (`tags <= 10`, `sampledPoints <= 250`) are size-bounded and element-checked, and `createdAt`/`updatedAt` strictly equal `request.time`.

## The Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: Reading `/trips/trip1` without `request.auth`.
2. **Unverified email write**: Creating a trip with `email_verified: false`.
3. **PII blanket read**: Reading `/users/otherUser` as authenticated user `userA`.
4. **Identity spoofing on create**: Creating `/trips/trip1` with `ownerId: "victimUid"`.
5. **Shadow field injection**: Creating `/trips/trip1` with extra field `isAdmin: true`.
6. **ID poisoning**: Creating `/trips/invalid$id!with/junk` or 200-char ID.
7. **Timestamp forgery**: Creating `/trips/trip1` with client-supplied `createdAt` != `request.time`.
8. **Immutable field mutation**: Updating `/trips/trip1` changing `ownerId` or `createdAt`.
9. **Terminal state mutation**: Updating `/trips/trip1` when existing `status == "completed"`.
10. **Orphaned subcollection write**: Creating `/trips/nonexistent/notes/n1`.
11. **Cross-tenant subcollection write**: Creating `/trips/otherUserTrip/waypoints/w1`.
12. **Array / string resource exhaustion**: Creating a note with 25 tags or `content` > 25,000 chars, or non-string tag at index 0.
