import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from '../game/blocks';
import {
  FIRESTORE_SAFE_BATCH_LIMIT,
  POSE_HEARTBEAT_INTERVAL_SEC,
  chunkForWriteBatch,
  coalesceBlockDelta,
  isMissingIndexError,
  shouldSyncPoseCheckpoint,
  type PendingBlockDelta,
  type PoseCheckpoint,
} from './firestoreSyncHelpers';

test('coalesceBlockDelta deduplicates rapid edits to the same voxel and rejects out-of-range coordinates', () => {
  const pending = new Map<string, PendingBlockDelta>();

  assert.equal(coalesceBlockDelta(pending, 'overworld', 10, 0, 5, BlockId.Stone), null);
  assert.equal(coalesceBlockDelta(pending, 'overworld', 10, 64, 5, BlockId.Stone), null);
  assert.equal(pending.size, 0);

  coalesceBlockDelta(pending, 'overworld', 4.9, 25.2, -3.7, BlockId.Dirt);
  coalesceBlockDelta(pending, 'overworld', 4.1, 25.8, -3.1, BlockId.Stone);
  coalesceBlockDelta(pending, 'nether', 4, 25, -3, BlockId.Netherrack);

  assert.equal(pending.size, 2);
  assert.equal(pending.get('overworld_4_25_-3')?.blockId, BlockId.Stone);
  assert.equal(pending.get('nether_4_25_-3')?.blockId, BlockId.Netherrack);
});

test('chunkForWriteBatch splits large batch edits safely under Firestore 500-op WriteBatch limit', () => {
  assert.deepEqual(chunkForWriteBatch([]), []);

  const items = Array.from({ length: 1000 }, (_, i) => i);
  const chunks = chunkForWriteBatch(items);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, FIRESTORE_SAFE_BATCH_LIMIT);
  assert.equal(chunks[1].length, FIRESTORE_SAFE_BATCH_LIMIT);
  assert.equal(chunks[2].length, 100);
  assert.ok(chunks.every((c) => c.length <= 500));
});

test('shouldSyncPoseCheckpoint skips no-op jitter and syncs on meaningful movement, state changes, or heartbeat', () => {
  const base: PoseCheckpoint = {
    dimension: 'overworld',
    x: 10,
    y: 26,
    z: -4,
    yaw: 0.5,
    pitch: 0.1,
    heldItem: 1,
    swinging: false,
    gliding: false,
    sneaking: false,
  };

  assert.equal(shouldSyncPoseCheckpoint(null, base, 0), true);
  // Tiny sub-deadzone jitter after 2 seconds -> skip write
  assert.equal(shouldSyncPoseCheckpoint(base, { ...base, x: 10.05, yaw: 0.52 }, 2.0), false);
  // Meaningful movement -> sync
  assert.equal(shouldSyncPoseCheckpoint(base, { ...base, x: 10.4 }, 2.0), true);
  // Dimension or stance change -> sync
  assert.equal(shouldSyncPoseCheckpoint(base, { ...base, sneaking: true }, 1.5), true);
  assert.equal(shouldSyncPoseCheckpoint(base, { ...base, dimension: 'nether' }, 1.5), true);
  // Heartbeat elapsed while idle -> sync
  assert.equal(shouldSyncPoseCheckpoint(base, base, POSE_HEARTBEAT_INTERVAL_SEC), true);
});

test('isMissingIndexError identifies failed-precondition index errors without masking permission-denied', () => {
  assert.equal(
    isMissingIndexError({ code: 'failed-precondition', message: 'The query requires an index.' }),
    true,
  );
  assert.equal(
    isMissingIndexError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    false,
  );
});
