import test from 'node:test';
import assert from 'node:assert/strict';
import { hasDangerousObjectKeys, sanitizeExternalUrl, stripControlChars } from '../utils/safeUrl.ts';
import { createRateLimiter, isAllowedRequestOrigin } from './security.ts';
import { MultiplayerRoomState } from '../game/multiplayerProtocol.ts';
import { parseSaveWorldBody, parseWaypointBody } from '../services/cloudSavesValidation.ts';
import { validateWorldSnapshot } from '../services/googleDrive.ts';

test('sanitizeExternalUrl blocks dangerous schemes, credentials, and untrusted hosts', () => {
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('JAVASCRIPT:void(0)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeExternalUrl('https://user:pass@maps.google.com/'), null);
  assert.equal(sanitizeExternalUrl('https://maps.google.com/\r\nX-Injected: 1'), null);
  assert.equal(sanitizeExternalUrl('https://evil-google.com/phish', ['google.com']), null);

  assert.equal(
    sanitizeExternalUrl('https://classroom.google.com/c/abc123', ['google.com']),
    'https://classroom.google.com/c/abc123',
  );
  assert.equal(
    sanitizeExternalUrl('https://maps.google.com/?cid=42', ['google.com', 'goo.gl']),
    'https://maps.google.com/?cid=42',
  );
});

test('hasDangerousObjectKeys detects prototype pollution and excessive nesting', () => {
  const clean = JSON.parse('{"seed":"ALPHA","player":{"x":1,"y":20,"z":3},"edits":[[1,2,3,4]]}');
  assert.equal(hasDangerousObjectKeys(clean), false);

  const pollutedProto = JSON.parse('{"seed":"ALPHA","__proto__":{"isAdmin":true}}');
  assert.equal(hasDangerousObjectKeys(pollutedProto), true);

  const pollutedNested = JSON.parse('{"player":{"constructor":{"prototype":{"x":1}}}}');
  assert.equal(hasDangerousObjectKeys(pollutedNested), true);
});

test('stripControlChars removes ASCII control codes while preserving Cyrillic text', () => {
  assert.equal(stripControlChars('Привет\u0000\u0007Мир\u001F!'), 'ПриветМир!');
});

test('createRateLimiter enforces per-key request limits, resets after window, and bounds tracked keys', () => {
  const limiter = createRateLimiter({ windowMs: 10_000, maxRequests: 2, keyPrefix: 'test', maxTrackedKeys: 100 });
  const t0 = 1_000_000;

  assert.equal(limiter.check('10.0.0.1', t0).allowed, true);
  assert.equal(limiter.check('10.0.0.1', t0 + 100).allowed, true);
  const blocked = limiter.check('10.0.0.1', t0 + 200);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  // Separate client is unaffected
  assert.equal(limiter.check('10.0.0.2', t0 + 200).allowed, true);

  // Window expiry allows traffic again
  assert.equal(limiter.check('10.0.0.1', t0 + 10_001).allowed, true);
});

test('isAllowedRequestOrigin blocks cross-origin requests and permits same-host or configured APP_URL', () => {
  assert.equal(
    isAllowedRequestOrigin(
      { headers: { host: 'game.example.com', origin: 'https://game.example.com' } },
      'https://game.example.com',
    ),
    true,
  );
  assert.equal(
    isAllowedRequestOrigin(
      { headers: { host: 'game.example.com', origin: 'https://attacker.evil' } },
      'https://game.example.com',
    ),
    false,
  );
  assert.equal(
    isAllowedRequestOrigin(
      { headers: { host: 'game.example.com', 'sec-fetch-site': 'cross-site' } },
      'https://game.example.com',
    ),
    false,
  );
  assert.equal(
    isAllowedRequestOrigin(
      { headers: { host: 'internal.proxy:3000', origin: 'https://app.public.example' } },
      'https://app.public.example',
    ),
    true,
  );
});

test('MultiplayerRoomState enforces room/player caps and rejects malformed coordinates, dimensions, and blockIds', () => {
  const state = new MultiplayerRoomState({ maxRooms: 2, maxPlayersPerRoom: 2 });
  state.joinPlayer('ROOM1', 'p1', 'Стив\u0000');
  const joined2 = state.joinPlayer('ROOM1', 'p2', 'Алекс');
  assert.equal(joined2.room.players.size, 2);
  assert.equal(state.canJoinRoom('ROOM1', 'p3'), false);
  assert.throws(() => state.joinPlayer('ROOM1', 'p3', 'Третий'), /capacity/);

  // Second room works, third active room is rejected
  state.joinPlayer('ROOM2', 'p4', 'Игрок4');
  assert.equal(state.canJoinRoom('ROOM3', 'p5'), false);
  assert.throws(() => state.joinPlayer('ROOM3', 'p5', 'Игрок5'), /capacity/);

  // Block delta bounds & dimension checks
  assert.equal(
    state.applyBlockDelta('ROOM1', 'p1', 'invalid_dim' as never, 1, 10, 1, 1),
    null,
  );
  assert.equal(state.applyBlockDelta('ROOM1', 'p1', 'overworld', 999_999, 10, 1, 1), null);
  assert.equal(state.applyBlockDelta('ROOM1', 'p1', 'overworld', 1, 10, 1, 999 as never), null);
  assert.equal(state.applyBlockDelta('ROOM1', 'p1', 'overworld', Number.NaN, 10, 1, 1), null);
  assert.ok(state.applyBlockDelta('ROOM1', 'p1', 'overworld', 5, 10, -4, 3));

  // Pose clamping
  const pose = state.updatePlayerPose('ROOM1', 'p1', {
    dimension: 'overworld',
    x: 999_999,
    y: 9999,
    z: -999_999,
    yaw: Number.POSITIVE_INFINITY,
    pitch: 99,
    heldItem: 999 as never,
    swinging: false,
    gliding: false,
    sneaking: false,
  });
  assert.ok(pose);
  assert.equal(pose.x, 100_000);
  assert.equal(pose.y, 512);
  assert.equal(pose.z, -100_000);
  assert.equal(pose.pitch, 4);
  assert.equal(pose.heldItem, null);
});

test('cloudSavesValidation and validateWorldSnapshot reject prototype pollution and malformed snapshots', () => {
  const pollutedBody = {
    name: 'Test\u0007World',
    seed: 'SEED-1',
    snapshotJson: '{"seed":"SEED-1","__proto__":{"polluted":true},"player":{"x":0,"y":20,"z":0}}',
  };
  assert.equal(parseSaveWorldBody(pollutedBody), null);

  const cleanBody = parseSaveWorldBody({
    name: 'Мой\u0000 Мир',
    seed: 'SEED-1',
    snapshotJson: '{"seed":"SEED-1","player":{"x":0,"y":20,"z":0}}',
  });
  assert.ok(cleanBody);
  assert.equal(cleanBody.name, 'Мой Мир');

  const cleanWp = parseWaypointBody({
    seed: 'SEED-1\u0007',
    name: 'База\u001B',
    dimension: 'overworld',
    x: 12,
    y: 30,
    z: -8,
    color: '#22c55e',
  });
  assert.ok(cleanWp);
  assert.equal(cleanWp.seed, 'SEED-1');
  assert.equal(cleanWp.name, 'База');

  assert.throws(() => validateWorldSnapshot(JSON.parse('{"seed":"S","__proto__":{"x":1},"player":{"x":0,"y":20,"z":0}}')));
  assert.throws(() => validateWorldSnapshot({ seed: 'S', player: { x: Number.NaN, y: 20, z: 0 } }));
  assert.throws(() => validateWorldSnapshot({ seed: 'S', player: { x: 999_999, y: 20, z: 0 } }));
  assert.ok(validateWorldSnapshot({ seed: 'S', player: { x: 10, y: 25, z: -4 }, edits: [] }));
});
