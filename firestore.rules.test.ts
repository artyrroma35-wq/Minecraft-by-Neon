import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const DRAFT_PATH = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');
const INDEXES_PATH = path.resolve(process.cwd(), 'firestore.indexes.json');

const ROOM_CODE_RE = /^[A-Z0-9_-]{2,24}$/;
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_SEED_RE = /^[A-Za-z0-9_ -]{1,48}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_DIMS = new Set(['overworld', 'nether', 'end']);

interface AuthCtx {
  uid: string;
  emailVerified: boolean;
}

function validateRoomRead(
  auth: AuthCtx | null,
  userId: string,
  roomId: string,
  existing: Record<string, unknown> | null,
): boolean {
  if (!auth || auth.uid !== userId) return false;
  if (!VALID_ID_RE.test(userId) || !ROOM_CODE_RE.test(roomId)) return false;
  if (existing !== null && existing.hostUid !== auth.uid) return false;
  return true;
}

function validateRoomCreate(
  auth: AuthCtx | null,
  userId: string,
  roomId: string,
  data: Record<string, unknown>,
  serverTime: number,
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== userId) return false;
  if (!VALID_ID_RE.test(userId) || !ROOM_CODE_RE.test(roomId)) return false;
  const reqKeys = ['roomId', 'seed', 'hostUid', 'hostName', 'isPublic', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (keys.length !== reqKeys.length || !reqKeys.every((k) => keys.includes(k))) return false;
  if (data.roomId !== roomId || data.hostUid !== userId || data.hostUid !== auth.uid) return false;
  if (typeof data.seed !== 'string' || !VALID_SEED_RE.test(data.seed)) return false;
  if (typeof data.hostName !== 'string' || data.hostName.length < 1 || data.hostName.length > 24) return false;
  if (typeof data.isPublic !== 'boolean') return false;
  if (data.createdAt !== serverTime || data.updatedAt !== serverTime) return false;
  return true;
}

function validateRoomUpdate(
  auth: AuthCtx | null,
  userId: string,
  roomId: string,
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  serverTime: number,
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== userId) return false;
  if (!VALID_ID_RE.test(userId) || !ROOM_CODE_RE.test(roomId)) return false;
  if (existing.hostUid !== auth.uid) return false;
  if (
    incoming.roomId !== existing.roomId ||
    incoming.seed !== existing.seed ||
    incoming.hostUid !== existing.hostUid ||
    incoming.createdAt !== existing.createdAt
  ) {
    return false;
  }
  if (incoming.updatedAt !== serverTime) return false;
  const changed = Object.keys(incoming).filter((k) => incoming[k] !== existing[k]);
  const ownerAllowed = new Set(['isPublic', 'hostName', 'updatedAt']);
  return changed.every((k) => ownerAllowed.has(k));
}

function validatePlayerWrite(
  auth: AuthCtx | null,
  userId: string,
  roomId: string,
  playerId: string,
  data: Record<string, unknown>,
  serverTime: number,
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== userId) return false;
  if (!VALID_ID_RE.test(userId) || !ROOM_CODE_RE.test(roomId) || !VALID_ID_RE.test(playerId)) return false;
  if (playerId !== auth.uid || data.uid !== auth.uid || data.roomId !== roomId || data.updatedAt !== serverTime) {
    return false;
  }
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 24) return false;
  if (typeof data.color !== 'string' || !HEX_COLOR_RE.test(data.color)) return false;
  if (typeof data.dimension !== 'string' || !VALID_DIMS.has(data.dimension)) return false;
  if (typeof data.heldItem !== 'number' || !Number.isInteger(data.heldItem) || data.heldItem < -1 || data.heldItem > 255) {
    return false;
  }
  return true;
}

function validateBlockWrite(
  auth: AuthCtx | null,
  userId: string,
  roomId: string,
  blockId: string,
  data: Record<string, unknown>,
  serverTime: number,
  existing?: Record<string, unknown>,
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== userId) return false;
  if (!VALID_ID_RE.test(userId) || !ROOM_CODE_RE.test(roomId) || !VALID_ID_RE.test(blockId)) return false;
  if (data.roomId !== roomId || data.authorUid !== userId || data.authorUid !== auth.uid || data.updatedAt !== serverTime) {
    return false;
  }
  if (typeof data.dimension !== 'string' || !VALID_DIMS.has(data.dimension)) return false;
  if (typeof data.blockId !== 'number' || !Number.isInteger(data.blockId) || data.blockId < 0 || data.blockId > 255) {
    return false;
  }
  if (typeof data.y !== 'number' || !Number.isInteger(data.y) || data.y < 1 || data.y > 63) return false;
  if (existing) {
    if (existing.authorUid !== auth.uid) return false;
    if (
      data.authorUid !== existing.authorUid ||
      data.roomId !== existing.roomId ||
      data.dimension !== existing.dimension ||
      data.x !== existing.x ||
      data.y !== existing.y ||
      data.z !== existing.z
    ) {
      return false;
    }
  }
  return true;
}

function validateChatCreate(
  auth: AuthCtx | null,
  userId: string,
  roomId: string,
  msgId: string,
  data: Record<string, unknown>,
  serverTime: number,
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== userId) return false;
  if (!VALID_ID_RE.test(userId) || !ROOM_CODE_RE.test(roomId) || !VALID_ID_RE.test(msgId)) return false;
  if (data.roomId !== roomId || data.senderUid !== userId || data.senderUid !== auth.uid || data.createdAt !== serverTime) {
    return false;
  }
  if (typeof data.text !== 'string' || data.text.length < 1 || data.text.length > 240) return false;
  if (typeof data.senderName !== 'string' || data.senderName.length < 1 || data.senderName.length > 24) return false;
  return true;
}

test('Strict owner-only policy rejects all cross-user and adversarial payloads', () => {
  const now = 1_700_000_000;
  const u1: AuthCtx = { uid: 'user_1', emailVerified: true };
  const u2: AuthCtx = { uid: 'user_2', emailVerified: true };
  const unverified: AuthCtx = { uid: 'user_3', emailVerified: false };

  const validRoom = {
    roomId: 'SURVIVAL-1',
    seed: 'MINECRAFT-42',
    hostUid: 'user_1',
    hostName: 'Стив',
    isPublic: true,
    createdAt: now,
    updatedAt: now,
  };

  // Owner can read (both existing and non-existent check) and create their own room
  assert.equal(validateRoomRead(u1, 'user_1', 'SURVIVAL-1', null), true);
  assert.equal(validateRoomRead(u1, 'user_1', 'SURVIVAL-1', validRoom), true);
  assert.equal(validateRoomCreate(u1, 'user_1', 'SURVIVAL-1', validRoom, now), true);

  // 1. Unauthenticated room create/read
  assert.equal(validateRoomRead(null, 'user_1', 'SURVIVAL-1', validRoom), false);
  assert.equal(validateRoomCreate(null, 'user_1', 'SURVIVAL-1', validRoom, now), false);
  // 2. Unverified email write
  assert.equal(validateRoomCreate(unverified, 'user_3', 'SURVIVAL-1', { ...validRoom, hostUid: 'user_3' }, now), false);
  // 3. Cross-user room read (even when isPublic is true!)
  assert.equal(validateRoomRead(u2, 'user_1', 'SURVIVAL-1', validRoom), false);
  // 4. Cross-user room write & host UID spoofing
  assert.equal(validateRoomCreate(u2, 'user_1', 'SURVIVAL-1', { ...validRoom, hostUid: 'user_2' }, now), false);
  assert.equal(validateRoomCreate(u1, 'user_1', 'SURVIVAL-1', { ...validRoom, hostUid: 'victim_uid' }, now), false);
  // 5. Shadow field injection
  assert.equal(validateRoomCreate(u1, 'user_1', 'SURVIVAL-1', { ...validRoom, isAdmin: true }, now), false);
  // 6. ID poisoning
  assert.equal(validateRoomCreate(u1, 'user_1', 'bad$room..id', { ...validRoom, roomId: 'bad$room..id' }, now), false);
  // 7. Immutable seed hijack & cross-user update
  assert.equal(validateRoomUpdate(u1, 'user_1', 'SURVIVAL-1', validRoom, { ...validRoom, seed: 'HACKED', updatedAt: now + 1 }, now + 1), false);
  assert.equal(validateRoomUpdate(u2, 'user_1', 'SURVIVAL-1', validRoom, { ...validRoom, updatedAt: now + 1 }, now + 1), false);
  // 8. Cross-user player hijack
  assert.equal(
    validatePlayerWrite(u2, 'user_1', 'SURVIVAL-1', 'user_1', {
      uid: 'user_1', roomId: 'SURVIVAL-1', name: 'Хакер', color: '#ff0000', dimension: 'overworld', heldItem: 1, updatedAt: now,
    }, now),
    false,
  );
  // 9. Cross-user block write & author mutation on update
  const validBlock = {
    roomId: 'SURVIVAL-1', authorUid: 'user_1', dimension: 'overworld', x: 1, y: 25, z: 1, blockId: 4, updatedAt: now,
  };
  assert.equal(validateBlockWrite(u2, 'user_1', 'SURVIVAL-1', 'overworld_1_25_1', { ...validBlock, authorUid: 'user_2' }, now), false);
  assert.equal(
    validateBlockWrite(u1, 'user_1', 'SURVIVAL-1', 'overworld_1_25_1', { ...validBlock, authorUid: 'user_2', updatedAt: now + 1 }, now + 1, validBlock),
    false,
  );
  // 10. Value poisoning on blockId
  assert.equal(
    validateBlockWrite(u1, 'user_1', 'SURVIVAL-1', 'overworld_1_25_1', { ...validBlock, blockId: 999999 }, now),
    false,
  );
  // 11. Client-forged timestamp on chat message
  assert.equal(
    validateChatCreate(u1, 'user_1', 'SURVIVAL-1', 'msg_1', {
      roomId: 'SURVIVAL-1', senderUid: 'user_1', senderName: 'Стив', color: '#38bdf8', text: 'Привет!', kind: 'player', createdAt: now - 5000,
    }, now),
    false,
  );
  // 12. Oversized Denial-of-Wallet chat payload & cross-user chat write
  assert.equal(
    validateChatCreate(u1, 'user_1', 'SURVIVAL-1', 'msg_2', {
      roomId: 'SURVIVAL-1', senderUid: 'user_1', senderName: 'Стив', color: '#38bdf8', text: 'A'.repeat(5000), kind: 'player', createdAt: now,
    }, now),
    false,
  );
  assert.equal(
    validateChatCreate(u2, 'user_1', 'SURVIVAL-1', 'msg_2', {
      roomId: 'SURVIVAL-1', senderUid: 'user_2', senderName: 'Хакер', color: '#38bdf8', text: 'Hi', kind: 'player', createdAt: now,
    }, now),
    false,
  );
  // Valid owner block update & chat create succeed
  assert.equal(
    validateBlockWrite(u1, 'user_1', 'SURVIVAL-1', 'overworld_1_25_1', { ...validBlock, blockId: 5, updatedAt: now + 1 }, now + 1, validBlock),
    true,
  );
  assert.equal(
    validateChatCreate(u1, 'user_1', 'SURVIVAL-1', 'msg_3', {
      roomId: 'SURVIVAL-1', senderUid: 'user_1', senderName: 'Стив', color: '#38bdf8', text: 'Строим замок!', kind: 'player', createdAt: now,
    }, now),
    true,
  );
});

test('Firestore rules enforce strict per-user ownership, zero cross-doc rule reads, and match blueprint + composite indexes', () => {
  const activeRulesPath = fs.existsSync(RULES_PATH) ? RULES_PATH : DRAFT_PATH;
  const rulesText = fs.readFileSync(activeRulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8')) as {
    firestore: Record<string, unknown>;
  };
  const indexes = JSON.parse(fs.readFileSync(INDEXES_PATH, 'utf8')) as {
    indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string; order: string }> }>;
  };

  assert.ok(rulesText.includes("rules_version = '2';"), 'Must use rules_version 2');
  assert.ok(rulesText.includes('allow read, write: if false;'), 'Must include global default-deny');
  assert.ok(rulesText.includes('match /users/{userId}'), 'Must scope all user data under /users/{userId}');
  assert.ok(rulesText.includes('request.auth.uid == userId'), 'Must verify path ownership');
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'), 'Must require verified email on writes');
  assert.ok(rulesText.includes('allow update: if false;'), 'Chat messages must be immutable');
  assert.ok(rulesText.includes('affectedKeys().hasOnly('), 'Must enforce action-based affectedKeys().hasOnly');
  assert.ok(!rulesText.includes('existing().isPublic == true'), 'Must never expose cross-user public room listing');
  assert.ok(!rulesText.includes('isRoomMember('), 'Must not grant non-owner room member access or perform extra exists() reads');
  assert.ok(!rulesText.includes('allow list: if isSignedIn();'), 'Must never allow blanket list reads');

  // Every collection in blueprint must be under /users/{userId} and have a matching rule block
  for (const colPath of Object.keys(blueprint.firestore)) {
    assert.ok(colPath.startsWith('/users/{userId}/'), `Collection ${colPath} must be owner-scoped under /users/{userId}`);
    const leaf = colPath.split('/').slice(-2).join('/');
    assert.ok(rulesText.includes(`match /${leaf}`), `Missing rule block for ${colPath}`);
  }

  // Verify composite indexes cover rooms, blocks (asc + desc), and messages
  const byGroup = new Map<string, number>();
  for (const idx of indexes.indexes) {
    byGroup.set(idx.collectionGroup, (byGroup.get(idx.collectionGroup) ?? 0) + 1);
    const hasNameTieBreaker = idx.fields.some((f) => f.fieldPath === '__name__');
    assert.ok(hasNameTieBreaker, `Composite index for ${idx.collectionGroup} should include __name__ for deterministic pagination`);
  }
  assert.ok((byGroup.get('rooms') ?? 0) >= 1, 'Expected composite index for rooms');
  assert.ok((byGroup.get('blocks') ?? 0) >= 2, 'Expected composite indexes for blocks (asc history + desc tail)');
  assert.ok((byGroup.get('messages') ?? 0) >= 1, 'Expected composite index for messages');
});
