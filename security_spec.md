# Security Specification — Saylo

## 1. Data Invariants
- Every `DiaryEntry` under `/users/{userId}/diaryEntries/{entryDate}` belongs strictly to the verified authenticated user (`request.auth.uid == userId`, `email_verified == true`, `ownerId == request.auth.uid`).
- Every `DiaryEntry` document ID and `date` field must match `YYYY-MM-DD` (`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`).
- `ownerId`, `date`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time` on creation/update.
- Every `DoubtEntry` under `/users/{userId}/doubts/{doubtId}` belongs strictly to the verified authenticated user and is immutable after creation (`allow update: if false`).
- All strings and arrays have strict upper size bounds (`<= 4000` chars, `highlights <= 15`, `examples <= 6`), and shadow/ghost fields are blocked via `hasOnly`.

## 2. Adversarial Payloads Blocked
1. Unauthenticated read/write on `/users/u1/diaryEntries/2026-12-16` -> `PERMISSION_DENIED`.
2. Unverified email (`email_verified: false`) writing a diary entry -> `PERMISSION_DENIED`.
3. Cross-user access (`uid: u2` reading/writing `/users/u1/diaryEntries/2026-12-16`) -> `PERMISSION_DENIED`.
4. Identity spoofing (`ownerId: "u2"` inside `/users/u1/diaryEntries/2026-12-16`) -> `PERMISSION_DENIED`.
5. Ghost field injection (`isAdmin: true` or `extra: 1`) -> `PERMISSION_DENIED` (`hasOnly` check).
6. Date mismatch (`entryDate = "2026-12-16"` with `data.date = "2026-12-17"`) -> `PERMISSION_DENIED`.
7. Invalid date ID (`entryDate = "today"`) -> `PERMISSION_DENIED`.
8. Invalid CEFR level (`level = "D1"`) -> `PERMISSION_DENIED`.
9. Oversized payload (`originalText.size() > 4000` or `highlights.size() > 15`) -> `PERMISSION_DENIED`.
10. Client-forged timestamps (`createdAt != request.time`) -> `PERMISSION_DENIED`.
11. Mutating `createdAt` or `date` during update -> `PERMISSION_DENIED`.
12. Updating an immutable `DoubtEntry` -> `PERMISSION_DENIED`.
