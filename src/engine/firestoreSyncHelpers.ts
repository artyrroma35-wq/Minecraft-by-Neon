import { BlockId } from '../game/blocks';
import { DimensionId } from '../game/world';
import { formatBlockDocId } from '../services/cloudSanitizers';

/**
 * Safe batch size below Firestore's hard limit of 500 writes per WriteBatch.
 */
export const FIRESTORE_SAFE_BATCH_LIMIT = 450;

/**
 * Default page sizes bounded to what the UI actually renders at once.
 */
export const ROOMS_PAGE_SIZE = 10;
export const BLOCKS_HYDRATION_PAGE_SIZE = 200;
export const BLOCKS_LIVE_TAIL_LIMIT = 50;
export const MESSAGES_PAGE_SIZE = 25;

/**
 * Minimum pose sync interval & movement deadzone to avoid per-tick Firestore write bursts.
 */
export const POSE_SYNC_INTERVAL_SEC = 1.5;
export const POSE_HEARTBEAT_INTERVAL_SEC = 20.0;
export const POSE_MIN_MOVE_DIST = 0.25;
export const POSE_MIN_ANGLE_DELTA = 0.15;

export interface PendingBlockDelta {
  docId: string;
  dimension: DimensionId;
  x: number;
  y: number;
  z: number;
  blockId: BlockId;
}

export interface PoseCheckpoint {
  dimension: DimensionId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  heldItem: number;
  swinging: boolean;
  gliding: boolean;
  sneaking: boolean;
}

/**
 * Coalesces block edits by canonical Firestore document ID so rapid or duplicate
 * writes to the same voxel collapse into a single write before committing a batch.
 */
export function coalesceBlockDelta(
  pending: Map<string, PendingBlockDelta>,
  dimension: DimensionId,
  x: number,
  y: number,
  z: number,
  blockId: BlockId,
): PendingBlockDelta | null {
  const bx = Math.trunc(x);
  const by = Math.trunc(y);
  const bz = Math.trunc(z);
  const bid = Math.trunc(blockId);
  if (by < 1 || by > 63 || bid < 0 || bid > 255) return null;

  const docId = formatBlockDocId(dimension, bx, by, bz);
  const entry: PendingBlockDelta = {
    docId,
    dimension,
    x: bx,
    y: by,
    z: bz,
    blockId: bid as BlockId,
  };
  pending.set(docId, entry);
  return entry;
}

/**
 * Splits a list of items into chunks that fit within Firestore's WriteBatch operation cap.
 */
export function chunkForWriteBatch<T>(
  items: readonly T[],
  maxBatchSize = FIRESTORE_SAFE_BATCH_LIMIT,
): T[][] {
  const safeMax = Math.max(1, Math.min(500, Math.trunc(maxBatchSize)));
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeMax) {
    chunks.push(items.slice(i, i + safeMax));
  }
  return chunks;
}

/**
 * Decides whether a player pose update meaningfully changed enough (or heartbeat elapsed)
 * to justify a Firestore write. Prevents redundant no-op writes and tick-rate write spam.
 */
export function shouldSyncPoseCheckpoint(
  prev: PoseCheckpoint | null,
  next: PoseCheckpoint,
  elapsedSinceSyncSec: number,
  heartbeatSec = POSE_HEARTBEAT_INTERVAL_SEC,
): boolean {
  if (!prev) return true;
  if (elapsedSinceSyncSec >= heartbeatSec) return true;
  if (
    prev.dimension !== next.dimension ||
    prev.heldItem !== next.heldItem ||
    prev.swinging !== next.swinging ||
    prev.gliding !== next.gliding ||
    prev.sneaking !== next.sneaking
  ) {
    return true;
  }
  const distSq =
    (next.x - prev.x) * (next.x - prev.x) +
    (next.y - prev.y) * (next.y - prev.y) +
    (next.z - prev.z) * (next.z - prev.z);
  if (distSq >= POSE_MIN_MOVE_DIST * POSE_MIN_MOVE_DIST) return true;
  if (
    Math.abs(next.yaw - prev.yaw) >= POSE_MIN_ANGLE_DELTA ||
    Math.abs(next.pitch - prev.pitch) >= POSE_MIN_ANGLE_DELTA
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if a Firestore error indicates a required composite index is missing or still building.
 * Never returns true for permission-denied or other fatal errors.
 */
export function isMissingIndexError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  const message = 'message' in error ? String((error as { message?: unknown }).message ?? '') : '';
  return code === 'failed-precondition' && message.toLowerCase().includes('index');
}
