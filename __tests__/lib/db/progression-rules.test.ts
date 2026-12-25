/* eslint-disable @typescript-eslint/no-explicit-any */
import { CREATE_TABLES_SQL } from '../../../lib/db/ddl';

jest.mock('expo-crypto', () => {
  let counter = 0;
  return {
    randomUUID: () => {
      counter += 1;
      return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
    },
  };
});

jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');

  const isRowReturning = (sql: string) =>
    /^\s*(select|pragma|with)\b/i.test(sql) || /\breturning\b/i.test(sql);

  const client = {
    execSync: (sql: string) => {
      sqlite.exec(sql);
    },
    prepareSync(sql: string) {
      const statement = sqlite.prepare(sql);
      return {
        executeSync(params: unknown[] = []) {
          if (isRowReturning(sql)) {
            statement.setReturnArrays(true);
            const rows = statement.all(...params);
            return {
              changes: 0,
              lastInsertRowId: 0,
              getAllSync: () => rows,
              getFirstSync: () => rows[0],
            };
          }
          const info = statement.run(...params);
          return {
            changes: info.changes,
            lastInsertRowId: info.lastInsertRowId,
            getAllSync: () => [],
            getFirstSync: () => undefined,
          };
        },
        executeForRawResultSync(params: unknown[] = []) {
          statement.setReturnArrays(true);
          const rows = statement.all(...params);
          return { getAllSync: () => rows, getFirstSync: () => rows[0] };
        },
      };
    },
  };

  return {
    __esModule: true,
    openDatabaseSync: () => client,
    __sqlite: sqlite,
  };
});

import * as queries from '../../../lib/db/queries';
import { setCurrentUserId } from '../../../lib/db/user-scope';

const sqlite: any = require('expo-sqlite').__sqlite;

const OWNER = 'user-a';
const OTHER = 'user-b';

const RULE = {
  repMin: 8,
  repMax: 12,
  increment: 2.5,
  deloadAfter: 3,
  deloadPercent: 10,
};

interface SeededSet {
  setNumber: number;
  reps?: number | null;
  weight?: number | null;
  completed?: boolean;
  method?: string | null;
  deletedAt?: number | null;
}

interface SeededSession {
  userId: string;
  exerciseId: number;
  completedAt: number | null;
  sets: SeededSet[];
  deletedAt?: number | null;
  sessionExerciseDeletedAt?: number | null;
}

let nextId = 1;

function seedSession(session: SeededSession): void {
  const sessionId = nextId++;
  const info = sqlite
    .prepare(
      'INSERT INTO sessions (user_id, started_at, completed_at, deleted_at) VALUES (?, ?, ?, ?)'
    )
    .run(
      session.userId,
      session.completedAt ?? 100,
      session.completedAt,
      session.deletedAt ?? null
    );
  const sid = Number(info.lastInsertRowid);
  const seInfo = sqlite
    .prepare(
      'INSERT INTO session_exercises (session_id, exercise_id, "order", deleted_at) VALUES (?, ?, 0, ?)'
    )
    .run(sid, session.exerciseId, session.sessionExerciseDeletedAt ?? null);
  const seId = Number(seInfo.lastInsertRowid);

  for (const set of session.sets) {
    sqlite
      .prepare(
        'INSERT INTO sets (session_exercise_id, set_number, reps, weight, completed, method, deleted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        seId,
        set.setNumber,
        set.reps === undefined ? 8 : set.reps,
        set.weight === undefined ? 100 : set.weight,
        set.completed === false ? 0 : 1,
        set.method === undefined ? 'linear' : set.method,
        set.deletedAt ?? null,
        1000 + sessionId
      );
  }
}

function liveRuleCount(userId: string, exerciseId: number): number {
  return sqlite
    .prepare(
      'SELECT COUNT(*) AS c FROM progression_rules WHERE user_id = ? AND exercise_id = ? AND deleted_at IS NULL'
    )
    .get(userId, exerciseId).c;
}

function totalRuleCount(userId: string, exerciseId: number): number {
  return sqlite
    .prepare(
      'SELECT COUNT(*) AS c FROM progression_rules WHERE user_id = ? AND exercise_id = ?'
    )
    .get(userId, exerciseId).c;
}

describe('progression rules and recent sets queries', () => {
  beforeAll(() => {
    sqlite.exec(CREATE_TABLES_SQL);
  });

  beforeEach(() => {
    sqlite.exec(
      'DELETE FROM progression_rules; DELETE FROM sets; DELETE FROM session_exercises;' +
        'DELETE FROM sessions; DELETE FROM routine_exercises; DELETE FROM routines;' +
        'DELETE FROM routine_folders; DELETE FROM body_measurements; DELETE FROM progress_photos;' +
        'DELETE FROM exercises; DELETE FROM categories;'
    );
    sqlite.exec(
      "INSERT INTO exercises (id, name, created_at) VALUES (1, 'Bench press', 0), (2, 'Squat', 0);"
    );
    nextId = 1;
    setCurrentUserId(OWNER);
  });

  // ─── setProgressionRule / getProgressionRules ───────

  it('returns only the active user’s live rules and keeps other users isolated', async () => {
    await queries.setProgressionRule(1, RULE);
    await queries.setProgressionRule(2, { ...RULE, repMin: 5, repMax: 5 });

    expect(await queries.getProgressionRules()).toHaveLength(2);

    setCurrentUserId(OTHER);
    expect(await queries.getProgressionRules()).toEqual([]);
    await queries.setProgressionRule(1, { ...RULE, increment: 5 });
    const otherRules = await queries.getProgressionRules();
    expect(otherRules).toHaveLength(1);
    expect(otherRules[0].exerciseId).toBe(1);
    expect(otherRules[0].increment).toBe(5);

    setCurrentUserId(OWNER);
    const ownerRules = await queries.getProgressionRules();
    expect(ownerRules).toHaveLength(2);
    expect(ownerRules.find((r) => r.exerciseId === 1)?.increment).toBe(2.5);
  });

  it('tombsones the rule when set to null and leaves the row in place', async () => {
    await queries.setProgressionRule(1, RULE);
    await queries.setProgressionRule(1, null);

    expect(await queries.getProgressionRules()).toEqual([]);
    expect(liveRuleCount(OWNER, 1)).toBe(0);
    expect(totalRuleCount(OWNER, 1)).toBe(1);

    const row = sqlite
      .prepare("SELECT deleted_at, updated_at FROM progression_rules WHERE user_id = ? AND exercise_id = 1")
      .get(OWNER);
    expect(row.deleted_at).not.toBeNull();
    expect(row.updated_at).not.toBeNull();
  });

  it('upserts by keeping exactly one live row per (user, exercise)', async () => {
    await queries.setProgressionRule(1, RULE);
    const [first] = await queries.getProgressionRules();

    await queries.setProgressionRule(1, { ...RULE, repMin: 6, repMax: 10, increment: 5 });

    const rules = await queries.getProgressionRules();
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ exerciseId: 1, repMin: 6, repMax: 10, increment: 5 });
    expect(rules[0].uuid).not.toBe(first.uuid);
    expect(liveRuleCount(OWNER, 1)).toBe(1);
    expect(totalRuleCount(OWNER, 1)).toBe(2);

    const tombstoned = sqlite
      .prepare(
        'SELECT COUNT(*) AS c FROM progression_rules WHERE user_id = ? AND exercise_id = 1 AND deleted_at IS NOT NULL'
      )
      .get(OWNER).c;
    expect(tombstoned).toBe(1);
  });

  it('applies deload defaults and validates rule bounds before writing', async () => {
    await queries.setProgressionRule(1, { repMin: 8, repMax: 12, increment: 2.5 });
    const [rule] = await queries.getProgressionRules();
    expect(rule.deloadAfter).toBe(3);
    expect(rule.deloadPercent).toBe(10);
    expect(rule.uuid).toEqual(expect.any(String));

    await expect(
      queries.setProgressionRule(1, { ...RULE, repMin: 0 })
    ).rejects.toThrow();
    await expect(
      queries.setProgressionRule(1, { ...RULE, repMin: 10, repMax: 8 })
    ).rejects.toThrow();
    await expect(
      queries.setProgressionRule(1, { ...RULE, increment: 0 })
    ).rejects.toThrow();

    // Rejected writes left the stored rule untouched.
    expect(totalRuleCount(OWNER, 1)).toBe(1);
    expect((await queries.getProgressionRules())[0]).toMatchObject({ repMin: 8, repMax: 12 });
  });

  // ─── getRecentExerciseSets ──────────────────────────

  it('returns newest-first session entries with reps and the session max weight', async () => {
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 1000,
      sets: [
        { setNumber: 1, reps: 8, weight: 100 },
        { setNumber: 2, reps: 7, weight: 105 },
      ],
    });
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 3000,
      sets: [
        { setNumber: 1, reps: 10, weight: 90 },
        { setNumber: 2, reps: 10, weight: 90 },
      ],
    });
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 2000,
      sets: [{ setNumber: 1, reps: 9, weight: 95 }],
    });

    const result = await queries.getRecentExerciseSets([1]);

    expect(result[1]).toEqual([
      { weight: 90, reps: [10, 10] },
      { weight: 95, reps: [9] },
      { weight: 105, reps: [8, 7] },
    ]);
  });

  it('excludes non-working sets, incomplete sessions and tombstoned rows; skips empty sessions', async () => {
    // Newest completed session has zero working sets: skipped completely.
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 5000,
      sets: [
        { setNumber: 1, reps: 8, weight: 100, completed: false },
        { setNumber: 2, reps: 5, weight: 70, method: 'dropset' },
        { setNumber: 3, reps: 8, weight: 100, method: 'partial' },
        { setNumber: 4, reps: 8, weight: null },
        { setNumber: 5, reps: null, weight: 100 },
      ],
    });
    // Active session (not completed) and tombstoned session/slot.
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: null,
      sets: [{ setNumber: 1, reps: 8, weight: 200 }],
    });
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 6000,
      deletedAt: 7000,
      sets: [{ setNumber: 1, reps: 8, weight: 200 }],
    });
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 4500,
      sessionExerciseDeletedAt: 7000,
      sets: [{ setNumber: 1, reps: 8, weight: 200 }],
    });
    // Valid session with noise: linear + null method count, dropset/partial/deleted do not.
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 4000,
      sets: [
        { setNumber: 1, reps: 12, weight: 100, method: 'linear' },
        { setNumber: 2, reps: 11, weight: 95, method: null },
        { setNumber: 3, reps: 6, weight: 130, method: 'dropset' },
        { setNumber: 4, reps: 3, weight: 100, method: 'partial' },
        { setNumber: 5, reps: 12, weight: 120, deletedAt: 123 },
      ],
    });
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 3000,
      sets: [{ setNumber: 1, reps: 9, weight: 90 }],
    });
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 2000,
      sets: [{ setNumber: 1, reps: 8, weight: 85 }],
    });
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 1000,
      sets: [{ setNumber: 1, reps: 8, weight: 80 }],
    });

    const result = await queries.getRecentExerciseSets([1], 4);

    expect(result[1]).toEqual([
      { weight: 100, reps: [12, 11] },
      { weight: 90, reps: [9] },
      { weight: 85, reps: [8] },
      { weight: 80, reps: [8] },
    ]);
  });

  it('respects sessionsPerExercise as a newest-first limit', async () => {
    for (let i = 1; i <= 5; i++) {
      seedSession({
        userId: OWNER,
        exerciseId: 1,
        completedAt: i * 1000,
        sets: [{ setNumber: 1, reps: 8, weight: 50 + i }],
      });
    }

    const defaulted = await queries.getRecentExerciseSets([1]);
    expect(defaulted[1].map((entry) => entry.weight)).toEqual([55, 54, 53, 52]);

    const limited = await queries.getRecentExerciseSets([1], 2);
    expect(limited[1].map((entry) => entry.weight)).toEqual([55, 54]);
  });

  it('scopes recent sets to the active user and returns empty arrays for missing exercises', async () => {
    seedSession({
      userId: OWNER,
      exerciseId: 1,
      completedAt: 1000,
      sets: [{ setNumber: 1, reps: 8, weight: 100 }],
    });
    seedSession({
      userId: OTHER,
      exerciseId: 1,
      completedAt: 2000,
      sets: [{ setNumber: 1, reps: 8, weight: 200 }],
    });
    seedSession({
      userId: OTHER,
      exerciseId: 2,
      completedAt: 2000,
      sets: [{ setNumber: 1, reps: 8, weight: 150 }],
    });

    expect(await queries.getRecentExerciseSets([1, 2])).toEqual({
      1: [{ weight: 100, reps: [8] }],
      2: [],
    });
    expect(await queries.getRecentExerciseSets([])).toEqual({});

    setCurrentUserId(null);
    expect(await queries.getRecentExerciseSets([1])).toEqual({ 1: [] });
  });
});
