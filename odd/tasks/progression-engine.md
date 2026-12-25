# progression-engine

**Status**: IMPLEMENTED — all five units (engine + data + hooks + UI) are in the
branch `feat/progression-engine` from `main` @ `076b33d`.

**Why it exists.** The roadmap's next big feature (guide §10 step 2): the app records
what you lifted but never answers *«¿cuánto levanto hoy?»*. The owner chose to start here
(2026-12-19: "con lo que tú quieras").

Reference only — openGym's rules (`docs/reference/opengym-guide.md`, matrix row "Motor de
progresión"): double progression through a visible rep range, linear, triple, time; missed reps never
add load, stalls trigger a deload; each target explains why it is that number.

## Scope v1

- One rule per exercise: `repMin`, `repMax`, `increment`, `deloadAfter` (default 3),
  `deloadPercent` (default 10). Linear is the `repMin == repMax` case.
- Suggestion from the last completed sessions of that exercise (across routines, the same source
  `getLastSetsPerExercise` already uses).
- UI: routine detail shows the suggestion ("Próximo: 12.5 kg × 8–12") on exercises with a rule;
  a small modal configures it. Off by default — nothing changes for users without a rule.

## Specs

- **S1 — One rule per exercise, per user.** New table `progression_rules`:
  `id` PK, `user_id`, `exercise_id` FK, `rep_min` NOT NULL, `rep_max` NOT NULL, `increment` REAL
  NOT NULL, `deload_after` INTEGER default 3, `deload_percent` INTEGER default 10, `created_at`,
  `uuid`, `updated_at`, `deleted_at`. One live rule per (user, exercise) enforced by the query
  (upsert by exercise, tombstone on delete). `repMin >= 1`, `repMax >= repMin`, `increment > 0`.
  Migration `drizzle-kit` alongside the existing ones.
- **S2 — Pure engine** `lib/progression/engine.ts` (no db, no React):
  - `workingSets(entry)`: a session entry is `{ weight, reps[] }`; only completed `linear` sets with
    both `weight` and `reps` count (dropsets/partials/clusters excluded for v1).
  - `suggest(rule, history)` where `history` is newest-first entries; entries without working sets
    are ignored; `null` when there is no usable entry.
  - Output `{ kind, weight, targetReps, repsMin, repsMax, reason }` (all numbers rounded to 2
    decimals):
    - `increase`: every working set of the newest session reached `repMax` → `weight + increment`,
      target range `repMin..repMax`, `reason: 'rangeCompleted'`.
    - `deload`: the last `deloadAfter` sessions (newest-first, same weight) all had the same top reps
      and never reached `repMax` → weight `× (1 - deloadPercent/100)` rounded to the nearest 0.5
      (never below 0), target `repMin`, `reason: 'stalled'`.
    - `buildReps`: otherwise → same weight, `targetReps = min(repMax, topReps + 1)`,
      `reason: 'addReps'`.
  - Missed reps never add load is implied: `increase` requires EVERY working set at `repMax`.
- **S3 — Data access** (`lib/db/queries.ts`): `getProgressionRules()` → rules for the active user;
  `setProgressionRule(exerciseId, rule | null)` (upsert; `null` tombstones the rule);
  `getRecentExerciseSets(exerciseIds, sessionsPerExercise = 4)` → per exercise, newest-first
  completed-session entries `{ weight, reps[] }` (same ownership/completed filters as
  `getLastSetsPerExercise`, but last N sessions, one weight per session = the working-set weight).
- **S4 — Hooks** (`lib/hooks/useProgression.ts`): `useProgressionRules()`,
  `useSetProgressionRule()`, `useProgressionSuggestions(exerciseIds)` (joins rules + history +
  `suggest`, returns a map `exerciseId → suggestion | null`). Invalidations follow the repo pattern.
- **S5 — UI in routine detail** (`app/routine/[id].tsx`): each exercise row with a rule shows one
  extra muted line with the suggestion (translated, unit-aware via the existing weight unit
  helpers: e.g. «Próximo: 12.5 kg × 8–12» / «Seguí con 40 kg · apuntá a 10» / «Deload: bajá a 36 kg»).
  A small «Progresión» action opens a modal with: off / on, `repMin`, `repMax`, `increment`,
  `deloadAfter`; saving writes the rule and invalidates. Accessibility labels and roles on every
  control (the a11y guard).
- **S6 — i18n**: all new strings in `lib/i18n/es.json` and `lib/i18n/en.json`; no literals.
- **S7 — Tests**: engine table-driven cases (no history → null; all sets at repMax → increase;
  one set short → buildReps; 3 stalled → deload; missed reps never increase; dropset/partial
  excluded; rounding). DB tests for the queries (ownership, tombstone, one live rule per exercise).
  UI test for the suggestion line/modal if the existing patterns allow it.

## Tasks

- **T1** — migration + schema `progression_rules` (+ `drizzle.config`/manifest expectations).
- **T2** — `lib/progression/engine.ts` + tests (S2, S7 engine half).
- **T3** — queries + tests (S1, S3, S7 db half).
- **T4** — hooks (S4).
- **T5** — routine detail suggestion line + modal + i18n + metrics (S5, S6).

## Log

### L1 — the goal (2026-12-19)

> con lo que tú quieras, lo que sea mejor comenzar

### L2 — host (T5 UI, i18n, tests, metrics)

- `components/ProgressionSuggestion.tsx` — pure `formatProgressionSuggestion(suggestion, unit, t)`:
  translated, unit-aware `increase` / `buildReps` / `deload` lines.
- `components/ProgressionRuleModal.tsx` — bounded modal card (`MODAL.MAX_HEIGHT`),
  single `ScrollView` body (`MODAL.MAX_BODY_HEIGHT` + `flexShrink: 1`) with actions
  outside it, sibling backdrop, `onRequestClose` wired. Toggle on/off; integer reps
  ≥ 1 with `repMax ≥ repMin`; decimal increment > 0 (comma tolerated); integer
  `deloadAfter` ≥ 1. Off saves `null`; editing preserves `deloadPercent`.
- `app/routine/[id].tsx` — each exercise row renders one muted suggestion line when
  a suggestion exists (rule + history), and always offers the «Progresión» action
  (even without a rule) to open the modal.
- `lib/i18n/es.json` / `lib/i18n/en.json` — new `progression.*` block (19 keys each).
- `docs/ui-standard.md` — metrics block re-measured: `modals 19`, `buttonCallsites 29`,
  `pressables 179`, `bareTouchableOpacityTags 130`, `radiusLg 38`,
  `accessibilityLabelSites 127`, `catalogueKeysEs/En 722`.
- RED observed: `__tests__/components/progression-ui.test.tsx` failed to resolve
  `components/ProgressionSuggestion` before implementation. GREEN: 10/10 focused
  tests passing. `npx tsc --noEmit` exit 0; full jest green (see final report).

### L3 — data/engine unit (T1–T4)

- `progression_rules` table (`lib/db/schema.ts`) + DDL + `SCHEMA_MANIFEST`/`schema-migrations`
  + `lib/db/migrations/0005_add_progression_rules.sql` (snapshot + journal).
- `lib/progression/engine.ts`: `suggest(rule, history)` — `increase` only when every working set
  reached `repMax`, `deload` after `deloadAfter` stalled sessions at the same weight/top reps
  (weight × (1 − deloadPercent/100), rounded to 0.5), otherwise `buildReps` to
  `min(repMax, topReps + 1)`. Working sets: completed, linear, weight + reps.
- `lib/db/queries.ts`: `getProgressionRules`, `setProgressionRule` (upsert/tombstone, one live
  rule per exercise), `getRecentExerciseSets` (last 4 completed sessions, newest-first), rule
  cleanup in `deleteUserLocalData`.
- `lib/hooks/useProgression.ts`: `useProgressionRules`, `useSetProgressionRule`,
  `useProgressionSuggestions`.
- Tests: 19 engine, 8 db, 4 hooks. Gate at that point: 94 suites / 776 tests.
- Final gate: 95 suites / 786 tests, `tsc` 0.

## Follow-up (S8) — 2026-12-25

Owner tested code 33: found «Progresión» and saved a rule, but asked *«en la pantalla no se
refleja… no entiendo dónde se refleja en la parte que anoto mi rutina normal»*. v1 only draws the
line in the routine detail and only when history exists, so:

- **S8a** — `app/session/[id].tsx`: each exercise block shows the same translated suggestion line
  (`formatProgressionSuggestion`) when a rule + suggestion exist for that exercise (same
  `useProgressionRules` + `useProgressionSuggestions` the routine detail uses).
- **S8b** — `app/routine/[id].tsx`: when a rule exists for the exercise but the suggestion is
  `null` (no completed working sets yet), show a muted hint instead of nothing: «Progresión activa ·
  marcá una serie completada para ver el próximo objetivo» / EN equivalent (new `progression.*` key).
- Tests: component tests for both; i18n both languages; metrics counts re-measured.
+
+### L4 — host (S8)
+
+- `app/session/[id].tsx` — calls `useProgressionRules()` + `useProgressionSuggestions(sessionExerciseIds)`
+  above the loading guard; each standalone exercise card gets its suggestion only when a rule exists
+  and the suggestion map value is non-null (read-only, no modal). `SupersetBlock` pairs are unchanged.
+- `components/session/SessionExerciseItem.tsx` — optional `progressionSuggestion` prop renders
+  `formatProgressionSuggestion(suggestion, unit, t)` as a muted `fontSizes.sm` line directly under
+  the exercise-name row, above notes/sets; unit is the item's existing
+  `resolveUnit(exercise?.unit, settings.weightUnit)`. "Anterior" placeholders and set logging untouched.
+- `app/routine/[id].tsx` — the row's suggestion cell now renders `progression.noHistoryHint` when a
+  rule exists for the exercise and the suggestion is `null`; no rule → nothing, as before.
+- `lib/i18n/es.json` / `lib/i18n/en.json` — new `progression.noHistoryHint` (es «Progresión activa ·
+  marcá una serie completada para ver el próximo objetivo», en «Progression on · mark a completed set
+  to see the next target»); both catalogues 723 keys.
+- `docs/ui-standard.md` — metrics re-measured: `catalogueKeysEs/En 723`; every other count unchanged
+  (`modals 19`, `buttonCallsites 29`, `pressables 179`, `bareTouchableOpacityTags 130`, `radiusLg 38`,
+  `accessibilityLabelSites 127`).
+- Tests: 2 new routine-detail hint cases in `__tests__/components/progression-ui.test.tsx`; new
+  `__tests__/components/session-progression-line.test.tsx` (3 cases, session screen with real
+  `SessionExerciseItem`); the two existing session-screen suites now stub `useProgression` in their
+  hook mocks.
+- RED observed: the hint case failed (`getAllByText('progression.noHistoryHint')` found nothing) and
+  the two session-line positive cases failed (`findByText('Próximo: 12.5 kg × 8–12')` timed out) before
+  the implementation. GREEN: progression-ui 12/12, session-progression-line 3/3. Full gate:
+  96 suites / 791 tests / 0 failed, `npx tsc --noEmit` exit 0.
