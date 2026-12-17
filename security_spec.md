# Firestore Security Specification (Phase 0 — Strict Owner-Only Isolation)

## 1. Data Invariants
1. **Global Default Deny**: Any path not explicitly matched under `/users/{userId}/rooms/{roomId}` and its three subcollections (`players`, `blocks`, `messages`) is unconditionally denied (including legacy top-level `/rooms/{roomId}`).
2. **Strict Per-User Read & Write Isolation**: Users can **only read (`get`/`list`) and write (`create`/`update`/`delete`) their own data**. Every rule enforces both path ownership (`request.auth != null && request.auth.uid == userId`) AND document ownership (`hostUid`, `uid`, `authorUid`, `senderUid == request.auth.uid`).
3. **Verified Identity & Zero PII**: All writes require `request.auth != null && request.auth.token.email_verified == true`. No email, phone, or private PII is stored in Firestore room documents.
4. **Zero Extra Rule Reads on Reads/Deletes**: Because rooms are scoped under `/users/{userId}/rooms/{roomId}`, ownership is proven directly from `{userId}` + document owner fields without `get()`/`exists()` cross-document authorization lookups on `get`, `list`, or `delete`.
5. **Immutable Fields & Strict Server Timestamps**: `roomId`, `hostUid`, `createdAt`, `seed`, `uid`, `authorUid`, `dimension`, `x`, `y`, `z`, `senderUid`, and chat messages cannot be forged or retroactively modified. All write timestamps must equal `request.time`.
6. **Secure List Queries (QAP-Aligned)**: Every `allow list` rule evaluates path ownership (`isOwner(userId)`) and `resource.data` owner field directly without `get()`/`exists()`, matching client `where(...)` filters.

## 2. Adversarial Payloads (Must All Be Denied)
1. **Unauthenticated Room Create**: `auth = null` attempting `create` on `/users/u1/rooms/SURVIVAL-1`.
2. **Unverified Email Write**: `auth = { uid: 'u1', token: { email_verified: false } }` attempting `create` on `/users/u1/rooms/SURVIVAL-1`.
3. **Cross-User Room Read / List**: `u2` attempting `get` or `list` on `/users/u1/rooms/SURVIVAL-1` (even if `isPublic: true`).
4. **Cross-User Room Write / Host Spoofing**: `u1` creating `/users/u2/rooms/ROOM-1` or setting `hostUid: 'victim_uid'`.
5. **Shadow Field Injection ("Ghost Field")**: `u1` creating `/users/u1/rooms/ROOM-1` with extra `{ isAdmin: true }` key.
6. **ID Poisoning**: Creating `/users/u1/rooms/invalid$id..with/spaces` or a 200-char ID.
7. **Immutable Seed or Host Hijack**: `u1` updating `/users/u1/rooms/ROOM-1` to mutate `seed`, `hostUid`, or `createdAt`.
8. **Cross-User Player Read or Hijack**: `u2` attempting `get`/`list`/`write`/`delete` on `/users/u1/rooms/ROOM-1/players/u1`.
9. **Cross-User Block Read, Overwrite, or Author Mutation**: `u2` reading or overwriting `/users/u1/rooms/ROOM-1/blocks/overworld_1_25_1`, or `u1` attempting to change `authorUid` on update.
10. **Value Poisoning on Block ID**: `u1` writing `{ blockId: 999999 }` or `{ blockId: "stone" }` to `/users/u1/rooms/ROOM-1/blocks/overworld_1_25_1`.
11. **Client-Forged Timestamp / Chat Tampering**: `u1` writing `{ createdAt: '2020-01-01T00:00:00Z' }` or attempting `update` on `/users/u1/rooms/ROOM-1/messages/msg1`.
12. **Oversized Denial-of-Wallet Payload**: `u1` sending a 5000-char chat `text` or 500-char `name`.
13. **Cross-User Message Read or Delete**: `u2` attempting `get`, `list`, or `delete` on `/users/u1/rooms/ROOM-1/messages/msg1`.
