/* eslint-disable @typescript-eslint/no-explicit-any */
import { CREATE_TABLES_SQL } from '../../../lib/db/ddl';

// S1–S5 — `duplicateRoutine` copies a saved routine and its ordered exercises
// into fresh rows. The harness mirrors `duplicate-session-tombstones.test.ts`:
// only the native `expo-sqlite` module boundary is faked over a real
// `node:sqlite` database, so the real `drizzle-orm/expo-sqlite` driver and the
// real `lib/db` layer run unmodified.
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
  const hooks: { onStatement: ((sql: string) => void) | null } = { onStatement: null };

  const isRowReturning = (sql: string) =>
    /^\s*(select|pragma|with)\b/i.test(sql) || /\breturning\b/i.test(sql);

  const client = {
    execSync: (sql: string) => {
      hooks.onStatement?.(sql);
      sqlite.exec(sql);
    },
    prepareSync(sql: string) {
      const statement = sqlite.prepare(sql);
      return {
        executeSync(params: unknown[] = []) {
          hooks.onStatement?.(sql);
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
          hooks.onStatement?.(sql);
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
    __hooks: hooks,
  };
});

import * as queries from '../../../lib/db/queries';
import { setCurrentUserId } from '../../../lib/db/user-scope';

const mockedSqlite = require('expo-sqlite') as {
  __sqlite: any;
  __hooks: { onStatement: ((sql: string) => void) | null };
};

const sqlite: any = mockedSqlite.__sqlite;

const OWNER = 'user-a';
const OTHER = 'user-b';
const SOURCE_ROUTINE = 100;
const SOURCE_RE_1 = 1000;
const SOURCE_RE_2 = 1001;
const SOURCE_RE_TOMBSTONED = 1002;
/** A stale timestamp so a fresh `nowSeconds()` value is unambiguous. */
const STALE = 1;

interface RoutineRow {
  id: number;
  user_id: string;
  name: string;
  description: string | null;
  category_id: number | null;
  folder_id: number | null;
  created_at: number;
  updated_at: number | null;
  uuid: string | null;
  deleted_at: number | null;
}

function routineRow(id: number): RoutineRow | undefined {
  return sqlite.prepare('SELECT * FROM routines WHERE id = ?').get(id) as RoutineRow | undefined;
}

function exerciseRows(routineId: number): Array<{
  id: number;
  routine_id: number;
  exercise_id: number;
  order: number;
  target_sets: number;
  target_reps: number;
  created_at: number;
  updated_at: number | null;
  uuid: string | null;
  deleted_at: number | null;
}> {
  return sqlite
    .prepare('SELECT * FROM routine_exercises WHERE routine_id = ? ORDER BY "order"')
    .all(routineId) as any;
}

function seedSource(): void {
  sqlite.exec(
    "INSERT INTO categories (id, name, color, icon, created_at) VALUES (1, 'Strength', '#fff', 'x', 0);"
  );
  sqlite
    .prepare(
      'INSERT INTO routine_folders (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(10, OWNER, 'Push', STALE, STALE);
  sqlite.exec("INSERT INTO exercises (id, name, created_at) VALUES (1, 'Bench press', 0);");
  sqlite.exec("INSERT INTO exercises (id, name, created_at) VALUES (2, 'Row', 0);");

  sqlite
    .prepare(
      'INSERT INTO routines (id, user_id, name, description, category_id, folder_id,' +
        ' created_at, uuid, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)'
    )
    .run(
      SOURCE_ROUTINE,
      OWNER,
      'Push day',
      'Chest and triceps',
      1,
      10,
      STALE,
      'source-routine-uuid',
      STALE
    );

  const insertRe = sqlite.prepare(
    'INSERT INTO routine_exercises (id, routine_id, exercise_id, "order", target_sets,' +
      ' target_reps, created_at, uuid, updated_at, deleted_at)' +
      ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertRe.run(SOURCE_RE_1, SOURCE_ROUTINE, 1, 1, 4, 8, STALE, 'source-re-uuid-1', STALE, null);
  insertRe.run(SOURCE_RE_2, SOURCE_ROUTINE, 2, 2, 5, 12, STALE, 'source-re-uuid-2', STALE, null);
  insertRe.run(
    SOURCE_RE_TOMBSTONED,
    SOURCE_ROUTINE,
    2,
    3,
    3,
    10,
    STALE,
    'source-re-uuid-3',
    STALE,
    123
  );
}

describe('duplicateRoutine', () => {
  beforeAll(() => {
    sqlite.exec(CREATE_TABLES_SQL);
  });

  beforeEach(() => {
    mockedSqlite.__hooks.onStatement = null;
    sqlite.exec(
      'DELETE FROM routine_exercises; DELETE FROM routines; DELETE FROM routine_folders;' +
        'DELETE FROM exercises; DELETE FROM categories;'
    );
    seedSource();
    setCurrentUserId(OWNER);
  });

  afterEach(() => {
    mockedSqlite.__hooks.onStatement = null;
  });

  it('copies the routine fields and its exercises in order with the same targets (S1)', async () => {
    const newId = await queries.duplicateRoutine(SOURCE_ROUTINE);

    expect(newId).not.toBeNull();
    expect(newId).not.toBe(SOURCE_ROUTINE);

    const copy = routineRow(newId as number);
    expect(copy).toMatchObject({
      user_id: OWNER,
      name: 'Push day',
      description: 'Chest and triceps',
      category_id: 1,
      folder_id: 10,
      deleted_at: null,
    });

    // The tombstoned child is not resurrected; live ones keep their order and targets.
    const rows = exerciseRows(newId as number);
    expect(rows.map((r) => [r.exercise_id, r.order, r.target_sets, r.target_reps])).toEqual([
      [1, 1, 4, 8],
      [2, 2, 5, 12],
    ]);
    expect(rows.every((r) => r.deleted_at === null)).toBe(true);
  });

  it('uses the provided name when given, leaving the source untouched', async () => {
    const newId = await queries.duplicateRoutine(SOURCE_ROUTINE, 'Push day (copia)');

    expect(routineRow(newId as number)?.name).toBe('Push day (copia)');
    expect(routineRow(SOURCE_ROUTINE)?.name).toBe('Push day');
  });

  it('mints fresh id, uuid and timestamps for every copied row (S3)', async () => {
    const newId = await queries.duplicateRoutine(SOURCE_ROUTINE);
    const copy = routineRow(newId as number);
    const source = routineRow(SOURCE_ROUTINE);

    expect(copy?.id).not.toBe(source?.id);
    expect(copy?.uuid).not.toBeNull();
    expect(copy?.uuid).not.toBe(source?.uuid);
    expect(copy?.created_at).not.toBe(STALE);
    expect(copy?.updated_at).not.toBe(STALE);
    expect(copy?.updated_at).not.toBeNull();
    expect(copy?.created_at).toBe(copy?.updated_at);

    const sourceExercises = exerciseRows(SOURCE_ROUTINE).filter(
      (r) => r.id !== SOURCE_RE_TOMBSTONED
    );
    const copiedExercises = exerciseRows(newId as number);
    const sourceIds = new Set(sourceExercises.map((r) => r.id));
    const sourceUuids = new Set(sourceExercises.map((r) => r.uuid));

    for (const row of copiedExercises) {
      expect(sourceIds.has(row.id)).toBe(false);
      expect(row.uuid).not.toBeNull();
      expect(sourceUuids.has(row.uuid)).toBe(false);
      expect(row.created_at).not.toBe(STALE);
      expect(row.updated_at).not.toBe(STALE);
      expect(row.updated_at).not.toBeNull();
      expect(row.created_at).toBe(row.updated_at);
    }
    // Every copied uuid is distinct from every other copied uuid.
    expect(new Set(copiedExercises.map((r) => r.uuid)).size).toBe(copiedExercises.length);
  });

  it('the copy is independent: editing or deleting it never touches the source (S2)', async () => {
    const newId = (await queries.duplicateRoutine(SOURCE_ROUTINE)) as number;

    await queries.updateRoutine(newId, { name: 'Edited copy' });
    expect(routineRow(SOURCE_ROUTINE)?.name).toBe('Push day');
    expect(routineRow(SOURCE_ROUTINE)?.deleted_at).toBeNull();

    await queries.deleteRoutine(newId);
    expect(routineRow(newId)?.deleted_at).not.toBeNull();
    expect(routineRow(SOURCE_ROUTINE)?.deleted_at).toBeNull();
    expect(routineRow(SOURCE_ROUTINE)?.name).toBe('Push day');
    expect(routineRow(SOURCE_ROUTINE)?.updated_at).toBe(STALE);

    const stillLive = exerciseRows(SOURCE_ROUTINE).filter((r) => r.deleted_at === null);
    expect(stillLive.map((r) => r.id)).toEqual([SOURCE_RE_1, SOURCE_RE_2]);
    expect(stillLive.every((r) => r.updated_at === STALE)).toBe(true);
  });

  it('returns null and inserts nothing when the source is tombstoned (S4)', async () => {
    sqlite.prepare('UPDATE routines SET deleted_at = ?, updated_at = ? WHERE id = ?').run(
      123,
      123,
      SOURCE_ROUTINE
    );
    const beforeRoutines = sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c as number;
    const beforeExercises = sqlite
      .prepare('SELECT COUNT(*) AS c FROM routine_exercises')
      .get().c as number;

    await expect(queries.duplicateRoutine(SOURCE_ROUTINE)).resolves.toBeNull();

    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c).toBe(beforeRoutines);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM routine_exercises').get().c).toBe(
      beforeExercises
    );
  });

  it('returns null and inserts nothing when the source is missing (S4)', async () => {
    const beforeRoutines = sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c as number;

    await expect(queries.duplicateRoutine(99999)).resolves.toBeNull();

    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c).toBe(beforeRoutines);
    expect(
      sqlite.prepare('SELECT COUNT(*) AS c FROM routine_exercises WHERE routine_id = 99999').get().c
    ).toBe(0);
  });

  it('returns null and inserts nothing for another account’s routine', async () => {
    setCurrentUserId(OTHER);
    const beforeRoutines = sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c as number;

    await expect(queries.duplicateRoutine(SOURCE_ROUTINE)).resolves.toBeNull();

    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c).toBe(beforeRoutines);
  });

  it('rolls back the routine insert when a routine_exercises insert fails (S5)', async () => {
    const beforeRoutines = sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c as number;
    const beforeExercises = sqlite
      .prepare('SELECT COUNT(*) AS c FROM routine_exercises')
      .get().c as number;
    const pattern = /^\s*insert\s+into\s+["`]?routine_exercises["`]?\b/i;
    mockedSqlite.__hooks.onStatement = (sql: string) => {
      if (pattern.test(sql.trim())) {
        throw new Error('injected routine_exercises insert failure');
      }
    };

    await expect(queries.duplicateRoutine(SOURCE_ROUTINE)).rejects.toThrow(
      'injected routine_exercises insert failure'
    );

    // Without one transaction the routine row would already be committed.
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM routines').get().c).toBe(beforeRoutines);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM routine_exercises').get().c).toBe(
      beforeExercises
    );
  });
});
