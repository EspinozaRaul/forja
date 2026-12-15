# duplicate-routine

**Status**: IN PROGRESS — spec written, delegated. Branch `feat/duplicate-routine` from `main`.

**Why it exists.** The owner edits an existing routine for a variation and today has to rebuild it
exercise by exercise. Quoted (2026-12-15): *"quisiera poder copiar rutinas, es decir de las que yo
tengo ya hecha poder copiarla o duplicarla y adaptar… volver a montar todo ejercicio por ejercicio
es mejor duplicarla y ahí modifico los cambios menores que pueda tener"*.

## Specs

- **S1 — One action duplicates a routine.** From a saved routine: a new `routines` row with the same
  `description`, `category_id` and `folder_id`, and a name derived from the original; every
  `routine_exercises` row copied in the same `order` with the same `target_sets` and `target_reps`.
- **S2 — The copy is independent.** Editing or deleting the copy never touches the original, and
  the other way round.
- **S3 — Fresh identity per row.** Every copied row gets a new autoincrement `id`, a new `uuid`
  (never the source's), and fresh `created_at` / `updated_at` from `nowSeconds()`.
- **S4 — A tombstoned source cannot be duplicated.** Read the source with the `isNull(deletedAt)`
  guard, exactly like `duplicateSessionData`; return `null` when it is gone.
- **S5 — Sync transaction.** One `db.transaction((tx) => { … })` with a strictly synchronous
  callback — no `await` inside — the shape the driver needs.
- **S6 — Reachable from the routine screen.** A "Duplicar" action in `app/routine/[id].tsx`
  `ScreenHeader.right` beside Edit and Delete; on success go to the new routine.
- **S7 — Bilingual.** New strings in `lib/i18n/es.json` and `lib/i18n/en.json`; no literal Spanish
  or English text in components.

## Tasks

- **T1** — `duplicateRoutine(routineId: number): Promise<number | null>` in `lib/db/queries.ts`,
  after `deleteRoutine` (~`:380`), following `duplicateSessionData` (`:1464`): tombstone guard, one
  synchronous transaction, new uuid + timestamps per row, return the new routine id.
- **T2** — `useDuplicateRoutine` in `lib/hooks/useRoutines.ts`, invalidating the routines queries.
- **T3** — the header action in `app/routine/[id].tsx` (haptics, `router.push` to the copy).
- **T4** — i18n keys + the db test suite (`__tests__/lib/db/duplicate-routine.test.ts`).

## Log

### L1 — the request (2026-12-15)

> quisiera poder copiar rutinas, es decir de las que yo tengo ya hecha poder copiarla o duplicarla y
> adaptar, por si acaso, pues hay situaciones en las que por lo menos cambio, la rutina y volver a
> montar todo ejercicio por ejercicio es mejor duplicarla y ahí modifico los cambios menores que
> pueda tener.
