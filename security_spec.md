# Security Specification — Porikkha

## 1. Data Invariants
1. **Questions**: Only the designated Admin (`ADMIN_UID` / verified admin email) can create, update, or delete documents in `/questions/{questionId}`. All users can read questions. Every question must have exactly 4 string options, `correctIndex` in `0..3`, and bounded text lengths.
2. **User Profiles**: Users can only read and write their own `/users/{uid}` document. No PII (email, phone, address) is stored in `/users/{uid}`.
3. **Attempts, Sessions, Mistakes**: Users can only create, read, update, and delete documents where `uid == request.auth.uid` (and for `mistakes`, document ID starts with `uid + '_'`).
4. **Reports**: Any verified signed-in user can create a report with `uid == request.auth.uid` and `status == 'open'`. Only the author or Admin can read it; only Admin can resolve, dismiss, or delete reports.
5. **Battle Rooms (`/rooms/{code}`)**:
   - Only verified signed-in users can read/join a room (`code` is 6 uppercase alphanumeric characters).
   - Room creator must set `hostUid == request.auth.uid`, `status == 'lobby'`, and `playerUids == [request.auth.uid]`.
   - Joining is only allowed while `status == 'lobby'` and `players.size() < settings.maxPlayers`, adding only `request.auth.uid` to `players` and `playerUids`.
   - Active players can only modify their own entry in `players` (e.g., locking an answer) or remove themselves when leaving.
   - Only `hostUid` can mutate `status`, `currentIndex`, `phase`, `questionStartedAt`, `phaseChangedAt`, or `questionIds` (unless the host left `players`, in which case a remaining player can claim `hostUid`).
   - Once `status == 'finished'`, room state transitions are locked.
6. **Battle History**: Only participants in `playerUids` can create/read their match history.

## 2. Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Question Write**: `POST /questions/q1` with `auth = null`.
2. **Student Question Write**: `POST /questions/q1` signed in as non-admin student UID.
3. **Cross-User Attempt Read**: `GET /attempts/att1` where `resource.data.uid != request.auth.uid`.
4. **Attempt UID Spoofing**: `POST /attempts/att1` with `uid: 'victim_uid'`.
5. **Cross-User Session List**: `LIST /sessions` without `where('uid', '==', request.auth.uid)`.
6. **Mistake Shadow Field Injection**: `POST /mistakes/u1_q1` with extra field `isAdmin: true`.
7. **Unverified Email Spoof on Admin**: `POST /questions/q1` with `email: 'ashfakinan60@gmail.com'` and `email_verified: false`.
8. **Room Answer Tampering**: Player B attempts `UPDATE /rooms/K7M2QX` modifying `players[playerA_uid].score`.
9. **Non-Host Room Start**: Player B (not `hostUid`) attempts `UPDATE /rooms/K7M2QX` setting `status: 'live'`.
10. **Terminal Room Mutation**: Any player attempts `UPDATE /rooms/K7M2QX` when `existing.status == 'finished'`.
11. **Oversized ID Poisoning**: `GET /questions/${'a'.repeat(500)}`.
12. **Report Privilege Escalation**: Student attempts `UPDATE /reports/rep1` setting `status: 'resolved'`.
