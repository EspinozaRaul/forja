import { eq, desc, asc, sql, and, or, lte, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  categories,
  exercises,
  routines,
  routineExercises,
  routineFolders,
  sessions,
  sessionExercises,
  sets,
  bodyMeasurements,
  progressPhotos,
  progressionRules,
} from './schema';
import type { ProgressionHistoryEntry, ProgressionRuleInput } from '../progression/engine';
import { db } from './index';
import { countVisibleSets } from '../utils/routine-diff';
import { DEFAULT_TARGET_SETS, DEFAULT_TARGET_REPS } from '../constants/routine-defaults';
import type { SessionExercise, Set } from '../types';
import { now } from '../utils/date';
import { uuid, nowSeconds } from './identity';
import {
  ownedByCurrentUser,
  routineOwnedByCurrentUser,
  sessionExerciseOwnedByCurrentUser,
  sessionOwnedByCurrentUser,
  visibleToCurrentUser,
  getCurrentUserId,
} from './user-scope';

// ─── Ownership guards ──────────────────────────────────
// Child tables (routine_exercises, session_exercises, sets) carry no user_id;
// their ownership is inherited from the parent. Writes refuse to touch a parent
// that does not belong to the active account.

async function assertRoutineOwned(routineId: number): Promise<void> {
  const owned = await db
    .select({ id: routines.id })
    .from(routines)
    .where(
      and(
        eq(routines.id, routineId),
        ownedByCurrentUser(routines.userId),
        isNull(routines.deletedAt)
      )
    )
    .limit(1);
  if (owned.length === 0) {
    throw new Error('Routine does not belong to the current user');
  }
}

async function assertSessionOwned(sessionId: number): Promise<void> {
  const owned = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.id, sessionId),
        ownedByCurrentUser(sessions.userId),
        isNull(sessions.deletedAt)
      )
    )
    .limit(1);
  if (owned.length === 0) {
    throw new Error('Session does not belong to the current user');
  }
}

async function assertSessionExerciseOwned(sessionExerciseId: number): Promise<void> {
  const owned = await db
    .select({ id: sessionExercises.id })
    .from(sessionExercises)
    .where(
      and(
        eq(sessionExercises.id, sessionExerciseId),
        sessionOwnedByCurrentUser(sessionExercises.sessionId),
        isNull(sessionExercises.deletedAt)
      )
    )
    .limit(1);
  if (owned.length === 0) {
    throw new Error('Session exercise does not belong to the current user');
  }
}

// ─── Categories ────────────────────────────────────────

export async function getAllCategories() {
  return db.select().from(categories);
}

export async function getCategoryById(id: number) {
  return db.select().from(categories).where(eq(categories.id, id)).limit(1);
}

export async function createCategory(data: {
  name: string;
  color: string;
  icon: string;
}) {
  return db
    .insert(categories)
    .values({ ...data, createdAt: now() })
    .returning();
}

// ─── Routine Folders ───────────────────────────────────

export async function getAllFolders() {
  return db
    .select()
    .from(routineFolders)
    .where(and(ownedByCurrentUser(routineFolders.userId), isNull(routineFolders.deletedAt)))
    .orderBy(desc(routineFolders.createdAt));
}

export async function getFolderById(id: number) {
  return db
    .select()
    .from(routineFolders)
    .where(
      and(
        eq(routineFolders.id, id),
        ownedByCurrentUser(routineFolders.userId),
        isNull(routineFolders.deletedAt)
      )
    )
    .limit(1);
}

export async function getRoutinesByFolder(folderId: number) {
  return db
    .select()
    .from(routines)
    .where(
      and(
        eq(routines.folderId, folderId),
        ownedByCurrentUser(routines.userId),
        isNull(routines.deletedAt)
      )
    )
    .orderBy(desc(routines.createdAt));
}

export async function getFolderRoutineCount(folderId: number) {
  const result = await db
    .select({ count: sql<number>`count(*)` })
    .from(routines)
    .where(
      and(
        eq(routines.folderId, folderId),
        ownedByCurrentUser(routines.userId),
        isNull(routines.deletedAt)
      )
    );
  return result[0]?.count ?? 0;
}

export async function createFolder(data: {
  name: string;
  description?: string;
  color?: string;
  icon?: string;
}) {
  return db
    .insert(routineFolders)
    .values({
      ...data,
      userId: getCurrentUserId(),
      createdAt: now(),
      uuid: uuid(),
      updatedAt: now(),
    })
    .returning();
}

export async function updateFolder(
  id: number,
  data: { name?: string; description?: string; color?: string; icon?: string }
) {
  return db
    .update(routineFolders)
    .set({ ...data, updatedAt: now() })
    .where(and(eq(routineFolders.id, id), ownedByCurrentUser(routineFolders.userId)))
    .returning();
}

export async function deleteFolder(id: number) {
  // The FK's `onDelete: 'set null'` can no longer do the unlinking: a tombstone
  // is an UPDATE, not a DELETE, so the FK never fires and the routines would keep
  // a `folder_id` pointing at the tombstoned folder. Unlink them explicitly
  // first, in the SAME transaction as the tombstone — the old single DELETE was
  // atomic, and these two writes must stay so.
  return db.transaction((tx) => {
    // The exact ownership WHERE keeps the unlink from touching another account's
    // routine, which the unscoped FK cascade never promised.
    tx.update(routines)
      .set({ folderId: null, updatedAt: now() })
      .where(and(eq(routines.folderId, id), ownedByCurrentUser(routines.userId)))
      .run();
    // Tombstone, not delete: the row stays so the removal can sync, and a
    // tombstone still needs `updated_at` bumped to win conflict resolution.
    tx.update(routineFolders)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(and(eq(routineFolders.id, id), ownedByCurrentUser(routineFolders.userId)))
      .run();
  });
}

// ─── Exercises ─────────────────────────────────────────

export async function getAllExercises() {
  return db
    .select()
    .from(exercises)
    .where(and(visibleToCurrentUser(exercises.userId), isNull(exercises.deletedAt)))
    .orderBy(asc(exercises.name));
}

export async function getExercisesByCategory(categoryId: number) {
  return db
    .select()
    .from(exercises)
    .where(
      and(
        eq(exercises.categoryId, categoryId),
        visibleToCurrentUser(exercises.userId),
        isNull(exercises.deletedAt)
      )
    );
}

export async function getExerciseById(id: number) {
  return db
    .select()
    .from(exercises)
    .where(
      and(eq(exercises.id, id), visibleToCurrentUser(exercises.userId), isNull(exercises.deletedAt))
    )
    .limit(1);
}

export async function createExercise(data: {
  name: string;
  categoryId: number;
  description?: string;
  unit?: string;
}) {
  return db
    .insert(exercises)
    .values({
      ...data,
      userId: getCurrentUserId(),
      createdAt: now(),
      // Only customs get a cross-system identity: this INSERT always sets a
      // user_id, so the row is never part of the shared seeded library.
      uuid: uuid(),
      updatedAt: now(),
    })
    .returning();
}

// Updates (e.g. the per-exercise unit) stay available for the shared library as
// well as the user's own customs, but never for another account's custom rows.
export async function updateExercise(
  id: number,
  data: { name?: string; categoryId?: number; description?: string; unit?: string }
) {
  // `updatedAt` only. This guard also lets the shared library rows be edited
  // (e.g. their `unit`), and those are deliberately uuid-less: a shared row must
  // not acquire an identity just because someone corrected its unit.
  return db
    .update(exercises)
    .set({ ...data, updatedAt: now() })
    .where(and(eq(exercises.id, id), visibleToCurrentUser(exercises.userId)))
    .returning();
}

export async function deleteExercise(id: number) {
  // Check references first — ON DELETE RESTRICT would throw a cryptic SQLite error
  const routineRefs = await db
    .select({ count: sql<number>`count(*)` })
    .from(routineExercises)
    .where(
      and(eq(routineExercises.exerciseId, id), isNull(routineExercises.deletedAt))
    );
  const sessionRefs = await db
    .select({ count: sql<number>`count(*)` })
    .from(sessionExercises)
    .where(
      and(eq(sessionExercises.exerciseId, id), isNull(sessionExercises.deletedAt))
    );

  if (routineRefs[0].count > 0 || sessionRefs[0].count > 0) {
    throw new Error(
      `Cannot delete: exercise is used in ${routineRefs[0].count} routines and ${sessionRefs[0].count} sessions`
    );
  }

  // Tombstone, not delete: the row stays so the removal can sync, and a
  // tombstone still needs `updated_at` bumped to win conflict resolution. The
  // exact ownership WHERE is kept, so the soft delete is never broader than the
  // hard one it replaces: `exercises` is hybrid, and `user_id = <current>` can
  // never match the shared library (`user_id IS NULL`), so a seeded row is
  // untouchable here.
  //
  // The FK `ON DELETE RESTRICT` on `routine_exercises.exercise_id` /
  // `session_exercises.exercise_id` is now inert for this path: a tombstone is an
  // UPDATE, so the restriction can no longer block a legitimate delete. The
  // reference-count pre-check above is what keeps a referenced exercise from
  // being tombstoned, and it stays the thing that phrases the refusal.
  return db
    .update(exercises)
    .set({ deletedAt: now(), updatedAt: now() })
    .where(and(eq(exercises.id, id), ownedByCurrentUser(exercises.userId)));
}

// ─── Routines ──────────────────────────────────────────

export async function getAllRoutines() {
  return db
    .select()
    .from(routines)
    .where(and(ownedByCurrentUser(routines.userId), isNull(routines.deletedAt)))
    .orderBy(desc(routines.createdAt));
}

export async function getRoutineById(id: number) {
  return db
    .select()
    .from(routines)
    .where(
      and(eq(routines.id, id), ownedByCurrentUser(routines.userId), isNull(routines.deletedAt))
    )
    .limit(1);
}

export async function createRoutine(data: {
  name: string;
  description?: string;
  categoryId?: number;
  folderId?: number;
}) {
  return db
    .insert(routines)
    .values({ ...data, userId: getCurrentUserId(), createdAt: now(), uuid: uuid(), updatedAt: now() })
    .returning();
}

export async function updateRoutine(
  id: number,
  data: { name?: string; description?: string; categoryId?: number; folderId?: number | null }
) {
  return db
    .update(routines)
    .set({ ...data, updatedAt: now() })
    .where(and(eq(routines.id, id), ownedByCurrentUser(routines.userId)))
    .returning();
}

export async function deleteRoutine(id: number) {
  return db.transaction((tx) => {
    // Children before parent, and it is load-bearing: `routineOwnedByCurrentUser`
    // refuses a tombstoned routine, so tombstoning `routines` first would make
    // this update match nothing and leave live orphaned children. A tombstone
    // also makes the FK `ON DELETE CASCADE` inert, so the children MUST be
    // tombstoned explicitly or they stay live and would sync. The child WHERE
    // keeps both the exact routine id and the same ownership scope as the parent.
    tx.update(routineExercises)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(
        and(
          eq(routineExercises.routineId, id),
          routineOwnedByCurrentUser(routineExercises.routineId)
        )
      )
      .run();
    // Tombstone, not delete: the row stays so the removal can sync, and a
    // tombstone still needs `updated_at` bumped to win conflict resolution. The
    // exact WHERE is kept, so the soft delete is never broader than the hard one
    // it replaces.
    tx.update(routines)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(and(eq(routines.id, id), ownedByCurrentUser(routines.userId)))
      .run();
  });
}

/**
 * Copies a saved routine and its ordered exercises into fresh rows. Returns the
 * new routine id, or `null` when the source is missing, tombstoned, or belongs
 * to another account. The optional `name` lets the UI supply a translated copy
 * name; the db layer stays language-neutral and keeps the original name when
 * omitted.
 */
export async function duplicateRoutine(
  routineId: number,
  name?: string
): Promise<number | null> {
  // The callback MUST stay synchronous, for the same reason as `deleteRoutine`
  // and `duplicateSessionData`: the driver runs `begin`, calls the callback, then
  // `commit` without awaiting it, so an `await` would let COMMIT fire at the
  // first source read and leave a partial copy behind when a later statement
  // fails. Reads use `.all()`, inserts that need the new id use `.returning().get()`,
  // and the exercise loop writes with `.run()`. The function itself stays `async`
  // on purpose, so callers receive a rejected promise rather than a synchronous
  // throw when the callback throws.
  return db.transaction((tx) => {
    const source = tx
      .select()
      .from(routines)
      .where(
        and(
          eq(routines.id, routineId),
          ownedByCurrentUser(routines.userId),
          isNull(routines.deletedAt)
        )
      )
      .all();

    const routine = source[0];
    if (!routine) return null;

    // `nowSeconds()` is the decided timestamp convention; the Date wrapper is
    // the schema's timestamp column type and maps back to the same unix seconds.
    const routineTimestamp = new Date(nowSeconds() * 1000);
    const copy = tx
      .insert(routines)
      .values({
        userId: getCurrentUserId(),
        name: name ?? routine.name,
        description: routine.description,
        categoryId: routine.categoryId,
        folderId: routine.folderId,
        createdAt: routineTimestamp,
        updatedAt: routineTimestamp,
        // A copy is a new row: it must never inherit the source uuid, or the
        // two collapse to one row on the remote side.
        uuid: uuid(),
      })
      .returning()
      .get();

    const sourceExercises = tx
      .select()
      .from(routineExercises)
      .where(
        and(
          eq(routineExercises.routineId, routineId),
          isNull(routineExercises.deletedAt)
        )
      )
      .orderBy(asc(routineExercises.order))
      .all();

    for (const re of sourceExercises) {
      const exerciseTimestamp = new Date(nowSeconds() * 1000);
      tx.insert(routineExercises)
        .values({
          routineId: copy.id,
          exerciseId: re.exerciseId,
          order: re.order,
          targetSets: re.targetSets,
          targetReps: re.targetReps,
          createdAt: exerciseTimestamp,
          updatedAt: exerciseTimestamp,
          // A copy is a new row: it must never inherit the source uuid, or the
          // two collapse to one row on the remote side.
          uuid: uuid(),
        })
        .run();
    }

    return copy.id;
  });
}

/**
 * Number of sessions logged per routine, keyed by routine id. One grouped count
 * scoped to the active account. Routines with no sessions are absent from the
 * result, so callers read a missing key as 0. Only completed sessions count,
 * matching the routine comparison this feeds and every other session aggregate:
 * a session still in progress (or abandoned) is not a logged workout.
 */
export async function getRoutineSessionCounts(): Promise<Record<number, number>> {
  const rows = await db
    .select({
      routineId: sessions.routineId,
      count: sql<number>`count(*)`,
    })
    .from(sessions)
    .where(
      and(
        isNotNull(sessions.routineId),
        isNotNull(sessions.completedAt),
        ownedByCurrentUser(sessions.userId),
        isNull(sessions.deletedAt)
      )
    )
    .groupBy(sessions.routineId);

  const result: Record<number, number> = {};
  for (const row of rows) {
    if (row.routineId != null) result[row.routineId] = row.count;
  }
  return result;
}

// ─── Routine Exercises ─────────────────────────────────

export async function getRoutineExercises(routineId: number) {
  return db
    .select()
    .from(routineExercises)
    .where(
      and(
        eq(routineExercises.routineId, routineId),
        routineOwnedByCurrentUser(routineExercises.routineId),
        isNull(routineExercises.deletedAt)
      )
    )
    .orderBy(asc(routineExercises.order));
}

export async function addExerciseToRoutine(data: {
  routineId: number;
  exerciseId: number;
  order: number;
  targetSets?: number;
  targetReps?: number;
}) {
  await assertRoutineOwned(data.routineId);
  return db
    .insert(routineExercises)
    .values({ ...data, createdAt: now(), uuid: uuid(), updatedAt: now() })
    .returning();
}

export async function removeExerciseFromRoutine(id: number) {
  // Tombstone, not delete: the row stays so the removal can sync, and a
  // tombstone still needs `updated_at` bumped to win conflict resolution. The
  // exact WHERE is kept, so the soft delete is never broader than the hard one it
  // replaces.
  return db
    .update(routineExercises)
    .set({ deletedAt: now(), updatedAt: now() })
    .where(
      and(eq(routineExercises.id, id), routineOwnedByCurrentUser(routineExercises.routineId))
    );
}

export async function updateRoutineExerciseOrder(id: number, order: number) {
  return db
    .update(routineExercises)
    .set({ order, updatedAt: now() })
    .where(
      and(eq(routineExercises.id, id), routineOwnedByCurrentUser(routineExercises.routineId))
    )
    .returning();
}

export async function replaceRoutineExercise(id: number, exerciseId: number) {
  return db
    .update(routineExercises)
    .set({ exerciseId, updatedAt: now() })
    .where(
      and(eq(routineExercises.id, id), routineOwnedByCurrentUser(routineExercises.routineId))
    )
    .returning();
}

export async function updateRoutineExerciseTargets(
  id: number,
  data: { targetSets?: number; targetReps?: number }
) {
  return db
    .update(routineExercises)
    .set({ ...data, updatedAt: now() })
    .where(
      and(eq(routineExercises.id, id), routineOwnedByCurrentUser(routineExercises.routineId))
    )
    .returning();
}

/**
 * One-time data repair for routines damaged by an earlier upsync bug. A partial
 * session written target_sets = 1 (the count of a single logged set) into the
 * template — no UI ever sets 1 explicitly in a routine, so those rows are
 * guaranteed to come from that partial upsync. Additionally null/0 targets
 * break the Home preview (which only falls back to defaults when the value is
 * null). Reset everything to the intended defaults (3 sets × 10 reps).
 *
 * Per account: routine_exercises carry no user_id, so ownership is inherited from
 * the owning routine. It runs from the auth effect right after the legacy backfill,
 * while `loading` still gates every screen, because only then is the scope mirror
 * set — an unscoped run while two accounts share a device repaired both accounts'
 * rows at once.
 */
export async function repairRoutineTargetDefaults() {
  if (!getCurrentUserId()) return;
  // The callback MUST stay synchronous, for the same reason as `deleteSession`: the
  // driver runs `begin`, calls the callback, then `commit` without awaiting it, so an
  // `await` would let COMMIT fire before the later repairs and leave earlier ones
  // committed even when a later statement fails. `.run()` reaches `stmt.executeSync`,
  // so the four repairs share one transaction on the shipping driver. The function
  // itself stays `async` on purpose, so callers receive a rejected promise rather
  // than a synchronous throw when the callback throws.
  return db.transaction((tx) => {
    tx.update(routineExercises)
      .set({ targetSets: DEFAULT_TARGET_SETS, updatedAt: now() })
      .where(
        and(
          eq(routineExercises.targetSets, 1),
          routineOwnedByCurrentUser(routineExercises.routineId)
        )
      )
      .run();
    tx.update(routineExercises)
      .set({ targetSets: DEFAULT_TARGET_SETS, updatedAt: now() })
      .where(
        and(
          isNull(routineExercises.targetSets),
          routineOwnedByCurrentUser(routineExercises.routineId)
        )
      )
      .run();
    tx.update(routineExercises)
      .set({ targetReps: DEFAULT_TARGET_REPS, updatedAt: now() })
      .where(
        and(
          isNull(routineExercises.targetReps),
          routineOwnedByCurrentUser(routineExercises.routineId)
        )
      )
      .run();
    tx.update(routineExercises)
      .set({ targetReps: DEFAULT_TARGET_REPS, updatedAt: now() })
      .where(
        and(
          lte(routineExercises.targetReps, 0),
          routineOwnedByCurrentUser(routineExercises.routineId)
        )
      )
      .run();
  });
}

// ─── Sessions ──────────────────────────────────────────

export async function getAllSessions() {
  return db
    .select()
    .from(sessions)
    .where(and(ownedByCurrentUser(sessions.userId), isNull(sessions.deletedAt)))
    .orderBy(desc(sessions.startedAt));
}

export async function getSessionById(id: number) {
  return db
    .select()
    .from(sessions)
    .where(
      and(eq(sessions.id, id), ownedByCurrentUser(sessions.userId), isNull(sessions.deletedAt))
    )
    .limit(1);
}

export async function getActiveSession(): Promise<typeof sessions.$inferSelect | null> {
  const result = await db
    .select()
    .from(sessions)
    .where(
      and(
        isNull(sessions.completedAt),
        ownedByCurrentUser(sessions.userId),
        isNull(sessions.deletedAt)
      )
    )
    .orderBy(desc(sessions.startedAt))
    .limit(1);
  return result[0] ?? null;
}

export async function createSession(data: {
  routineId?: number;
  startedAt?: Date;
}) {
  if (data.routineId !== undefined) {
    await assertRoutineOwned(data.routineId);
  }
  return db
    .insert(sessions)
    .values({
      ...data,
      userId: getCurrentUserId(),
      startedAt: data.startedAt ?? now(),
      uuid: uuid(),
      updatedAt: now(),
    })
    .returning();
}

export async function completeSession(
  id: number,
  data: { completedAt?: Date; duration?: number; notes?: string }
) {
  // First completion wins. `coalesce` keeps the stored completed_at when the
  // session already has one, so completing an already-completed session (e.g. a
  // duplicate tap) cannot move the date that history ordering and the statistics
  // group by; other fields still update. A brand-new completion keeps defaulting
  // to now() when no date is passed. The unix-seconds conversion mirrors the
  // encoding drizzle applies to the `timestamp` column.
  const completedAtSeconds = Math.floor((data.completedAt ?? now()).getTime() / 1000);
  return db
    .update(sessions)
    .set({
      ...data,
      completedAt: sql`coalesce(${sessions.completedAt}, ${completedAtSeconds})`,
      updatedAt: now(),
    })
    .where(and(eq(sessions.id, id), ownedByCurrentUser(sessions.userId)))
    .returning();
}

export async function updateSessionNotes(id: number, notes: string | null) {
  // Notes-only write. It must NOT touch completed_at — that date drives the
  // history ordering and the statistics grouping, so editing notes used to make a
  // finished session jump to today. `updated_at` IS bumped: it records when the
  // row last changed, and editing notes is a real change. `notes` and
  // `updated_at` are the only fields changed, so the completion date is still
  // preserved.
  return db
    .update(sessions)
    .set({ notes, updatedAt: now() })
    .where(and(eq(sessions.id, id), ownedByCurrentUser(sessions.userId)))
    .returning();
}

export async function deleteSession(id: number) {
  // Delete child records first, atomically. Every statement is scoped to the active
  // account so another user's session cannot be touched.
  //
  // The callback MUST stay synchronous. This database is opened with
  // `openDatabaseSync`, and drizzle's expo-sqlite session runs `begin`, calls the
  // callback, then `commit` without awaiting it. The builders' async executors suspend
  // at their first `await`, so `COMMIT` would fire mid-callback and every later
  // statement would run in autocommit. `.run()` reaches `stmt.executeSync`, and the
  // child id list is expressed as a subquery rather than a `.all()` round-trip, so the
  // whole callback runs inside the transaction on the shipping driver.
  //
  // The function itself stays `async` on purpose: the callback throws synchronously on
  // failure, and callers — including the atomicity test's `.rejects` assertion — rely on
  // receiving a rejected promise rather than a synchronous throw.
  const ownedSession = and(
    eq(sessionExercises.sessionId, id),
    sessionOwnedByCurrentUser(sessionExercises.sessionId)
  );
  return db.transaction((tx) => {
    // Tombstone, not delete: the row stays so the removal can sync, and a
    // tombstone still needs `updated_at` bumped to win conflict resolution. Order
    // is children-before-parent and it is load-bearing: `sessionOwnedByCurrentUser`
    // refuses a tombstoned session, so tombstoning `sessions` first would make the
    // two child updates above match nothing and leave live orphaned children.
    tx.update(sets)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(
        inArray(
          sets.sessionExerciseId,
          tx.select({ id: sessionExercises.id }).from(sessionExercises).where(ownedSession)
        )
      )
      .run();
    tx.update(sessionExercises)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(ownedSession)
      .run();
    tx.update(sessions)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(and(eq(sessions.id, id), ownedByCurrentUser(sessions.userId)))
      .run();
  });
}

// ─── Session Exercises ─────────────────────────────────

export async function getSessionExercises(sessionId: number) {
  return db
    .select()
    .from(sessionExercises)
    .where(
      and(
        eq(sessionExercises.sessionId, sessionId),
        sessionOwnedByCurrentUser(sessionExercises.sessionId),
        isNull(sessionExercises.deletedAt)
      )
    )
    .orderBy(asc(sessionExercises.order));
}

export interface SessionExerciseWithSets extends SessionExercise {
  sets: Set[];
}

export async function getSessionExercisesWithSets(sessionId: number): Promise<SessionExerciseWithSets[]> {
  const rows = await db
    .select()
    .from(sessionExercises)
    .where(
      and(
        eq(sessionExercises.sessionId, sessionId),
        sessionOwnedByCurrentUser(sessionExercises.sessionId),
        isNull(sessionExercises.deletedAt)
      )
    )
    .orderBy(asc(sessionExercises.order));

  if (rows.length === 0) return [];

  const seIds = rows.map((r) => r.id);
  const allSets = await db
    .select()
    .from(sets)
    .where(and(inArray(sets.sessionExerciseId, seIds), isNull(sets.deletedAt)))
    .orderBy(asc(sets.setNumber), asc(sets.dropOrder));

  const setsBySE = new Map<number, typeof allSets>();
  for (const s of allSets) {
    const arr = setsBySE.get(s.sessionExerciseId) ?? [];
    arr.push(s);
    setsBySE.set(s.sessionExerciseId, arr);
  }

  return rows.map((se) => ({
    ...se,
    sets: setsBySE.get(se.id) ?? [],
  }));
}

export async function addExerciseToSession(data: {
  sessionId: number;
  exerciseId: number;
  order: number;
  notes?: string;
}) {
  await assertSessionOwned(data.sessionId);
  return db
    .insert(sessionExercises)
    .values({ ...data, createdAt: now(), updatedAt: now(), uuid: uuid() })
    .returning();
}

export async function updateSessionExerciseRestTime(
  id: number,
  restTime: number
) {
  return db
    .update(sessionExercises)
    .set({ restTime, updatedAt: now() })
    .where(
      and(eq(sessionExercises.id, id), sessionOwnedByCurrentUser(sessionExercises.sessionId))
    )
    .returning();
}

export async function updateSessionExerciseOrder(id: number, order: number) {
  return db
    .update(sessionExercises)
    .set({ order, updatedAt: now() })
    .where(
      and(eq(sessionExercises.id, id), sessionOwnedByCurrentUser(sessionExercises.sessionId))
    )
    .returning();
}

/**
 * True when the user has actually touched a set: it was completed, it carries any
 * real value (reps/weight/rir/partialReps), it uses a non-linear method, or it
 * starts a drop group. A freshly materialised session-start template set — only
 * `setNumber`, everything else null/default — returns false.
 *
 * `completed`/`isDropGroup` are declared `boolean` in the schema, but SQLite hands
 * them back as booleans only when the driver applies the column mode; both shapes
 * are accepted so the predicate stays correct without the database.
 */
export function setHasRealData(
  set: Pick<Set, 'completed' | 'reps' | 'weight' | 'rir' | 'partialReps' | 'method' | 'isDropGroup'>
): boolean {
  const asFlag = (value: unknown): boolean => value === true || value === 1;
  return (
    asFlag(set.completed) ||
    asFlag(set.isDropGroup) ||
    set.reps != null ||
    set.weight != null ||
    set.rir != null ||
    set.partialReps != null ||
    (set.method != null && set.method !== 'linear')
  );
}

export async function replaceSessionExercise(id: number, exerciseId: number) {
  // The callback MUST stay synchronous, for the same reason as `deleteSession`: the
  // driver runs `begin`, calls the callback, then `commit` without awaiting it, so an
  // `await` would let COMMIT fire at the first read and leave every later write — the
  // parked row, the set reassignment, the recycle, the template rebuild — in
  // autocommit. Here that is not just lost rows: the data move reassigns every set of
  // the slot, so a half-applied run rewrites visible session history. Reads use
  // `.get()` / `.all()`, writes use `.run()`, and the two returned rows come from
  // `returning()` through the synchronous read path. The function itself stays `async`
  // on purpose, so callers receive a rejected promise rather than a synchronous throw
  // when the callback throws.
  return db.transaction((tx) => {
    // 1. Load the target row, ownership-checked. Nothing to do when it is not ours.
    const row = tx
      .select()
      .from(sessionExercises)
      .where(and(eq(sessionExercises.id, id), sessionOwnedByCurrentUser(sessionExercises.sessionId)))
      .limit(1)
      .get();
    if (!row) return [];

    // 2. Load the slot's sets in order.
    const slotSets = tx
      .select()
      .from(sets)
      .where(
        and(eq(sets.sessionExerciseId, id), sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId))
      )
      .orderBy(asc(sets.setNumber))
      .all();

    // 3/4. Nothing loaded: keep today's behaviour — swap the exercise in place.
    // The row keeps its id, order and supersetPairId, and the empty template sets
    // stay put, so the incoming exercise's prefill resolves by its own id.
    if (!slotSets.some(setHasRealData)) {
      return tx
        .update(sessionExercises)
        .set({ exerciseId, updatedAt: now() })
        .where(and(eq(sessionExercises.id, id), sessionOwnedByCurrentUser(sessionExercises.sessionId)))
        .returning()
        .all();
    }

    // 5. The slot carries real data. Park the OUTGOING exercise as its own entry so
    // the record of what the user actually did stays attributed to it, then recycle
    // the slot for the incoming exercise with a fresh empty template.
    const maxOrderRow = tx
      .select({ value: sql<number | null>`max(${sessionExercises.order})` })
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.sessionId, row.sessionId),
          sessionOwnedByCurrentUser(sessionExercises.sessionId)
        )
      )
      .get();
    const parkedOrder = (maxOrderRow?.value ?? 0) + 1;

    // 5a. The parked entry never inherits the pair: the superset link follows the
    // slot, not the exercise, so a group of two can never grow into three.
    const parked = tx
      .insert(sessionExercises)
      .values({
        sessionId: row.sessionId,
        exerciseId: row.exerciseId,
        order: parkedOrder,
        restTime: row.restTime,
        notes: row.notes,
        noteType: row.noteType,
        supersetPairId: null,
        // A parked copy is a new row: it must never inherit the slot's uuid.
        createdAt: now(),
        updatedAt: now(),
        uuid: uuid(),
      })
      .returning()
      .get();

    // 5b. Every set of the slot moves with the outgoing exercise, including the
    // untouched ones, so the parked record is faithful and complete.
    tx.update(sets)
      .set({ sessionExerciseId: parked.id, updatedAt: now() })
      .where(eq(sets.sessionExerciseId, id))
      .run();

    // 5c. Recycle the slot for the incoming exercise. Same id/order/supersetPairId.
    const recycled = tx
      .update(sessionExercises)
      .set({ exerciseId, updatedAt: now() })
      .where(and(eq(sessionExercises.id, id), sessionOwnedByCurrentUser(sessionExercises.sessionId)))
      .returning()
      .get();

    // 5d. Rebuild an empty template of the same size on the recycled slot.
    if (slotSets.length > 0) {
      tx.insert(sets)
        .values(
          slotSets.map((_, index) => ({
            sessionExerciseId: id,
            setNumber: index + 1,
            completed: false,
            createdAt: now(),
            updatedAt: now(),
            uuid: uuid(),
          }))
        )
        .run();
    }

    return [recycled];
  });
}

export async function deleteSessionExercise(id: number) {
  const owned = and(
    eq(sessionExercises.id, id),
    // Guard through the owning session. `sessionExerciseOwnedByCurrentUser` is for child
    // columns that reference a session_exercise id (e.g. `sets.sessionExerciseId`); used
    // on `session_exercises.sessionId` it resolves as `inner.id = inner.session_id` and
    // stops matching once that row is deleted, which breaks a multi-row delete.
    sessionOwnedByCurrentUser(sessionExercises.sessionId)
  );
  // One transaction: dissolve the pair the row belongs to, then delete the row. The
  // pair id is cleared on the survivors BEFORE the delete, so deleting one member of a
  // group can never leave a partner holding a pair id whose other member is gone — the
  // dangling one-member pair the renderer works around. Deleting a member therefore
  // unpairs its group, which is the honest outcome: a super set needs two.
  //
  // The callback MUST stay synchronous, for the same reason as `deleteSession`: the
  // driver never awaits it, so an `await` would let COMMIT fire mid-callback and every
  // later statement would run in autocommit.
  return db.transaction((tx) => {
    tx.update(sessionExercises)
      .set({ supersetPairId: null, updatedAt: now() })
      .where(
        and(
          isNotNull(sessionExercises.supersetPairId),
          eq(
            sessionExercises.supersetPairId,
            tx.select({ pairId: sessionExercises.supersetPairId }).from(sessionExercises).where(owned)
          )
        )
      )
      .run();
    // Children before parent, matching `deleteSession`: a tombstone is not a
    // cascade, so these sets must be tombstoned explicitly or they stay live and
    // would sync. The subquery keeps the same `owned` scope, so the soft delete is
    // never broader than the hard one it replaces.
    tx.update(sets)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(
        inArray(
          sets.sessionExerciseId,
          tx.select({ id: sessionExercises.id }).from(sessionExercises).where(owned)
        )
      )
      .run();
    // Tombstone, not delete: the row stays so the removal can sync, and a
    // tombstone still needs `updated_at` bumped to win conflict resolution. The
    // exact `owned` predicate is kept, so the soft delete is never broader than
    // the hard one it replaces.
    tx.update(sessionExercises)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(owned)
      .run();
  });
}

/**
 * Deletes every member of a super set atomically: the unlink and the member deletes
 * share one transaction, with a synchronous callback (the same constraint as
 * `deleteSession` and `deleteSessionExercise`). The previous screen-level version
 * awaited three separate mutations, so a failure between them left a half-deleted
 * group behind.
 */
export async function deleteSuperSetMembers(memberIds: number[], pairId: number | null) {
  return db.transaction((tx) => {
    if (pairId != null) {
      tx.update(sessionExercises)
        .set({ supersetPairId: null, updatedAt: now() })
        .where(
          and(
            eq(sessionExercises.supersetPairId, pairId),
            sessionOwnedByCurrentUser(sessionExercises.sessionId)
          )
        )
        .run();
    }
    for (const memberId of memberIds) {
      // Tombstone per member, keeping each WHERE (id + ownership) exactly as it was
      // when this was a hard delete. Children before parent: a tombstone is not a
      // cascade, so the member's sets must be tombstoned explicitly or they stay
      // live and would sync.
      const member = and(
        eq(sessionExercises.id, memberId),
        sessionOwnedByCurrentUser(sessionExercises.sessionId)
      );
      tx.update(sets)
        .set({ deletedAt: now(), updatedAt: now() })
        .where(
          inArray(
            sets.sessionExerciseId,
            tx.select({ id: sessionExercises.id }).from(sessionExercises).where(member)
          )
        )
        .run();
      tx.update(sessionExercises)
        .set({ deletedAt: now(), updatedAt: now() })
        .where(member)
        .run();
    }
  });
}

export async function updateSessionExerciseNotes(
  id: number,
  notes: string | null,
  noteType?: string | null
) {
  const update: { notes: string | null; noteType?: string | null } = { notes };
  if (noteType !== undefined) update.noteType = noteType;
  return db
    .update(sessionExercises)
    .set({ ...update, updatedAt: now() })
    .where(
      and(eq(sessionExercises.id, id), sessionOwnedByCurrentUser(sessionExercises.sessionId))
    )
    .returning();
}

export async function createSuperSetPair(firstId: number, secondId: number) {
  // Use a transaction to ensure atomicity — no half-paired superset on failure.
  //
  // The callback MUST stay synchronous, for the same reason as `deleteSession`: the
  // driver runs `begin`, calls the callback, then `commit` without awaiting it, so an
  // `await` would let COMMIT fire after the first pair-id write and leave a
  // half-paired superset behind when a later statement fails. Writes use `.run()` and
  // the two balancing reads use sequential `.all()` (both read pre-update state, so
  // their order does not matter), so the whole callback runs inside the transaction
  // on the shipping driver.
  return db.transaction((tx) => {
    // Generate pair id from both exercise IDs + timestamp for uniqueness
    const pairId = firstId * 1000000 + secondId * 1000 + (Date.now() % 1000);
    tx.update(sessionExercises)
      .set({ supersetPairId: pairId, updatedAt: now() })
      .where(
        and(eq(sessionExercises.id, firstId), sessionOwnedByCurrentUser(sessionExercises.sessionId))
      )
      .run();
    tx.update(sessionExercises)
      .set({ supersetPairId: pairId, updatedAt: now() })
      .where(
        and(eq(sessionExercises.id, secondId), sessionOwnedByCurrentUser(sessionExercises.sessionId))
      )
      .run();

    // Balance series between both sides: a super set cycle needs a set on EACH side with the same
    // setNumber. If one exercise already had sets before pairing (e.g. Press had serie 1 and the
    // paired Remo has none), create empty matching sets on the side that's missing them.
    const setsFirst = tx
      .select({ setNumber: sets.setNumber })
      .from(sets)
      .where(
        and(eq(sets.sessionExerciseId, firstId), sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId))
      )
      .all();
    const setsSecond = tx
      .select({ setNumber: sets.setNumber })
      .from(sets)
      .where(
        and(eq(sets.sessionExerciseId, secondId), sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId))
      )
      .all();
    const firstNumbers = new Set(setsFirst.map((s) => s.setNumber));
    const secondNumbers = new Set(setsSecond.map((s) => s.setNumber));
    const allNumbers = new Set([...firstNumbers, ...secondNumbers]);

    const missingSets: typeof sets.$inferInsert[] = [];
    for (const setNumber of allNumbers) {
      if (!firstNumbers.has(setNumber)) {
        missingSets.push({
          sessionExerciseId: firstId,
          setNumber,
          completed: false,
          createdAt: now(),
          updatedAt: now(),
          uuid: uuid(),
        });
      }
      if (!secondNumbers.has(setNumber)) {
        missingSets.push({
          sessionExerciseId: secondId,
          setNumber,
          completed: false,
          createdAt: now(),
          updatedAt: now(),
          uuid: uuid(),
        });
      }
    }

    if (missingSets.length > 0) {
      tx.insert(sets).values(missingSets).run();
    }

    return pairId;
  });
}

export async function unlinkSuperSetPair(pairId: number) {
  return db
    .update(sessionExercises)
    .set({ supersetPairId: null, updatedAt: now() })
    .where(
      and(
        eq(sessionExercises.supersetPairId, pairId),
        sessionOwnedByCurrentUser(sessionExercises.sessionId)
      )
    );
}

// ─── Sets ──────────────────────────────────────────────

export async function getSetsForSessionExercise(sessionExerciseId: number) {
  return db
    .select()
    .from(sets)
    .where(
      and(
        eq(sets.sessionExerciseId, sessionExerciseId),
        sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
        isNull(sets.deletedAt)
      )
    )
    .orderBy(asc(sets.setNumber), asc(sets.dropOrder));
}

export async function createSet(data: {
  sessionExerciseId: number;
  setNumber: number;
  reps?: number;
  weight?: number;
  method?: string;
  dropOrder?: number;
  isDropGroup?: boolean;
  rir?: number;
}) {
  await assertSessionExerciseOwned(data.sessionExerciseId);
  return db
    .insert(sets)
    .values({
      ...data,
      completed: false,
      createdAt: now(),
      updatedAt: now(),
      uuid: uuid(),
    })
    .returning();
}

export async function createDropSets(data: {
  sessionExerciseId: number;
  setNumber: number;
  method?: string;
  drops: Array<{ reps?: number; weight?: number; rir?: number }>;
}): Promise<typeof sets.$inferSelect[]> {
  if (data.drops.length === 0) return [];

  await assertSessionExerciseOwned(data.sessionExerciseId);

  const values = data.drops.map((drop, i) => ({
    sessionExerciseId: data.sessionExerciseId,
    setNumber: data.setNumber,
    reps: drop.reps,
    weight: drop.weight,
    completed: false,
    method: data.method ?? 'dropset',
    dropOrder: i + 1,
    isDropGroup: i === 0,
    rir: drop.rir,
    partialReps: null,
    createdAt: now(),
    updatedAt: now(),
    uuid: uuid(),
  }));

  return db.insert(sets).values(values).returning();
}

export async function updateSet(
  id: number,
  data: {
    reps?: number;
    weight?: number;
    completed?: boolean;
    rir?: number | null;
    method?: string;
    isDropGroup?: boolean;
    partialReps?: number | null;
  }
) {
  return db
    .update(sets)
    .set({ ...data, updatedAt: now() })
    .where(and(eq(sets.id, id), sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId)))
    .returning();
}

export async function deleteSet(id: number) {
  // Tombstone, not delete: the row stays so the deletion can sync, and a
  // tombstone still needs `updated_at` bumped to win conflict resolution.
  return db
    .update(sets)
    .set({ deletedAt: now(), updatedAt: now() })
    .where(and(eq(sets.id, id), sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId)));
}

export async function deleteDropSetGroup(sessionExerciseId: number, setNumber: number) {
  return db
    .update(sets)
    .set({ deletedAt: now(), updatedAt: now() })
    .where(
      and(
        eq(sets.sessionExerciseId, sessionExerciseId),
        eq(sets.setNumber, setNumber),
        sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId)
      )
    );
}

/** Delete all drops in a group and recreate them in one transaction.
 *  Returns the new entries — use this instead of deleteDropSetGroup + createDropSets
 *  to avoid a render gap between the two operations. */
export async function replaceDropSetGroup(data: {
  sessionExerciseId: number;
  setNumber: number;
  method?: string;
  drops: Array<{ reps?: number; weight?: number; rir?: number; completed?: boolean }>;
}): Promise<typeof sets.$inferSelect[]> {
  await assertSessionExerciseOwned(data.sessionExerciseId);
  // The callback MUST stay synchronous, for the same reason as `deleteSession`: the
  // driver runs `begin`, calls the callback, then `commit` without awaiting it, so an
  // `await` would let COMMIT fire at the delete and leave the group destroyed when the
  // replacement insert fails. The delete uses `.run()` and the inserted rows are read
  // back through the returning query's synchronous `.all()`, so the whole callback runs
  // inside the transaction on the shipping driver. The function itself stays `async` on
  // purpose, so callers receive a rejected promise rather than a synchronous throw.
  return db.transaction((tx) => {
    // Tombstone all existing drops in this group (write, not delete, so the
    // removal can sync); the rows stay for the incoming replacements.
    tx.update(sets)
      .set({ deletedAt: now(), updatedAt: now() })
      .where(
        and(
          eq(sets.sessionExerciseId, data.sessionExerciseId),
          eq(sets.setNumber, data.setNumber),
          sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId)
        )
      )
      .run();

    if (data.drops.length === 0) return [];

    // Create fresh drops
    const values = data.drops.map((drop, i) => ({
      sessionExerciseId: data.sessionExerciseId,
      setNumber: data.setNumber,
      reps: drop.reps,
      weight: drop.weight,
      completed: drop.completed ?? false,
      method: data.method ?? 'dropset',
      dropOrder: i + 1,
      isDropGroup: i === 0,
      rir: drop.rir,
      partialReps: null,
      createdAt: now(),
      updatedAt: now(),
      uuid: uuid(),
    }));

    return tx.insert(sets).values(values).returning().all();
  });
}

// ─── Last Session for Routine ──────────────────────────

export async function getLastSessionForRoutine(routineId: number) {
  const lastSession = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.routineId, routineId),
        ownedByCurrentUser(sessions.userId),
        isNull(sessions.deletedAt)
      )
    )
    .orderBy(desc(sessions.completedAt))
    .limit(1);

  if (lastSession.length === 0) return null;

  const sessionExercisesData = await db
    .select({
      id: sessionExercises.id,
      sessionId: sessionExercises.sessionId,
      exerciseId: sessionExercises.exerciseId,
      order: sessionExercises.order,
      restTime: sessionExercises.restTime,
      notes: sessionExercises.notes,
      supersetPairId: sessionExercises.supersetPairId,
      exerciseName: exercises.name,
    })
    .from(sessionExercises)
    // LEFT JOIN: the guard belongs in the ON clause so a slot whose exercise is
    // tombstoned keeps its slot (with a null name) instead of dropping it.
    .leftJoin(
      exercises,
      and(eq(sessionExercises.exerciseId, exercises.id), isNull(exercises.deletedAt))
    )
    .where(
      and(
        eq(sessionExercises.sessionId, lastSession[0].id),
        isNull(sessionExercises.deletedAt)
      )
    )
    .orderBy(asc(sessionExercises.order));

  const seIds = sessionExercisesData.map((se) => se.id);
  let allSets: typeof sets.$inferSelect[] = [];
  if (seIds.length > 0) {
    allSets = await db
      .select()
      .from(sets)
      .where(and(inArray(sets.sessionExerciseId, seIds), isNull(sets.deletedAt)))
      .orderBy(asc(sets.setNumber), asc(sets.dropOrder));
  }

  const setsBySE = new Map<number, typeof allSets>();
  for (const s of allSets) {
    const arr = setsBySE.get(s.sessionExerciseId) ?? [];
    arr.push(s);
    setsBySE.set(s.sessionExerciseId, arr);
  }

  const exercisesWithSets = sessionExercisesData.map((se) => ({
    ...se,
    sets: setsBySE.get(se.id) ?? [],
  }));

  return { ...lastSession[0], exercises: exercisesWithSets };
}

// ─── Last Sets for Exercise (global, any routine) ─────

export async function getLastSetsForExercise(exerciseId: number) {
  // Find the most recent completed sessionExercise for this exercise across ALL sessions
  const lastSE = await db
    .select({ id: sessionExercises.id })
    .from(sessionExercises)
      .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
      .where(
        and(
          eq(sessionExercises.exerciseId, exerciseId),
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt),
          isNull(sessionExercises.deletedAt)
        )
      )
      .orderBy(desc(sessions.completedAt))
      .limit(1);

  if (lastSE.length === 0) return null;

  // Get all sets from that sessionExercise
  const setsData = await db
    .select()
    .from(sets)
    .where(and(eq(sets.sessionExerciseId, lastSE[0].id), isNull(sets.deletedAt)));

  return setsData;
}

/**
 * Batch version: for each exerciseId, returns ALL sets from the most recent
 * session where that exercise appeared, keyed by exerciseId.
 * Exercises with no prior sessions map to null.
 */
export async function getLastSetsPerExercise(
  exerciseIds: number[]
): Promise<Record<number, typeof sets.$inferSelect[] | null>> {
  if (exerciseIds.length === 0) return {};

  // Find the most recent completed sessionExercise per exercise across ALL sessions
  const latestSE = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      seId: sessionExercises.id,
    })
    .from(sessionExercises)
      .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
      .where(
        and(
          inArray(sessionExercises.exerciseId, exerciseIds),
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt),
          isNull(sessionExercises.deletedAt)
        )
      )
      .orderBy(desc(sessions.completedAt));

  // Keep only the first (most recent) per exerciseId
  const seen = new Set<number>();
  const seIds: { exerciseId: number; seId: number }[] = [];
  for (const row of latestSE) {
    if (!seen.has(row.exerciseId)) {
      seen.add(row.exerciseId);
      seIds.push(row);
    }
  }

  if (seIds.length === 0) {
    const empty: Record<number, null> = {};
    for (const id of exerciseIds) empty[id] = null;
    return empty;
  }

  // Fetch all sets for those sessionExercises in one query
  const seIdList = seIds.map((r) => r.seId);
  const allSets = await db
    .select()
    .from(sets)
    .where(and(inArray(sets.sessionExerciseId, seIdList), isNull(sets.deletedAt)));

  // Index by exerciseId
  const setsBySE = new Map<number, typeof allSets>();
  for (const s of allSets) {
    const arr = setsBySE.get(s.sessionExerciseId) ?? [];
    arr.push(s);
    setsBySE.set(s.sessionExerciseId, arr);
  }

  const result: Record<number, typeof sets.$inferSelect[] | null> = {};
  for (const id of exerciseIds) result[id] = null;
  for (const { exerciseId, seId } of seIds) {
    result[exerciseId] = setsBySE.get(seId) ?? null;
  }
  return result;
}

// ─── Progression Rules ─────────────────────────────────

function validateProgressionRule(rule: ProgressionRuleInput): void {
  if (!Number.isFinite(rule.repMin) || rule.repMin < 1) {
    throw new Error('repMin must be at least 1');
  }
  if (!Number.isFinite(rule.repMax) || rule.repMax < rule.repMin) {
    throw new Error('repMax must be greater than or equal to repMin');
  }
  if (!Number.isFinite(rule.increment) || rule.increment <= 0) {
    throw new Error('increment must be greater than 0');
  }
  if (
    rule.deloadAfter !== undefined &&
    (!Number.isFinite(rule.deloadAfter) || rule.deloadAfter < 1)
  ) {
    throw new Error('deloadAfter must be at least 1');
  }
  if (
    rule.deloadPercent !== undefined &&
    (!Number.isFinite(rule.deloadPercent) || rule.deloadPercent < 0)
  ) {
    throw new Error('deloadPercent must not be negative');
  }
}

export async function getProgressionRules() {
  return db
    .select()
    .from(progressionRules)
    .where(
      and(
        ownedByCurrentUser(progressionRules.userId),
        isNull(progressionRules.deletedAt)
      )
    );
}

/**
 * Creates or replaces the active user's rule for one exercise. A previous live
 * rule for the same (user, exercise) is tombstoned first, so at most one live
 * rule exists; `null` tombstones the live rule and writes nothing new.
 */
export async function setProgressionRule(
  exerciseId: number,
  rule: ProgressionRuleInput | null
) {
  if (rule !== null) validateProgressionRule(rule);

  return db.transaction((tx) => {
    const timestamp = now();
    tx.update(progressionRules)
      .set({ deletedAt: timestamp, updatedAt: timestamp })
      .where(
        and(
          eq(progressionRules.exerciseId, exerciseId),
          ownedByCurrentUser(progressionRules.userId),
          isNull(progressionRules.deletedAt)
        )
      )
      .run();

    if (rule === null) return [];

    return tx
      .insert(progressionRules)
      .values({
        userId: getCurrentUserId(),
        exerciseId,
        repMin: rule.repMin,
        repMax: rule.repMax,
        increment: rule.increment,
        deloadAfter: rule.deloadAfter ?? 3,
        deloadPercent: rule.deloadPercent ?? 10,
        createdAt: timestamp,
        uuid: uuid(),
        updatedAt: timestamp,
      })
      .returning()
      .all();
  });
}

/**
 * For each requested exercise, returns up to `sessionsPerExercise` completed
 * sessions (newest-first) as `{ weight, reps }`. Same ownership/completed
 * filters as `getLastSetsPerExercise`, but only completed working sets count
 * (linear method, non-null weight and reps); sessions with no working sets are
 * skipped, and the entry weight is the max working-set weight of that session.
 */
export async function getRecentExerciseSets(
  exerciseIds: number[],
  sessionsPerExercise = 4
): Promise<Record<number, ProgressionHistoryEntry[]>> {
  const result: Record<number, ProgressionHistoryEntry[]> = {};
  for (const id of exerciseIds) result[id] = [];
  if (exerciseIds.length === 0 || sessionsPerExercise <= 0) return result;

  const rows = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      sessionExerciseId: sessionExercises.id,
      setNumber: sets.setNumber,
      reps: sets.reps,
      weight: sets.weight,
    })
    .from(sessionExercises)
    .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
    .innerJoin(sets, eq(sets.sessionExerciseId, sessionExercises.id))
    .where(
      and(
        inArray(sessionExercises.exerciseId, exerciseIds),
        isNotNull(sessions.completedAt),
        ownedByCurrentUser(sessions.userId),
        isNull(sessions.deletedAt),
        isNull(sessionExercises.deletedAt),
        eq(sets.completed, true),
        isNotNull(sets.weight),
        isNotNull(sets.reps),
        or(isNull(sets.method), eq(sets.method, 'linear')),
        isNull(sets.deletedAt)
      )
    )
    .orderBy(desc(sessions.completedAt), desc(sessionExercises.id), asc(sets.setNumber));

  const byExercise = new Map<
    number,
    Array<{ sessionExerciseId: number; weight: number; reps: number[] }>
  >();
  const seen = new Map<number, Map<number, number>>();

  for (const row of rows) {
    const weight = row.weight as number;
    const reps = row.reps as number;
    const entries = byExercise.get(row.exerciseId) ?? [];
    const indexBySe = seen.get(row.exerciseId) ?? new Map<number, number>();
    const existingIndex = indexBySe.get(row.sessionExerciseId);

    if (existingIndex === undefined) {
      indexBySe.set(row.sessionExerciseId, entries.length);
      entries.push({ sessionExerciseId: row.sessionExerciseId, weight, reps: [reps] });
    } else {
      const entry = entries[existingIndex];
      if (weight > entry.weight) entry.weight = weight;
      entry.reps.push(reps);
    }

    byExercise.set(row.exerciseId, entries);
    seen.set(row.exerciseId, indexBySe);
  }

  for (const [exerciseId, entries] of byExercise) {
    result[exerciseId] = entries
      .slice(0, sessionsPerExercise)
      .map(({ weight, reps }) => ({ weight, reps }));
  }

  return result;
}

// ─── Duplicate Session Data ────────────────────────────

export async function duplicateSessionData(
  sourceSessionId: number,
  targetSessionId: number
) {
  await assertSessionOwned(sourceSessionId);
  await assertSessionOwned(targetSessionId);
  // The callback MUST stay synchronous, for the same reason as `deleteSession`: the
  // driver runs `begin`, calls the callback, then `commit` without awaiting it, so an
  // `await` would let COMMIT fire at the first source read and leave an exercise with
  // no sets (or no exercises at all) behind when a later statement fails. Sources are
  // read with `.all()`, the inserted exercise id comes from the returning query's
  // synchronous `.get()`, and the copied sets are written with `.run()`. The loop stays
  // sequential because each iteration depends on the id the previous insert returned.
  // The function itself stays `async` on purpose, so callers receive a rejected
  // promise rather than a synchronous throw when the callback throws.
  return db.transaction((tx) => {
    const sourceExercises = tx
      .select()
      .from(sessionExercises)
      .where(
        and(
          eq(sessionExercises.sessionId, sourceSessionId),
          // A tombstoned slot is one the user removed. Copying it back is how a deleted
          // exercise returns from the dead in the next session — the read below has the
          // same guard, for the same reason, and this pair was the one the identity layer
          // missed. See odd/tasks/session-data-integrity.md.
          isNull(sessionExercises.deletedAt)
        )
      )
      .all();

    for (const se of sourceExercises) {
      const newExercise = tx
        .insert(sessionExercises)
        .values({
          sessionId: targetSessionId,
          exerciseId: se.exerciseId,
          order: se.order,
          notes: se.notes,
          supersetPairId: se.supersetPairId,
          restTime: se.restTime,
          // A copy is a new row: it must never inherit the source uuid, or the
          // two collapse to one row on the remote side.
          createdAt: now(),
          updatedAt: now(),
          uuid: uuid(),
        })
        .returning()
        .get();

      const sourceSets = tx
        .select()
        .from(sets)
        .where(and(eq(sets.sessionExerciseId, se.id), isNull(sets.deletedAt)))
        .all();

      if (sourceSets.length > 0) {
        tx.insert(sets)
          .values(
            sourceSets.map((s) => ({
              sessionExerciseId: newExercise.id,
              setNumber: s.setNumber,
              reps: s.reps,
              weight: s.weight,
              completed: false,
              method: s.method,
              dropOrder: s.dropOrder,
              isDropGroup: s.isDropGroup,
              rir: s.rir,
              createdAt: now(),
              // A copy is a new row: it must never inherit the source uuid, or
              // the two collapse to one row on the remote side.
              updatedAt: now(),
              uuid: uuid(),
            }))
          )
          .run();
      }
    }
  });
}

// ─── Exercise History ──────────────────────────────────

export async function getSetsByExerciseId(exerciseId: number) {
  return db
    .select({
      id: sets.id,
      sessionExerciseId: sets.sessionExerciseId,
      setNumber: sets.setNumber,
      reps: sets.reps,
      weight: sets.weight,
      completed: sets.completed,
      method: sets.method,
      dropOrder: sets.dropOrder,
      isDropGroup: sets.isDropGroup,
      rir: sets.rir,
      createdAt: sets.createdAt,
      sessionId: sessionExercises.sessionId,
      exerciseId: sessionExercises.exerciseId,
    })
    .from(sets)
        .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
        .where(
          and(
            eq(sessionExercises.exerciseId, exerciseId),
            sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt)
          )
        )
        .orderBy(desc(sessionExercises.sessionId), asc(sets.setNumber), asc(sets.dropOrder));
}

// ─── Exercise Stats ────────────────────────────────────

export interface ExerciseStats {
  maxWeight: number | null;
  totalVolume: number;
  totalSessions: number;
  totalSets: number;
}

export async function getExerciseStats(exerciseId: number): Promise<ExerciseStats> {
  const result = await db
    .select({
      maxWeight: sql<number | null>`max(${sets.weight})`,
      totalVolume: sql<number>`coalesce(sum(${sets.reps} * ${sets.weight}), 0)`,
      totalSets: sql<number>`count(${sets.id})`,
      totalSessions: sql<number>`count(distinct ${sessionExercises.sessionId})`,
    })
    .from(sets)
        .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
        .where(
          and(
            eq(sessionExercises.exerciseId, exerciseId),
            eq(sets.completed, true),
            sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt)
          )
        );

  return {
    maxWeight: result[0]?.maxWeight ?? null,
    totalVolume: result[0]?.totalVolume ?? 0,
    totalSessions: result[0]?.totalSessions ?? 0,
    totalSets: result[0]?.totalSets ?? 0,
  };
}

// ─── Last RIR Per Exercise ─────────────────────────────

/**
 * Returns the most recent RIR recorded for each exercise+setNumber combination
 * from the last completed session of the given routine. Used to prefill RIR
 * defaults when starting a new session from a routine.
 */
export async function getLastRirByRoutineExerciseIds(
  routineId: number,
  exerciseIds: number[]
): Promise<Record<number, Record<number, number | null>>> {
  if (exerciseIds.length === 0 || !routineId) return {};

  // Get the last completed session for this routine
  const lastSession = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.routineId, routineId),
        isNotNull(sessions.completedAt),
        ownedByCurrentUser(sessions.userId),
        isNull(sessions.deletedAt)
      )
    )
    .orderBy(desc(sessions.completedAt))
    .limit(1);

  if (lastSession.length === 0) return {};

  const rows = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      setNumber: sets.setNumber,
      rir: sets.rir,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
    .where(
      and(
        eq(sessionExercises.sessionId, lastSession[0].id),
        inArray(sessionExercises.exerciseId, exerciseIds),
        isNotNull(sets.rir),
        isNull(sets.deletedAt),
        isNull(sessionExercises.deletedAt)
      )
    )
    .orderBy(asc(sets.setNumber));

  const result: Record<number, Record<number, number | null>> = {};
  for (const row of rows) {
    if (!result[row.exerciseId]) result[row.exerciseId] = {};
    result[row.exerciseId][row.setNumber] = row.rir;
  }
  return result;
}

// ─── Last Weight Per Exercise ──────────────────────────

/**
 * Returns the most recent weight recorded for each of the given exercises,
 * keyed by exercise id. Used to prefill/refine the "peso previo" shown when
 * building a routine or logging a new set.
 */
export async function getLastWeightByExerciseIds(exerciseIds: number[]): Promise<Record<number, { weight: number; unit: string | null } | null>> {
  if (exerciseIds.length === 0) return {};

  const rows = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      weight: sets.weight,
      unit: exercises.unit,
      createdAt: sets.createdAt,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
    .innerJoin(exercises, eq(sessionExercises.exerciseId, exercises.id))
    .where(and(
      inArray(sessionExercises.exerciseId, exerciseIds),
      isNotNull(sets.weight),
      sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
      isNull(sets.deletedAt),
      isNull(sessionExercises.deletedAt),
      isNull(exercises.deletedAt),
    ))
    .orderBy(desc(sets.createdAt));

  // First row per exercise (ordered by createdAt desc) is the latest one
  const result: Record<number, { weight: number; unit: string | null } | null> = {};
  for (const row of rows) {
    if (!(row.exerciseId in result) && row.weight != null) {
      result[row.exerciseId] = { weight: row.weight, unit: row.unit };
    }
  }
  return result;
}

/**
 * Returns the most recent reps recorded for each of the given exercises, keyed
 * by exercise id. Used by the session "peso previo" placeholders so a missing
 * reps value on the last session's matching set still falls back to the latest
 * reps ever recorded for the exercise.
 */
export async function getLastRepsByExerciseIds(exerciseIds: number[]): Promise<Record<number, { reps: number } | null>> {
  if (exerciseIds.length === 0) return {};

  const rows = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      reps: sets.reps,
      createdAt: sets.createdAt,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
    .where(and(
      inArray(sessionExercises.exerciseId, exerciseIds),
      isNotNull(sets.reps),
      sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
      isNull(sets.deletedAt),
      isNull(sessionExercises.deletedAt),
    ))
    .orderBy(desc(sets.createdAt));

  // First row per exercise (ordered by createdAt desc) is the latest one
  const result: Record<number, { reps: number } | null> = {};
  for (const row of rows) {
    if (!(row.exerciseId in result) && row.reps != null) {
      result[row.exerciseId] = { reps: row.reps };
    }
  }
  return result;
}

/**
 * Returns the most recent notes recorded for each of the given exercises, keyed
 * by exercise id. Used when creating a new session so exercise notes (seat height,
 * pain notes, etc.) persist across sessions and routines.
 */
export async function getLastNotesByExerciseIds(exerciseIds: number[]): Promise<Record<number, string | null>> {
  if (exerciseIds.length === 0) return {};

  const rows = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      notes: sessionExercises.notes,
      createdAt: sessions.startedAt,
    })
    .from(sessionExercises)
    .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
    .where(and(
      inArray(sessionExercises.exerciseId, exerciseIds),
      isNotNull(sessions.completedAt),
      isNotNull(sessionExercises.notes),
      ownedByCurrentUser(sessions.userId),
      isNull(sessions.deletedAt),
      isNull(sessionExercises.deletedAt),
    ))
    .orderBy(desc(sessions.startedAt));

  // First row per exercise (ordered by startedAt desc) is the latest one
  const result: Record<number, string | null> = {};
  for (const row of rows) {
    if (!(row.exerciseId in result)) {
      result[row.exerciseId] = row.notes;
    }
  }
  return result;
}

// ─── Last Workout Per Exercise ────────────────────────

export interface LastWorkoutPerExercise {
  sets: number;
  reps: number | null;
  weight: number | null;
  unit: string | null;
}

/**
 * For each exercise, finds the MOST RECENT session that contains it and returns
 * the visible set count of that session plus the reps/weight of its latest set.
 * Used to show the real last workout in routine previews instead of the target
 * template (3 sets × 10 reps). Exercises never trained map to null.
 */
export async function getLastWorkoutPerExercise(
  exerciseIds: number[]
): Promise<Record<number, LastWorkoutPerExercise | null>> {
  if (exerciseIds.length === 0) return {};

  const rows = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      sessionId: sessionExercises.sessionId,
      sessionStartedAt: sessions.startedAt,
      setNumber: sets.setNumber,
      reps: sets.reps,
      weight: sets.weight,
      unit: exercises.unit,
      method: sets.method,
      isDropGroup: sets.isDropGroup,
      dropOrder: sets.dropOrder,
      createdAt: sets.createdAt,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
    .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
        .innerJoin(exercises, eq(sessionExercises.exerciseId, exercises.id))
        .where(
          and(
            inArray(sessionExercises.exerciseId, exerciseIds),
            ownedByCurrentUser(sessions.userId),
            isNull(sessions.deletedAt),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt),
            isNull(exercises.deletedAt)
          )
        )
        .orderBy(desc(sessions.startedAt), desc(sets.createdAt));

  const result: Record<number, LastWorkoutPerExercise | null> = {};
  for (const id of exerciseIds) {
    result[id] = null;
  }

  const byExercise: Record<number, typeof rows> = {};
  for (const row of rows) {
    (byExercise[row.exerciseId] ??= []).push(row);
  }

  for (const [exerciseIdStr, exerciseRows] of Object.entries(byExercise)) {
    const exerciseId = Number(exerciseIdStr);
    const firstRow = exerciseRows[0];

    // Rows are ordered by startedAt desc then createdAt desc, so all sets of the
    // latest session are contiguous at the start; that block is the last workout.
    const lastSessionRows = exerciseRows.filter(
      (r) => r.sessionId === firstRow.sessionId
    );

    const setsCount = countVisibleSets(
      lastSessionRows.map((r) => ({
        setNumber: r.setNumber,
        method: r.method,
        isDropGroup: r.isDropGroup === true,
        dropOrder: r.dropOrder ?? 0,
      }))
    );

    const reps = firstRow.reps ?? null;
    const weightRow = lastSessionRows.find((r) => r.weight != null);
    result[exerciseId] = {
      sets: setsCount,
      reps,
      weight: weightRow?.weight ?? null,
      unit: weightRow?.unit ?? null,
    };
  }

  return result;
}

// ─── Max Weight Per Exercise ───────────────────────────

/**
 * Returns the all-time max weight recorded for each of the given exercises,
 * keyed by exercise id. Exercises with no recorded weight are absent from the
 * result; callers should treat a missing key as null.
 */
export async function getMaxWeightByExerciseIds(exerciseIds: number[]): Promise<Record<number, number | null>> {
  if (exerciseIds.length === 0) return {};

  const rows = await db
    .select({
      exerciseId: sessionExercises.exerciseId,
      maxWeight: sql<number>`max(${sets.weight})`,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
    .where(and(
      inArray(sessionExercises.exerciseId, exerciseIds),
      isNotNull(sets.weight),
      sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
      isNull(sets.deletedAt),
      isNull(sessionExercises.deletedAt),
    ))
    .groupBy(sessionExercises.exerciseId);

  const result: Record<number, number | null> = {};
  for (const row of rows) {
    result[row.exerciseId] = row.maxWeight ?? null;
  }
  return result;
}

// ─── Exercise Sessions History ─────────────────────────

export interface ExerciseSessionEntry {
  sessionId: number;
  startedAt: Date;
  duration: number | null;
  volume: number;
  setCount: number;
  completedSets: number;
}

export async function getExerciseSessions(exerciseId: number): Promise<ExerciseSessionEntry[]> {
  const results = await db
    .select({
      sessionId: sessions.id,
      startedAt: sessions.startedAt,
      duration: sessions.duration,
      volume: sql<number>`coalesce(sum(case when ${sets.completed} = 1 then ${sets.reps} * ${sets.weight} else 0 end), 0)`,
      setCount: sql<number>`count(${sets.id})`,
      completedSets: sql<number>`sum(case when ${sets.completed} = 1 then 1 else 0 end)`,
    })
    .from(sessions)
    .innerJoin(sessionExercises, eq(sessionExercises.sessionId, sessions.id))
    .innerJoin(sets, eq(sets.sessionExerciseId, sessionExercises.id))
        .where(
          and(
            eq(sessionExercises.exerciseId, exerciseId),
            isNotNull(sessions.completedAt),
            ownedByCurrentUser(sessions.userId),
            isNull(sessions.deletedAt),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt)
          )
        )
        .groupBy(sessions.id)
        .orderBy(desc(sessions.startedAt));

  return results.map((r) => ({
    sessionId: r.sessionId,
    startedAt: r.startedAt,
    duration: r.duration,
    volume: r.volume,
    setCount: r.setCount,
    completedSets: r.completedSets,
  }));
}

// ─── Exercise Progression Data ──────────────────────────

export interface ExerciseProgressionDataPoint {
  sessionId: number;
  date: Date;
  avgWeight: number | null;
  avgReps: number | null;
  avgRir: number | null;
  setCount: number;
}

/**
 * Returns per-session aggregated progression data for a single exercise.
 * Joins sets → sessionExercises → sessions, filters by exerciseId and
 * completed sets, groups by session, and computes AVG(weight), AVG(reps),
 * AVG(rir), COUNT(*). Ordered by session date ascending, limited to 52 rows.
 * Powers the progression bubble chart.
 */
export async function getExerciseProgressionData(
  exerciseId: number
): Promise<ExerciseProgressionDataPoint[]> {
  const rows = await db
    .select({
      sessionId: sessions.id,
      date: sessions.startedAt,
      avgWeight: sql<number | null>`avg(${sets.weight})`,
      avgReps: sql<number | null>`avg(${sets.reps})`,
      avgRir: sql<number | null>`avg(${sets.rir})`,
      setCount: sql<number>`count(*)`,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
    .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
        .where(
          and(
            eq(sessionExercises.exerciseId, exerciseId),
            eq(sets.completed, true),
            ownedByCurrentUser(sessions.userId),
            isNull(sessions.deletedAt),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt)
          )
        )
        .groupBy(sessions.id)
        .orderBy(asc(sessions.startedAt))
        .limit(52);

  return rows.map((row) => ({
    sessionId: row.sessionId,
    date: row.date,
    avgWeight: row.avgWeight ?? null,
    avgReps: row.avgReps ?? null,
    avgRir: row.avgRir ?? null,
    setCount: row.setCount,
  }));
}

// ─── Exercise Personal Records ─────────────────────────

export interface ExercisePRs {
  maxWeight: { value: number; date: Date } | null;
  bestSet: { weight: number; reps: number; volume: number; date: Date } | null;
  maxVolumeSession: { volume: number; date: Date; sessionId: number } | null;
  estimated1RM: number | null;
}

export async function getExercisePRs(exerciseId: number): Promise<ExercisePRs> {
  // Max Weight — heaviest single set (completed only, non-null weight)
  const maxWeightResult = await db
    .select({
      value: sets.weight,
      date: sets.createdAt,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
        .where(
          and(
            eq(sessionExercises.exerciseId, exerciseId),
            eq(sets.completed, true),
            isNotNull(sets.weight),
            sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt)
          )
        )
        .orderBy(desc(sets.weight))
        .limit(1);

  // Best Set — highest volume (weight × reps) in a single set (completed only)
  const bestSetResult = await db
    .select({
      weight: sets.weight,
      reps: sets.reps,
      volume: sql<number>`${sets.weight} * ${sets.reps}`,
      date: sets.createdAt,
    })
    .from(sets)
    .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
        .where(
          and(
            eq(sessionExercises.exerciseId, exerciseId),
            eq(sets.completed, true),
            isNotNull(sets.weight),
            isNotNull(sets.reps),
            sessionExerciseOwnedByCurrentUser(sets.sessionExerciseId),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt)
          )
        )
        .orderBy(desc(sql`${sets.weight} * ${sets.reps}`))
        .limit(1);

  // Max Volume Session — session with highest total volume (completed sets only)
  const maxVolumeSessionResult = await db
    .select({
      volume: sql<number>`coalesce(sum(${sets.reps} * ${sets.weight}), 0)`,
      date: sessions.startedAt,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(sessionExercises, eq(sessionExercises.sessionId, sessions.id))
    .innerJoin(sets, eq(sets.sessionExerciseId, sessionExercises.id))
        .where(
          and(
            eq(sessionExercises.exerciseId, exerciseId),
            eq(sets.completed, true),
            ownedByCurrentUser(sessions.userId),
            isNull(sessions.deletedAt),
            isNull(sets.deletedAt),
            isNull(sessionExercises.deletedAt)
          )
        )
        .groupBy(sessions.id)
        .orderBy(desc(sql`sum(${sets.reps} * ${sets.weight})`))
        .limit(1);

  // Estimated 1RM using Epley formula: weight × (1 + reps/30)
  // Only valid for sets with reps > 1
  const bestFor1RM = bestSetResult[0];
  const estimated1RM = bestFor1RM && bestFor1RM.reps && bestFor1RM.weight
    ? Math.round(bestFor1RM.weight * (1 + bestFor1RM.reps / 30))
    : null;

  return {
    maxWeight: maxWeightResult[0]?.value != null
      ? { value: maxWeightResult[0].value, date: maxWeightResult[0].date }
      : null,
    bestSet: bestSetResult[0]?.weight != null
      ? {
          weight: bestSetResult[0].weight,
          reps: bestSetResult[0].reps ?? 0,
          volume: bestSetResult[0].volume,
          date: bestSetResult[0].date,
        }
      : null,
    maxVolumeSession: maxVolumeSessionResult[0]?.volume != null
      ? {
          volume: maxVolumeSessionResult[0].volume,
          date: maxVolumeSessionResult[0].date,
          sessionId: maxVolumeSessionResult[0].sessionId,
        }
      : null,
    estimated1RM,
  };
}

// ─── Global Stats ──────────────────────────────────────

export interface GlobalStats {
  totalWorkouts: number;
  totalVolume: number;
  totalCompletedSets: number;
  totalTime: number;
  currentStreak: number;
  mostFrequentExercise: string | null;
}

export async function getGlobalStats(): Promise<GlobalStats> {
  // Run independent aggregate queries in parallel
  const [totalWorkoutsResult, totalVolumeResult, totalCompletedSetsResult, totalTimeResult, recentSessionsResult, mostFrequentResult] = await Promise.all([
    // Total workouts (completed sessions only)
    db.select({ count: sql<number>`count(*)` })
      .from(sessions)
      .where(
        and(
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt)
        )
      ),
    // Total volume: sum of reps × weight over COMPLETED sets only
    db.select({ total: sql<number>`coalesce(sum(${sets.reps} * ${sets.weight}), 0)` })
      .from(sets)
      .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
      .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
      .where(
        and(
          eq(sets.completed, true),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt),
          isNull(sets.deletedAt),
          isNull(sessionExercises.deletedAt)
        )
      ),
    // Total completed sets
    db.select({ count: sql<number>`coalesce(count(*), 0)` })
      .from(sets)
      .innerJoin(sessionExercises, eq(sets.sessionExerciseId, sessionExercises.id))
      .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
      .where(
        and(
          eq(sets.completed, true),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt),
          isNull(sets.deletedAt),
          isNull(sessionExercises.deletedAt)
        )
      ),
    // Total time (sum of completed session durations only)
    db.select({ total: sql<number>`coalesce(sum(${sessions.duration}), 0)` })
      .from(sessions)
      .where(
        and(
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt)
        )
      ),
    // Current streak — consecutive days with at least one completed session
    db.select({ startedAt: sessions.startedAt })
      .from(sessions)
      .where(
        and(
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt)
        )
      )
      .orderBy(desc(sessions.startedAt))
      .limit(100),
    // Most frequent exercise — completed sessions only, like every sibling
    // aggregate above: an abandoned or still-active session must not inflate the
    // card.
    db.select({
      name: exercises.name,
      count: sql<number>`count(*)`,
    })
      .from(sessionExercises)
      .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
      .innerJoin(exercises, eq(sessionExercises.exerciseId, exercises.id))
      .where(
        and(
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt),
          isNull(sessionExercises.deletedAt),
          isNull(exercises.deletedAt)
        )
      )
      .groupBy(sessionExercises.exerciseId)
      .orderBy(desc(sql`count(*)`))
      .limit(1),
  ]);

  // Calculate streak from recent sessions
  let streak = 0;
  if (recentSessionsResult.length > 0) {
    const today = now();
    today.setHours(0, 0, 0, 0);
    const sessionDates = recentSessionsResult.map((s) => {
      const d = new Date(s.startedAt);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    });
    const uniqueDates = [...new Set(sessionDates)].sort((a, b) => b - a);

    // Check if today or yesterday has a session (streak can start from today or yesterday)
    const DAY_MS = 24 * 60 * 60 * 1000;
    const latestDate = uniqueDates[0];
    const diffFromToday = today.getTime() - latestDate;

    if (diffFromToday <= DAY_MS) {
      streak = 1;
      for (let i = 1; i < uniqueDates.length; i++) {
        const prevDiff = uniqueDates[i - 1] - uniqueDates[i];
        if (prevDiff === DAY_MS) {
          streak++;
        } else {
          break;
        }
      }
    }
  }

  return {
    totalWorkouts: totalWorkoutsResult[0]?.count ?? 0,
    totalVolume: totalVolumeResult[0]?.total ?? 0,
    totalCompletedSets: totalCompletedSetsResult[0]?.count ?? 0,
    totalTime: totalTimeResult[0]?.total ?? 0,
    currentStreak: streak,
    mostFrequentExercise: mostFrequentResult[0]?.name ?? null,
  };
}

// ─── Weekly Sessions Detail ────────────────────────────

export interface WeeklySessionDetail {
  sessionId: number;
  startedAt: Date;
  duration: number | null;
  exerciseCount: number;
  totalVolume: number;
}

export async function getWeeklySessions(week: string, exerciseId?: number): Promise<WeeklySessionDetail[]> {
  // week format: "2026-29" (YYYY-WW) — matches strftime('%Y-%W')
  // Use SQLite strftime to match the same week format as the charts
  
  if (exerciseId) {
    // Filter to only completed sessions containing this exercise
    return db
      .select({
        sessionId: sessions.id,
        startedAt: sessions.startedAt,
        duration: sessions.duration,
        exerciseCount: sql<number>`count(distinct ${sessionExercises.exerciseId})`,
        totalVolume: sql<number>`coalesce(sum(case when ${sets.completed} = 1 then ${sets.reps} * ${sets.weight} else 0 end), 0)`,
      })
      .from(sessions)
      .innerJoin(sessionExercises, eq(sessionExercises.sessionId, sessions.id))
      .innerJoin(sets, eq(sets.sessionExerciseId, sessionExercises.id))
      .where(
        and(
          eq(sql`strftime('%Y-%W', ${sessions.startedAt}, 'unixepoch')`, week),
          eq(sessionExercises.exerciseId, exerciseId),
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt),
          isNull(sessionExercises.deletedAt),
          isNull(sets.deletedAt)
        )
      )
      .groupBy(sessions.id)
      .orderBy(desc(sessions.startedAt));
  }

  return db
    .select({
      sessionId: sessions.id,
      startedAt: sessions.startedAt,
      duration: sessions.duration,
      exerciseCount: sql<number>`count(distinct ${sessionExercises.exerciseId})`,
      totalVolume: sql<number>`coalesce(sum(case when ${sets.completed} = 1 then ${sets.reps} * ${sets.weight} else 0 end), 0)`,
    })
    .from(sessions)
    // The two LEFT JOINs keep a live session visible even when every slot (or
    // set) under it is tombstoned, so the row's own guard belongs in the join's
    // ON clause: in the WHERE it would turn the join inner and drop the session.
    .leftJoin(
      sessionExercises,
      and(eq(sessionExercises.sessionId, sessions.id), isNull(sessionExercises.deletedAt))
    )
    .leftJoin(
      sets,
      and(eq(sets.sessionExerciseId, sessionExercises.id), isNull(sets.deletedAt))
    )
        .where(and(
          eq(sql`strftime('%Y-%W', ${sessions.startedAt}, 'unixepoch')`, week),
          isNotNull(sessions.completedAt),
          ownedByCurrentUser(sessions.userId),
          isNull(sessions.deletedAt)
        ))
        .groupBy(sessions.id)
        .orderBy(desc(sessions.startedAt));
}

// ─── Body Measurements ─────────────────────────────────

export async function getBodyMeasurements() {
  return db
    .select()
    .from(bodyMeasurements)
    .where(and(ownedByCurrentUser(bodyMeasurements.userId), isNull(bodyMeasurements.deletedAt)))
    .orderBy(desc(bodyMeasurements.date));
}

export async function createBodyMeasurement(data: {
  date: Date;
  weight?: number | null;
  bodyFat?: number | null;
  chest?: number | null;
  waist?: number | null;
  hips?: number | null;
  arms?: number | null;
  thighs?: number | null;
  notes?: string | null;
}) {
  return db
    .insert(bodyMeasurements)
    .values({ ...data, userId: getCurrentUserId(), createdAt: now(), uuid: uuid(), updatedAt: now() })
    .returning();
}

/**
 * Edits an existing measurement. An edit is an UPDATE with a stable `uuid` and a
 * single `updated_at` bump, never a tombstone + re-create, so cross-system
 * identity survives the change. Scoped to the active account, and `uuid` is
 * deliberately not part of the writable set.
 */
export async function updateBodyMeasurement(
  id: number,
  data: {
    date?: Date;
    weight?: number | null;
    bodyFat?: number | null;
    chest?: number | null;
    waist?: number | null;
    hips?: number | null;
    arms?: number | null;
    thighs?: number | null;
    notes?: string | null;
  }
) {
  return db
    .update(bodyMeasurements)
    .set({ ...data, updatedAt: now() })
    .where(and(eq(bodyMeasurements.id, id), ownedByCurrentUser(bodyMeasurements.userId)))
    .returning();
}

export async function deleteBodyMeasurement(id: number) {
  // Tombstone, not delete: the row stays so the removal can sync, and a
  // tombstone still needs `updated_at` bumped to win conflict resolution. The
  // exact ownership WHERE is kept, so the soft delete is never broader than the
  // hard one it replaces.
  return db
    .update(bodyMeasurements)
    .set({ deletedAt: now(), updatedAt: now() })
    .where(and(eq(bodyMeasurements.id, id), ownedByCurrentUser(bodyMeasurements.userId)));
}

// ─── Progress Photos ───────────────────────────────────

export async function getProgressPhotos() {
  return db
    .select()
    .from(progressPhotos)
    .where(and(ownedByCurrentUser(progressPhotos.userId), isNull(progressPhotos.deletedAt)))
    .orderBy(desc(progressPhotos.date));
}

export async function createProgressPhoto(data: {
  date: Date;
  uri: string;
  bodyPart?: string | null;
}) {
  return db
    .insert(progressPhotos)
    .values({
      ...data,
      userId: getCurrentUserId(),
      createdAt: now(),
      uuid: uuid(),
      updatedAt: now(),
    })
    .returning();
}

export async function deleteProgressPhoto(id: number) {
  // Tombstone, not delete: the row stays so the removal can sync, and a
  // tombstone still needs `updated_at` bumped to win conflict resolution. The
  // exact ownership WHERE is kept, so the soft delete is never broader than the
  // hard one it replaces.
  //
  // The local photo file is deliberately NOT unlinked here: `deleteUserLocalData`
  // returns the raw rows' `uri` values and `lib/hooks/useAuth.ts` unlinks them.
  // This write must keep `uri` readable on the tombstoned row so that path still
  // works; the file only stops being the DB row's concern.
  return db
    .update(progressPhotos)
    .set({ deletedAt: now(), updatedAt: now() })
    .where(and(eq(progressPhotos.id, id), ownedByCurrentUser(progressPhotos.userId)));
}

// ─── Legacy backfill ───────────────────────────────────

/**
 * One-time claim of pre-authentication rows. Rows created before user scoping
 * existed have user_id = NULL; the first account to sign in on this device adopts
 * them so a user does not lose sight of its own data.
 *
 * Naturally idempotent: after the first run none of the six owned tables has a
 * NULL user_id left, so a second run updates zero rows. The seeded exercises
 * (original_id NOT NULL) are deliberately left in the shared library with
 * user_id NULL; a pre-scoping custom exercise (original_id NULL) is claimed by the
 * first account, otherwise it would leak to every account and its author could not
 * even delete it.
 */
export async function claimLegacyRows(): Promise<void> {
  const userId = getCurrentUserId();
  if (!userId) return;
  await db
    .update(routineFolders)
    .set({ userId, updatedAt: now() })
    .where(isNull(routineFolders.userId));
  await db.update(routines).set({ userId, updatedAt: now() }).where(isNull(routines.userId));
  await db.update(sessions).set({ userId, updatedAt: now() }).where(isNull(sessions.userId));
  await db
    .update(bodyMeasurements)
    .set({ userId, updatedAt: now() })
    .where(isNull(bodyMeasurements.userId));
  await db
    .update(progressPhotos)
    .set({ userId, updatedAt: now() })
    .where(isNull(progressPhotos.userId));
  await db
    .update(exercises)
    .set({ userId, updatedAt: now() })
    .where(and(isNull(exercises.userId), isNull(exercises.originalId)));
}

/**
 * Permanently removes everything a deleted account owns on this device: all owned
 * rows (children first, so the FK RESTRICT on exercises never blocks cleanup) plus
 * every progress-photo file. Returns the photo URIs so the caller can delete the
 * files. The shared exercise library (user_id NULL) and any other account's rows
 * are left untouched. The active account id must be passed explicitly because the
 * caller wipes while the session is still live.
 */
export async function deleteUserLocalData(userId: string): Promise<string[]> {
  // The URI read stays OUTSIDE the transaction: it is an `await`, and the callback
  // below must run synchronously on the shipping driver. Keeping it here also means
  // the URIs are captured before the rows are erased.
  const ownedPhotos = await db
    .select({ uri: progressPhotos.uri })
    .from(progressPhotos)
    .where(eq(progressPhotos.userId, userId));

  // All nine deletes share one transaction, so a failure partway through cannot
  // leave a half-erased account whose surviving rows belong to a `user_id` no
  // account answers to. The callback MUST stay synchronous, for the same reason as
  // `deleteSession`: the driver's session runs `begin`, calls the callback, then
  // `commit` without awaiting it, so an `async` callback that suspends at its first
  // `await` would commit after the first statement and run the rest in autocommit.
  // `.run()` and the subquery id lists built with `tx.select(...)` keep it
  // synchronous end to end. The deletes stay hard: this is account deletion, not a
  // tombstone, and the children-before-parents order is load-bearing (the FK
  // RESTRICT on `exercises` makes the `exercises` delete last).
  //
  // The function itself stays `async` on purpose: the callback throws synchronously
  // on failure, and callers depend on a rejected promise rather than a synchronous
  // throw. The transaction is `await`ed so a test-only async driver (drizzle's
  // sqlite-proxy) cannot settle the caller before the commit; on the shipping driver
  // `transaction` is synchronous, so this resolves to `undefined` after a commit that
  // already happened.
  await db.transaction((tx) => {
    const ownedSessionIds = tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, userId));
    const ownedSessionExerciseIds = tx
      .select({ id: sessionExercises.id })
      .from(sessionExercises)
      .where(inArray(sessionExercises.sessionId, ownedSessionIds));

    tx.delete(sets).where(inArray(sets.sessionExerciseId, ownedSessionExerciseIds)).run();
    tx.delete(sessionExercises)
      .where(inArray(sessionExercises.sessionId, ownedSessionIds))
      .run();
    tx.delete(sessions).where(eq(sessions.userId, userId)).run();

    const ownedRoutineIds = tx
      .select({ id: routines.id })
      .from(routines)
      .where(eq(routines.userId, userId));
    tx.delete(routineExercises)
      .where(inArray(routineExercises.routineId, ownedRoutineIds))
      .run();
    tx.delete(routines).where(eq(routines.userId, userId)).run();
    tx.delete(routineFolders).where(eq(routineFolders.userId, userId)).run();

    tx.delete(progressionRules).where(eq(progressionRules.userId, userId)).run();
    tx.delete(bodyMeasurements).where(eq(bodyMeasurements.userId, userId)).run();
    tx.delete(progressPhotos).where(eq(progressPhotos.userId, userId)).run();
    tx.delete(exercises).where(eq(exercises.userId, userId)).run();
  });

  return ownedPhotos.map((row) => row.uri);
}
