import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const DRAFT_PATH = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

const ROOM_CODE_RE = /^[A-Z0-9_-]{2,24}$/;
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_SEED_RE = /^[A-Za-z0-9_ -]{1,48}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_DIMS = new Set(['overworld', 'nether', 'end']);

interface AuthCtx {
  uid: string;
  emailVerified: boolean;
}

function validateRoomCreate(auth: AuthCtx | null, roomId: string, data: Record<string, unknown>, serverTime: number): boolean {
  if (!auth || !auth.emailVerified) return false;
  if (!ROOM_CODE_RE.test(roomId)) return false;
  const reqKeys = ['roomId', 'seed', 'hostUid', 'hostName', 'isPublic', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (keys.length !== reqKeys.length || !reqKeys.every((k) => keys.includes(k))) return false;
  if (data.roomId !== roomId || data.hostUid !== auth.uid) return false;
  if (typeof data.seed !== 'string' || !VALID_SEED_RE.test(data.seed)) return false;
  if (typeof data.hostName !== 'string' || data.hostName.length < 1 || data.hostName.length > 24) return false;
  if (typeof data.isPublic !== 'boolean') return false;
  if (data.createdAt !== serverTime || data.updatedAt !== serverTime) return false;
  return true;
}

function validateRoomUpdate(
  auth: AuthCtx | null,
  roomId: string,
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  serverTime: number,
  isMember: boolean,
): boolean {
  if (!auth || !auth.emailVerified || !ROOM_CODE_RE.test(roomId)) return false;
  if (incoming.roomId !== existing.roomId || incoming.seed !== existing.seed || incoming.hostUid !== existing.hostUid || incoming.createdAt !== existing.createdAt) {
    return false;
  }
  if (incoming.updatedAt !== serverTime) return false;
  const changed = Object.keys(incoming).filter((k) => incoming[k] !== existing[k]);
  const hostOnly = new Set(['isPublic', 'hostName', 'updatedAt']);
  if (existing.hostUid === auth.uid && changed.every((k) => hostOnly.has(k))) return true;
  if (isMember && changed.every((k) => k === 'updatedAt')) return true;
  return false;
}

function validatePlayerWrite(auth: AuthCtx | null, roomId: string, playerId: string, data: Record<string, unknown>, roomExists: boolean, serverTime: number): boolean {
  if (!auth || !auth.emailVerified || !roomExists) return false;
  if (!ROOM_CODE_RE.test(roomId) || !VALID_ID_RE.test(playerId) || playerId !== auth.uid) return false;
  if (data.uid !== auth.uid || data.roomId !== roomId || data.updatedAt !== serverTime) return false;
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 24) return false;
  if (typeof data.color !== 'string' || !HEX_COLOR_RE.test(data.color)) return false;
  if (typeof data.dimension !== 'string' || !VALID_DIMS.has(data.dimension)) return false;
  if (typeof data.heldItem !== 'number' || !Number.isInteger(data.heldItem) || data.heldItem < -1 || data.heldItem > 255) return false;
  return true;
}

function validateBlockWrite(auth: AuthCtx | null, roomId: string, blockId: string, data: Record<string, unknown>, roomExists: boolean, isMember: boolean, serverTime: number): boolean {
  if (!auth || !auth.emailVerified || !roomExists || !isMember) return false;
  if (!ROOM_CODE_RE.test(roomId) || !VALID_ID_RE.test(blockId)) return false;
  if (data.roomId !== roomId || data.authorUid !== auth.uid || data.updatedAt !== serverTime) return false;
  if (typeof data.dimension !== 'string' || !VALID_DIMS.has(data.dimension)) return false;
  if (typeof data.blockId !== 'number' || !Number.isInteger(data.blockId) || data.blockId < 0 || data.blockId > 255) return false;
  if (typeof data.y !== 'number' || !Number.isInteger(data.y) || data.y < 1 || data.y > 63) return false;
  return true;
}

function validateChatCreate(auth: AuthCtx | null, roomId: string, msgId: string, data: Record<string, unknown>, roomExists: boolean, isMember: boolean, serverTime: number): boolean {
  if (!auth || !auth.emailVerified || !roomExists || !isMember) return false;
  if (!ROOM_CODE_RE.test(roomId) || !VALID_ID_RE.test(msgId)) return false;
  if (data.roomId !== roomId || data.senderUid !== auth.uid || data.createdAt !== serverTime) return false;
  if (typeof data.text !== 'string' || data.text.length < 1 || data.text.length > 240) return false;
  if (typeof data.senderName !== 'string' || data.senderName.length < 1 || data.senderName.length > 24) return false;
  return true;
}

test('Dirty Dozen adversarial payloads are all rejected by rules policy', () => {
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

  assert.equal(validateRoomCreate(u1, 'SURVIVAL-1', validRoom, now), true);

  // 1. Unauthenticated room create
  assert.equal(validateRoomCreate(null, 'SURVIVAL-1', validRoom, now), false);
  // 2. Unverified email write
  assert.equal(validateRoomCreate(unverified, 'SURVIVAL-1', { ...validRoom, hostUid: 'user_3' }, now), false);
  // 3. Host UID spoofing
  assert.equal(validateRoomCreate(u1, 'SURVIVAL-1', { ...validRoom, hostUid: 'victim_uid' }, now), false);
  // 4. Shadow field injection
  assert.equal(validateRoomCreate(u1, 'SURVIVAL-1', { ...validRoom, isAdmin: true }, now), false);
  // 5. ID poisoning
  assert.equal(validateRoomCreate(u1, 'bad$room..id', { ...validRoom, roomId: 'bad$room..id' }, now), false);
  // 6. Immutable seed hijack on update
  assert.equal(validateRoomUpdate(u1, 'SURVIVAL-1', validRoom, { ...validRoom, seed: 'HACKED', updatedAt: now + 1 }, now + 1, true), false);
  // 7. Player avatar hijack by another user
  assert.equal(
    validatePlayerWrite(u2, 'SURVIVAL-1', 'user_1', {
      uid: 'user_1', roomId: 'SURVIVAL-1', name: 'Хакер', color: '#ff0000', dimension: 'overworld', heldItem: 1, updatedAt: now,
    }, true, now),
    false,
  );
  // 8. Orphaned block write by non-member
  assert.equal(
    validateBlockWrite(u2, 'SURVIVAL-1', 'overworld_1_25_1', {
      roomId: 'SURVIVAL-1', authorUid: 'user_2', dimension: 'overworld', x: 1, y: 25, z: 1, blockId: 4, updatedAt: now,
    }, true, false, now),
    false,
  );
  // 9. Value poisoning on blockId
  assert.equal(
    validateBlockWrite(u1, 'SURVIVAL-1', 'overworld_1_25_1', {
      roomId: 'SURVIVAL-1', authorUid: 'user_1', dimension: 'overworld', x: 1, y: 25, z: 1, blockId: 999999, updatedAt: now,
    }, true, true, now),
    false,
  );
  // 10. Client-forged timestamp on chat message
  assert.equal(
    validateChatCreate(u1, 'SURVIVAL-1', 'msg_1', {
      roomId: 'SURVIVAL-1', senderUid: 'user_1', senderName: 'Стив', color: '#38bdf8', text: 'Привет!', kind: 'player', createdAt: now - 5000,
    }, true, true, now),
    false,
  );
  // 11. Oversized Denial-of-Wallet chat payload
  assert.equal(
    validateChatCreate(u1, 'SURVIVAL-1', 'msg_2', {
      roomId: 'SURVIVAL-1', senderUid: 'user_1', senderName: 'Стив', color: '#38bdf8', text: 'A'.repeat(5000), kind: 'player', createdAt: now,
    }, true, true, now),
    false,
  );
  // 12. Valid member block & chat writes succeed
  assert.equal(
    validateBlockWrite(u1, 'SURVIVAL-1', 'overworld_1_25_1', {
      roomId: 'SURVIVAL-1', authorUid: 'user_1', dimension: 'overworld', x: 1, y: 25, z: 1, blockId: 4, updatedAt: now,
    }, true, true, now),
    true,
  );
  assert.equal(
    validateChatCreate(u1, 'SURVIVAL-1', 'msg_3', {
      roomId: 'SURVIVAL-1', senderUid: 'user_1', senderName: 'Стив', color: '#38bdf8', text: 'Строим замок!', kind: 'player', createdAt: now,
    }, true, true, now),
    true,
  );
});

test('Firestore rules file enforces Eight Pillars structural invariants and matches blueprint', () => {
  const activeRulesPath = fs.existsSync(RULES_PATH) ? RULES_PATH : DRAFT_PATH;
  const rulesText = fs.readFileSync(activeRulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8')) as {
    firestore: Record<string, unknown>;
  };

  assert.ok(rulesText.includes("rules_version = '2';"), 'Must use rules_version 2');
  assert.ok(rulesText.includes('allow read, write: if false;'), 'Must include global default-deny');
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'), 'Must require verified email on writes');
  assert.ok(rulesText.includes('allow update: if false;'), 'Chat messages must be immutable');
  assert.ok(rulesText.includes('affectedKeys().hasOnly('), 'Must enforce action-based affectedKeys().hasOnly');
  assert.ok(!rulesText.includes('allow list: if isSignedIn();'), 'Must never allow blanket list reads');

  // Every collection in blueprint must have a matching rule block
  for (const colPath of Object.keys(blueprint.firestore)) {
    const leaf = colPath.split('/').slice(-2).join('/');
    assert.ok(rulesText.includes(`match /${leaf}`), `Missing rule block for ${colPath}`);
  }
});
