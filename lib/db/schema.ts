import { sqliteTable, text, integer, real, index } from 'drizzle-orm/sqlite-core';
import { DEFAULT_TARGET_SETS, DEFAULT_TARGET_REPS, DEFAULT_REST_SECONDS } from '../constants/routine-defaults';

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  color: text('color').notNull(),
  icon: text('icon').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const exercises = sqliteTable('exercises', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id'), // Supabase auth.uid() — NULL for the shared seed library
  name: text('name').notNull(),
  nameEs: text('name_es'), // Spanish translation of exercise name
  categoryId: integer('category_id').references(() => categories.id),
  description: text('description'),
  descriptionEs: text('description_es'), // Spanish translation of description
  // New fields from exercises-dataset
  equipment: text('equipment'),
  targetMuscle: text('target_muscle'),
  muscleGroup: text('muscle_group'),
  bodyPart: text('body_part'), // Dataset category: chest, back, shoulders, etc.
  secondaryMuscles: text('secondary_muscles'), // JSON array
  instructionsEs: text('instructions_es'),
  imageUrl: text('image_url'),
  gifUrl: text('gif_url'),
  originalId: text('original_id'), // ID from dataset for tracking
  unit: text('unit').default('kg'), // kg or lbs per exercise
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
}, (exercises) => ({
  // NOT unique on purpose. The seeded dataset contains 6 (category, name) pairs twice —
  // "lever chest press", "barbell seated calf raise", "push-up (on stability ball)" and
  // three more — with different ids, and the runtime DDL (lib/db/ddl.ts) has always
  // created this as a plain index. A UNIQUE index here would reject the exercise import
  // and take the Supabase migration down with it, so it must stay a plain index.
  nameCategoryIdx: index('name_category_idx').on(exercises.name, exercises.categoryId),
}));

export const routineFolders = sqliteTable('routine_folders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id'), // Supabase auth.uid() — nullable for local SQLite migration
  name: text('name').notNull(),
  description: text('description'),
  color: text('color').default('#00F5A0'),
  icon: text('icon').default('📁'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
});

export const routines = sqliteTable('routines', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id'), // Supabase auth.uid() — nullable for local SQLite migration
  name: text('name').notNull(),
  description: text('description'),
  categoryId: integer('category_id').references(() => categories.id),
  folderId: integer('folder_id').references(() => routineFolders.id, { onDelete: 'set null' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
});

export const routineExercises = sqliteTable('routine_exercises', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  routineId: integer('routine_id')
    .references(() => routines.id, { onDelete: 'cascade' })
    .notNull(),
  exerciseId: integer('exercise_id')
    .references(() => exercises.id, { onDelete: 'restrict' })
    .notNull(),
  order: integer('order').notNull(),
  targetSets: integer('target_sets').default(DEFAULT_TARGET_SETS),
  targetReps: integer('target_reps').default(DEFAULT_TARGET_REPS),
  createdAt: integer('created_at', { mode: 'timestamp' }), // backfilled in U2b
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
});

export const sessions = sqliteTable('sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id'), // Supabase auth.uid() — nullable for local SQLite migration
  routineId: integer('routine_id').references(() => routines.id, { onDelete: 'set null' }),
  startedAt: integer('started_at', { mode: 'timestamp' }).notNull(),
  completedAt: integer('completed_at', { mode: 'timestamp' }),
  duration: integer('duration'),
  notes: text('notes'),
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
});

export const sessionExercises = sqliteTable('session_exercises', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sessionId: integer('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  exerciseId: integer('exercise_id')
    .references(() => exercises.id, { onDelete: 'restrict' })
    .notNull(),
  order: integer('order').notNull(),
  restTime: integer('rest_time').default(DEFAULT_REST_SECONDS), // seconds, per-exercise rest duration
  notes: text('notes'),
  noteType: text('note_type'), // 'rendimiento' | 'ajuste' | null
  supersetPairId: integer('superset_pair_id'), // shared pair id; both exercises of a super set get the same value
  createdAt: integer('created_at', { mode: 'timestamp' }), // backfilled in U2b
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
}, (table) => ({
  sessionIdx: index('se_session_idx').on(table.sessionId),
  exerciseIdx: index('se_exercise_idx').on(table.exerciseId),
}));

export const sets = sqliteTable('sets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sessionExerciseId: integer('session_exercise_id')
    .references(() => sessionExercises.id, { onDelete: 'cascade' })
    .notNull(),
  setNumber: integer('set_number').notNull(),
  reps: integer('reps'),
  weight: real('weight'),
  completed: integer('completed', { mode: 'boolean' }).default(false).notNull(),
  // Drop set support
  method: text('method').default('linear'), // SetMethod: 'linear', 'dropset', 'rest_pause', 'cluster', 'superset', 'partial', 'pyramid_up', 'pyramid_down'
  dropOrder: integer('drop_order').default(0), // order within a drop set group (0 = not a drop)
  isDropGroup: integer('is_drop_group', { mode: 'boolean' }).default(false), // true if this set STARTS a drop set
  rir: integer('rir'), // Reps In Reserve: 0 = to failure, 1 = one rep left, etc.
  partialReps: integer('partial_reps'), // Partial reps for 'partial' method (C+P format)
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
}, (table) => ({
  sessionExerciseIdx: index('sets_session_exercise_idx').on(table.sessionExerciseId),
}));

export const bodyMeasurements = sqliteTable('body_measurements', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id'), // Supabase auth.uid() — nullable for local SQLite migration
  date: integer('date', { mode: 'timestamp' }).notNull(),
  weight: real('weight'),           // kg
  bodyFat: real('body_fat'),        // percentage
  chest: real('chest'),             // cm
  waist: real('waist'),             // cm
  hips: real('hips'),               // cm
  arms: real('arms'),               // cm (per arm)
  thighs: real('thighs'),           // cm (per thigh)
  notes: text('notes'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
});

export const progressPhotos = sqliteTable('progress_photos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id'), // Supabase auth.uid() — nullable for local SQLite migration
  date: integer('date', { mode: 'timestamp' }).notNull(),
  uri: text('uri').notNull(),       // local file URI
  bodyPart: text('body_part'),      // optional: 'front', 'back', 'side', etc.
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  uuid: text('uuid'), // cross-system identity, backfilled in U2b
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
});

export const progressionRules = sqliteTable('progression_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id'),
  exerciseId: integer('exercise_id')
    .references(() => exercises.id, { onDelete: 'cascade' })
    .notNull(),
  repMin: integer('rep_min').notNull(),
  repMax: integer('rep_max').notNull(),
  increment: real('increment').notNull(),
  deloadAfter: integer('deload_after').default(3),
  deloadPercent: integer('deload_percent').default(10),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  uuid: text('uuid'), // cross-system identity
  updatedAt: integer('updated_at', { mode: 'timestamp' }), // unix seconds
  deletedAt: integer('deleted_at', { mode: 'timestamp' }), // tombstone, unix seconds
});
