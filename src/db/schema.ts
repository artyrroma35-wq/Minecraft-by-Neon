import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const savedWorlds = pgTable('saved_worlds', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  seed: text('seed').notNull(),
  mode: text('mode').notNull().default('survival'),
  dimension: text('dimension').notNull().default('overworld'),
  dayCount: integer('day_count').notNull().default(1),
  blocksMined: integer('blocks_mined').notNull().default(0),
  blocksPlaced: integer('blocks_placed').notNull().default(0),
  mobsDefeated: integer('mobs_defeated').notNull().default(0),
  xpLevel: integer('xp_level').notNull().default(0),
  snapshotJson: text('snapshot_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const playerWaypoints = pgTable('player_waypoints', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  seed: text('seed').notNull(),
  dimension: text('dimension').notNull().default('overworld'),
  name: text('name').notNull(),
  x: integer('x').notNull(),
  y: integer('y').notNull(),
  z: integer('z').notNull(),
  color: text('color').notNull().default('#ef4444'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const playerStats = pgTable('player_stats', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  totalBlocksMined: integer('total_blocks_mined').notNull().default(0),
  totalBlocksPlaced: integer('total_blocks_placed').notNull().default(0),
  totalMobsDefeated: integer('total_mobs_defeated').notNull().default(0),
  highestDay: integer('highest_day').notNull().default(1),
  highestXpLevel: integer('highest_xp_level').notNull().default(0),
  advancementsUnlocked: integer('advancements_unlocked').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  savedWorlds: many(savedWorlds),
  waypoints: many(playerWaypoints),
  stats: one(playerStats, {
    fields: [users.id],
    references: [playerStats.userId],
  }),
}));

export const savedWorldsRelations = relations(savedWorlds, ({ one }) => ({
  owner: one(users, {
    fields: [savedWorlds.userId],
    references: [users.id],
  }),
}));

export const playerWaypointsRelations = relations(playerWaypoints, ({ one }) => ({
  owner: one(users, {
    fields: [playerWaypoints.userId],
    references: [users.id],
  }),
}));

export const playerStatsRelations = relations(playerStats, ({ one }) => ({
  owner: one(users, {
    fields: [playerStats.userId],
    references: [users.id],
  }),
}));

export type UserRecord = typeof users.$inferSelect;
export type SavedWorldRecord = typeof savedWorlds.$inferSelect;
export type PlayerWaypointRecord = typeof playerWaypoints.$inferSelect;
export type PlayerStatsRecord = typeof playerStats.$inferSelect;
