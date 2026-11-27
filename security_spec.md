# Firestore Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Global Default Deny**: Any path not explicitly matched under `/rooms/{roomId}` and its three subcollections (`players`, `blocks`, `messages`) is unconditionally denied.
2. **Verified Identity & Zero PII**: All writes require `request.auth != null && request.auth.token.email_verified == true`. No email, phone, or private PII is ever stored in multiplayer documents.
3. **Master Gate Membership**: Players can only read/write `/rooms/{roomId}/blocks/{blockId}` or `/rooms/{roomId}/messages/{messageId}` if `/rooms/{roomId}` exists AND `/rooms/{roomId}/players/$(request.auth.uid)` exists.
4. **Zero Identity Spoofing**:
   - Creating a room requires `incoming().hostUid == request.auth.uid` and `incoming().roomId == roomId`.
   - Writing a player presence doc requires `playerId == request.auth.uid && incoming().uid == request.auth.uid`.
   - Writing a block edit requires `incoming().authorUid == request.auth.uid`.
   - Writing a chat message requires `incoming().senderUid == request.auth.uid`.
5. **Immutable Fields & Strict Server Timestamps**: `roomId`, `hostUid`, `createdAt`, `seed`, `uid`, `dimension`, `x`, `y`, `z` (for block keys), and chat messages cannot be forged or retroactively modified. All timestamps must equal `request.time`.
6. **Secure List Queries**: Every `allow list` rule evaluates `resource.data` directly without `get()`/`exists()` calls (`resource.data.isPublic == true` for `/rooms`, `resource.data.roomId == roomId` for subcollections).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Unauthenticated Room Create**: `auth = null` attempting `create` on `/rooms/SURVIVAL-1`.
2. **Unverified Email Write**: `auth = { uid: 'u1', token: { email_verified: false } }` attempting `create` on `/rooms/SURVIVAL-1`.
3. **Room Host Spoofing**: `u1` creating `/rooms/ROOM-1` with `{ hostUid: 'victim_uid', ... }`.
4. **Shadow Field Injection ("Ghost Field")**: `u1` creating `/rooms/ROOM-1` with extra `{ isAdmin: true }` key.
5. **ID Poisoning**: Creating `/rooms/invalid$id..with/spaces` or a 200-char ID.
6. **Immutable Seed Hijack**: `u1` (host) updating `/rooms/ROOM-1` to mutate `seed` or `hostUid` or `createdAt`.
7. **Player Avatar Hijack**: `u2` attempting to update `/rooms/ROOM-1/players/u1` (another player's avatar).
8. **Orphaned Block Write (Non-Member)**: `u2` (not in `/rooms/ROOM-1/players/u2`) attempting to create `/rooms/ROOM-1/blocks/overworld_1_25_1`.
9. **Value Poisoning on Block ID**: Member `u1` writing `{ blockId: 999999 }` or `{ blockId: "stone" }` to `/rooms/ROOM-1/blocks/overworld_1_25_1`.
10. **Client-Forged Timestamp**: Member `u1` writing `{ createdAt: '2020-01-01T00:00:00Z' }` instead of `request.time` on chat message.
11. **Chat Message Tampering**: Member `u1` attempting `update` on `/rooms/ROOM-1/messages/msg1` (messages are immutable).
12. **Oversized Denial-of-Wallet Payload**: Member `u1` sending a 5000-char chat `text` or 500-char `name`.
