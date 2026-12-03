import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createMinecraftServer } from './server';

interface JsonRecord {
  type?: string;
  [key: string]: unknown;
}

function waitForMessage(
  ws: WebSocket,
  predicate: (msg: JsonRecord) => boolean,
  timeoutMs = 3000,
): Promise<JsonRecord> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    const onMessage = (raw: Buffer | string) => {
      try {
        const parsed = JSON.parse(String(raw)) as JsonRecord;
        if (predicate(parsed)) {
          cleanup();
          resolve(parsed);
        }
      } catch {
        // Ignore malformed non-JSON test frames
      }
    };

    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };

    const cleanup = () => {
      clearTimeout(timer);
      ws.off('message', onMessage);
      ws.off('error', onError);
    };

    ws.on('message', onMessage);
    ws.on('error', onError);
  });
}

test('HTTP API exposes health, rooms, security headers, and coordinate validation cleanly', async () => {
  const { server, close } = await createMinecraftServer({ mountFrontend: false });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');
    assert.ok(healthRes.headers.get('x-ratelimit-limit'));

    const health = (await healthRes.json()) as {
      ok: boolean;
      rooms: number;
      activePlayers: number;
      uptimeSec: number;
    };
    assert.equal(health.ok, true);
    assert.equal(typeof health.rooms, 'number');
    assert.equal(typeof health.activePlayers, 'number');
    assert.ok(health.uptimeSec >= 0);

    const roomsRes = await fetch(`${baseUrl}/api/rooms`);
    assert.equal(roomsRes.status, 200);
    const rooms = (await roomsRes.json()) as { activeRooms: number; totalPlayers: number };
    assert.equal(typeof rooms.activeRooms, 'number');
    assert.equal(typeof rooms.totalPlayers, 'number');

    // Invalid coordinates must be rejected with 400
    const badEnv = await fetch(`${baseUrl}/api/maps/environment?lat=999&lng=10`);
    assert.equal(badEnv.status, 400);

    // Valid coordinates return structured solar or weather payload
    const goodEnv = await fetch(`${baseUrl}/api/maps/environment?lat=55.7558&lng=37.6173`);
    assert.equal(goodEnv.status, 200);
    const envBody = (await goodEnv.json()) as { localHour: number; localTimeLabel: string };
    assert.equal(typeof envBody.localHour, 'number');
    assert.match(envBody.localTimeLabel, /^\d{2}:\d{2}$/);
  } finally {
    await close();
  }
});

test('WebSocket multiplayer /ws supports room join, block sync, chat broadcast, origin enforcement, and disconnect cleanup', async () => {
  const { server, close } = await createMinecraftServer({ mountFrontend: false });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let ws1: WebSocket | null = null;
  let ws2: WebSocket | null = null;

  try {
    // 1. Cross-site Origin header must be rejected during upgrade (403)
    await assert.rejects(
      new Promise<void>((resolve, reject) => {
        const badWs = new WebSocket(wsUrl, {
          headers: { origin: 'https://evil-attacker.example' },
        });
        badWs.once('open', () => {
          badWs.close();
          resolve();
        });
        badWs.once('unexpected-response', (_req, res) => {
          assert.equal(res.statusCode, 403);
          reject(new Error('Rejected with 403'));
        });
        badWs.once('error', reject);
      }),
    );

    // 2. Two legitimate clients join room INT-TEST-1
    ws1 = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws1!.once('open', () => resolve());
      ws1!.once('error', reject);
    });

    const welcome1Promise = waitForMessage(ws1, (m) => m.type === 'welcome');
    ws1.send(JSON.stringify({ type: 'join', roomId: 'INT-TEST-1', name: 'Alex' }));
    const welcome1 = await welcome1Promise;
    assert.equal(welcome1.roomId, 'INT-TEST-1');

    ws2 = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws2!.once('open', () => resolve());
      ws2!.once('error', reject);
    });

    const joinNotifPromise = waitForMessage(ws1, (m) => m.type === 'player_join');
    const welcome2Promise = waitForMessage(ws2, (m) => m.type === 'welcome');
    ws2.send(JSON.stringify({ type: 'join', roomId: 'INT-TEST-1', name: 'Steve' }));
    const [joinNotif, welcome2] = await Promise.all([joinNotifPromise, welcome2Promise]);
    assert.equal(welcome2.roomId, 'INT-TEST-1');
    assert.equal((joinNotif.player as { name: string }).name, 'Steve');

    // 3. Block delta sent by ws1 is broadcast to ws2
    const blockUpdatePromise = waitForMessage(ws2, (m) => m.type === 'block_update');
    ws1.send(
      JSON.stringify({
        type: 'block',
        dimension: 'overworld',
        x: 12,
        y: 25,
        z: -4,
        id: 5,
      }),
    );
    const blockUpdate = await blockUpdatePromise;
    const delta = blockUpdate.delta as { x: number; y: number; z: number; id: number };
    assert.equal(delta.x, 12);
    assert.equal(delta.y, 25);
    assert.equal(delta.z, -4);
    assert.equal(delta.id, 5);

    // 4. Chat message broadcast reaches both players
    const chatPromise = waitForMessage(
      ws2,
      (m) => m.type === 'chat' && (m.message as { text?: string })?.text === 'Привет из теста!',
    );
    ws1.send(JSON.stringify({ type: 'chat', text: 'Привет из теста!' }));
    const chatEvt = await chatPromise;
    assert.equal((chatEvt.message as { sender: string }).sender, 'Alex');

    // 5. Disconnect notifies remaining player cleanly
    const leavePromise = waitForMessage(ws1, (m) => m.type === 'player_leave');
    ws2.close();
    ws2 = null;
    const leaveEvt = await leavePromise;
    assert.equal(leaveEvt.name, 'Steve');
  } finally {
    ws1?.close();
    ws2?.close();
    await close();
  }
});
