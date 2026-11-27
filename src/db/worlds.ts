import { and, count, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  playerStats,
  playerWaypoints,
  savedWorlds,
  type PlayerStatsRecord,
  type PlayerWaypointRecord,
  type SavedWorldRecord,
} from './schema.ts';

const MAX_SAVED_WORLDS_PER_USER = 25;
const MAX_WAYPOINTS_PER_USER = 100;

export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

export interface SaveWorldInput {
  name: string;
  seed: string;
  mode: string;
  dimension: string;
  dayCount: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  xpLevel: number;
  snapshotJson: string;
}

export interface UpsertWaypointInput {
  seed: string;
  dimension: string;
  name: string;
  x: number;
  y: number;
  z: number;
  color: string;
}

export interface UpdatePlayerStatsInput {
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  dayCount: number;
  xpLevel: number;
  advancementsUnlocked: number;
}

export async function listUserSavedWorlds(userId: number): Promise<Omit<SavedWorldRecord, 'snapshotJson'>[]> {
  try {
    return await db
      .select({
        id: savedWorlds.id,
        userId: savedWorlds.userId,
        name: savedWorlds.name,
        seed: savedWorlds.seed,
        mode: savedWorlds.mode,
        dimension: savedWorlds.dimension,
        dayCount: savedWorlds.dayCount,
        blocksMined: savedWorlds.blocksMined,
        blocksPlaced: savedWorlds.blocksPlaced,
        mobsDefeated: savedWorlds.mobsDefeated,
        xpLevel: savedWorlds.xpLevel,
        createdAt: savedWorlds.createdAt,
        updatedAt: savedWorlds.updatedAt,
      })
      .from(savedWorlds)
      .where(eq(savedWorlds.userId, userId))
      .orderBy(desc(savedWorlds.updatedAt))
      .limit(25);
  } catch (error) {
    console.error('Database query failed in listUserSavedWorlds:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUserSavedWorldById(
  userId: number,
  worldId: number,
): Promise<SavedWorldRecord | null> {
  try {
    const rows = await db
      .select()
      .from(savedWorlds)
      .where(and(eq(savedWorlds.userId, userId), eq(savedWorlds.id, worldId)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in getUserSavedWorldById:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveUserWorld(
  userId: number,
  input: SaveWorldInput,
): Promise<Omit<SavedWorldRecord, 'snapshotJson'>> {
  try {
    const existing = await db
      .select({ id: savedWorlds.id })
      .from(savedWorlds)
      .where(and(eq(savedWorlds.userId, userId), eq(savedWorlds.seed, input.seed)))
      .limit(1);

    if (existing[0]) {
      const updated = await db
        .update(savedWorlds)
        .set({
          name: input.name,
          mode: input.mode,
          dimension: input.dimension,
          dayCount: input.dayCount,
          blocksMined: input.blocksMined,
          blocksPlaced: input.blocksPlaced,
          mobsDefeated: input.mobsDefeated,
          xpLevel: input.xpLevel,
          snapshotJson: input.snapshotJson,
          updatedAt: new Date(),
        })
        .where(and(eq(savedWorlds.id, existing[0].id), eq(savedWorlds.userId, userId)))
        .returning({
          id: savedWorlds.id,
          userId: savedWorlds.userId,
          name: savedWorlds.name,
          seed: savedWorlds.seed,
          mode: savedWorlds.mode,
          dimension: savedWorlds.dimension,
          dayCount: savedWorlds.dayCount,
          blocksMined: savedWorlds.blocksMined,
          blocksPlaced: savedWorlds.blocksPlaced,
          mobsDefeated: savedWorlds.mobsDefeated,
          xpLevel: savedWorlds.xpLevel,
          createdAt: savedWorlds.createdAt,
          updatedAt: savedWorlds.updatedAt,
        });
      return updated[0];
    }

    const countRows = await db
      .select({ total: count() })
      .from(savedWorlds)
      .where(eq(savedWorlds.userId, userId));
    if (Number(countRows[0]?.total ?? 0) >= MAX_SAVED_WORLDS_PER_USER) {
      throw new QuotaExceededError(`World save limit reached (${MAX_SAVED_WORLDS_PER_USER}). Delete an older world first.`);
    }

    const inserted = await db
      .insert(savedWorlds)
      .values({
        userId,
        name: input.name,
        seed: input.seed,
        mode: input.mode,
        dimension: input.dimension,
        dayCount: input.dayCount,
        blocksMined: input.blocksMined,
        blocksPlaced: input.blocksPlaced,
        mobsDefeated: input.mobsDefeated,
        xpLevel: input.xpLevel,
        snapshotJson: input.snapshotJson,
      })
      .returning({
        id: savedWorlds.id,
        userId: savedWorlds.userId,
        name: savedWorlds.name,
        seed: savedWorlds.seed,
        mode: savedWorlds.mode,
        dimension: savedWorlds.dimension,
        dayCount: savedWorlds.dayCount,
        blocksMined: savedWorlds.blocksMined,
        blocksPlaced: savedWorlds.blocksPlaced,
        mobsDefeated: savedWorlds.mobsDefeated,
        xpLevel: savedWorlds.xpLevel,
        createdAt: savedWorlds.createdAt,
        updatedAt: savedWorlds.updatedAt,
      });

    return inserted[0];
  } catch (error) {
    if (error instanceof QuotaExceededError) throw error;
    console.error('Database query failed in saveUserWorld:', error);
    throw new Error('Failed to save world data. Please try again later.', { cause: error });
  }
}

export async function deleteUserSavedWorld(userId: number, worldId: number): Promise<boolean> {
  try {
    const deleted = await db
      .delete(savedWorlds)
      .where(and(eq(savedWorlds.userId, userId), eq(savedWorlds.id, worldId)))
      .returning({ id: savedWorlds.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteUserSavedWorld:', error);
    throw new Error('Failed to delete saved world. Please try again later.', { cause: error });
  }
}

export async function listUserWaypoints(
  userId: number,
  seed?: string,
): Promise<PlayerWaypointRecord[]> {
  try {
    const condition = seed
      ? and(eq(playerWaypoints.userId, userId), eq(playerWaypoints.seed, seed))
      : eq(playerWaypoints.userId, userId);

    return await db
      .select()
      .from(playerWaypoints)
      .where(condition)
      .orderBy(desc(playerWaypoints.createdAt))
      .limit(100);
  } catch (error) {
    console.error('Database query failed in listUserWaypoints:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createUserWaypoint(
  userId: number,
  input: UpsertWaypointInput,
): Promise<PlayerWaypointRecord> {
  try {
    const countRows = await db
      .select({ total: count() })
      .from(playerWaypoints)
      .where(eq(playerWaypoints.userId, userId));
    if (Number(countRows[0]?.total ?? 0) >= MAX_WAYPOINTS_PER_USER) {
      throw new QuotaExceededError(`Waypoint limit reached (${MAX_WAYPOINTS_PER_USER}). Delete an older waypoint first.`);
    }

    const rows = await db
      .insert(playerWaypoints)
      .values({
        userId,
        seed: input.seed,
        dimension: input.dimension,
        name: input.name,
        x: input.x,
        y: input.y,
        z: input.z,
        color: input.color,
      })
      .returning();
    return rows[0];
  } catch (error) {
    if (error instanceof QuotaExceededError) throw error;
    console.error('Database query failed in createUserWaypoint:', error);
    throw new Error('Failed to save waypoint. Please try again later.', { cause: error });
  }
}

export async function deleteUserWaypoint(userId: number, waypointId: number): Promise<boolean> {
  try {
    const deleted = await db
      .delete(playerWaypoints)
      .where(and(eq(playerWaypoints.userId, userId), eq(playerWaypoints.id, waypointId)))
      .returning({ id: playerWaypoints.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteUserWaypoint:', error);
    throw new Error('Failed to delete waypoint. Please try again later.', { cause: error });
  }
}

export async function upsertUserPlayerStats(
  userId: number,
  input: UpdatePlayerStatsInput,
): Promise<PlayerStatsRecord> {
  try {
    const existingRows = await db
      .select()
      .from(playerStats)
      .where(eq(playerStats.userId, userId))
      .limit(1);

    const prev = existingRows[0];
    const nextBlocksMined = Math.max(prev?.totalBlocksMined ?? 0, input.blocksMined);
    const nextBlocksPlaced = Math.max(prev?.totalBlocksPlaced ?? 0, input.blocksPlaced);
    const nextMobsDefeated = Math.max(prev?.totalMobsDefeated ?? 0, input.mobsDefeated);
    const nextHighestDay = Math.max(prev?.highestDay ?? 1, input.dayCount);
    const nextHighestXp = Math.max(prev?.highestXpLevel ?? 0, input.xpLevel);
    const nextAdvancements = Math.max(prev?.advancementsUnlocked ?? 0, input.advancementsUnlocked);

    const rows = await db
      .insert(playerStats)
      .values({
        userId,
        totalBlocksMined: nextBlocksMined,
        totalBlocksPlaced: nextBlocksPlaced,
        totalMobsDefeated: nextMobsDefeated,
        highestDay: nextHighestDay,
        highestXpLevel: nextHighestXp,
        advancementsUnlocked: nextAdvancements,
      })
      .onConflictDoUpdate({
        target: playerStats.userId,
        set: {
          totalBlocksMined: nextBlocksMined,
          totalBlocksPlaced: nextBlocksPlaced,
          totalMobsDefeated: nextMobsDefeated,
          highestDay: nextHighestDay,
          highestXpLevel: nextHighestXp,
          advancementsUnlocked: nextAdvancements,
          updatedAt: new Date(),
        },
      })
      .returning();

    return rows[0];
  } catch (error) {
    console.error('Database query failed in upsertUserPlayerStats:', error);
    throw new Error('Failed to update player statistics. Please try again later.', {
      cause: error,
    });
  }
}

export async function getUserPlayerStats(userId: number): Promise<PlayerStatsRecord | null> {
  try {
    const rows = await db
      .select()
      .from(playerStats)
      .where(eq(playerStats.userId, userId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in getUserPlayerStats:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
