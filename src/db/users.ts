import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users, type UserRecord } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
): Promise<UserRecord> {
  try {
    const cleanEmail = email.trim().slice(0, 320);
    const cleanDisplayName = displayName ? displayName.trim().slice(0, 120) : null;
    const result = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: cleanDisplayName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          displayName: cleanDisplayName,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Failed to synchronize user account. Please try again later.', {
      cause: error,
    });
  }
}

export async function getUserByUid(uid: string): Promise<UserRecord | null> {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed in getUserByUid:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
