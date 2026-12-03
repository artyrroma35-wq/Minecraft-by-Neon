import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createVNeonServer, SERVER_VERSION } from './server';
import type { ServerPacket } from './src/core/protocol';

function waitForMessage(ws: WebSocket, predicate: (pkt: ServerPacket) => boolean): Promise<ServerPacket> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS packet timeout')), 4000);
    const handler = (raw: WebSocket.RawData) => {
      const pkt = JSON.parse(String(raw)) as ServerPacket;
      if (predicate(pkt)) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(pkt);
      }
    };
    ws.on('message', handler);
  });
}

test('vNeon 5.0 server serves /api/health, /api/rooms and syncs multiplayer WS rooms', async () => {
  const srv = await createVNeonServer({ withFrontend: false });
  await new Promise<void>((resolve) => srv.httpServer.listen(0, '127.0.0.1', resolve));
  const port = (srv.httpServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { status: string; version: string };
    assert.equal(health.status, 'ok');
    assert.equal(health.version, SERVER_VERSION);

    const c1 = new WebSocket(wsUrl);
    const c2 = new WebSocket(wsUrl);
    await Promise.all([
      new Promise<void>((r) => c1.once('open', r)),
      new Promise<void>((r) => c2.once('open', r)),
    ]);

    const w1 = waitForMessage(c1, (p) => p.type === 'welcome');
    c1.send(JSON.stringify({ type: 'join', roomId: 'ALPHA', name: 'HeroOne', heroClass: 'vanguard' }));
    const welcome1 = await w1;
    assert.equal(welcome1.type, 'welcome');

    const joinNotice = waitForMessage(c1, (p) => p.type === 'player_join');
    const w2 = waitForMessage(c2, (p) => p.type === 'welcome');
    c2.send(JSON.stringify({ type: 'join', roomId: 'ALPHA', name: 'HeroTwo', heroClass: 'striker' }));
    await Promise.all([joinNotice, w2]);

    // Verify block edit broadcast
    const blockSync = waitForMessage(c2, (p) => p.type === 'block_sync');
    c1.send(JSON.stringify({ type: 'block', x: 5, y: 20, z: -4, id: 29 }));
    const synced = await blockSync;
    assert.equal(synced.type, 'block_sync');
    if (synced.type === 'block_sync') {
      assert.equal(synced.x, 5);
      assert.equal(synced.id, 29);
    }

    // Verify rooms API sees 2 players
    const roomsRes = await fetch(`${baseUrl}/api/rooms`);
    const roomsJson = (await roomsRes.json()) as { totalPlayers: number };
    assert.equal(roomsJson.totalPlayers, 2);

    c1.close();
    c2.close();
  } finally {
    await srv.close();
  }
});
