# ChatBuddy Security Specification

## 1. Data Invariants
- Every document in `/users/{userId}` belongs strictly to the authenticated user whose `request.auth.uid == userId`.
- Writes to `/users/{userId}` require `request.auth.token.email_verified == true`.
- `uid`, `email`, and `createdAt` are immutable after document creation.
- `freeTrialsUsed` is bounded between `0` and `5`.
- `totalMessages` is a non-negative integer and can only increase monotonically on update.
- `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
- No user may list `/users` or read another user's document (PII isolation).
- Document IDs must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.

## 2. Dirty Dozen Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/userA`.
2. Unauthenticated write to `/users/userA`.
3. Cross-user read: `userB` reads `/users/userA`.
4. Collection list scrape: `userA` runs `list` on `/users`.
5. Identity spoofing on create: `userA` creates `/users/userA` with `uid: "userB"`.
6. Unverified email write: `userA` with `email_verified: false` creates `/users/userA`.
7. Shadow field injection on create: `userA` adds `isAdmin: true`.
8. Oversized string poisoning: `displayName` length > 100 or `email` length > 254.
9. Invalid ID poisoning: document ID containing spaces or > 128 chars.
10. Timestamp spoofing: client sends arbitrary `createdAt` or `updatedAt` != `request.time`.
11. Immutable field tampering on update: `userA` changes `email` or `createdAt`.
12. Usage counter rollback: `userA` updates `totalMessages` to a smaller number than existing, or sets `freeTrialsUsed` to `999`.

## 3. Red Team Audit Summary
- Global default-deny rule placed first inside `match /databases/{database}/documents`.
- Standalone `isValidUserProfile(data)` helper enforced on both `create` and `update`.
- `affectedKeys().hasOnly(['displayName', 'totalMessages', 'updatedAt'])` and `affectedKeys().hasOnly(['totalMessages', 'updatedAt'])` enforce action-based partial updates.
- Zero blanket `isSignedIn()` reads; `allow list: if false` prevents any scraping.
- `allow delete: if false` prevents accidental or malicious deletion of usage history.
