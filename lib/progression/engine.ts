// Pure progression engine — no database, no React.
//
// Double progression through a visible rep range: build reps inside the range,
// add load once every working set reaches the top, and deload after a run of
// stalled sessions. A linear rule (`repMin === repMax`) is the same code path.

export type ProgressionKind = 'increase' | 'deload' | 'buildReps';
export type ProgressionReason = 'rangeCompleted' | 'stalled' | 'addReps';

export interface ProgressionRule {
  repMin: number;
  repMax: number;
  increment: number;
  deloadAfter: number;
  deloadPercent: number;
}

export interface ProgressionRuleInput {
  repMin: number;
  repMax: number;
  increment: number;
  deloadAfter?: number;
  deloadPercent?: number;
}

/** A raw set-shaped row, used only when an entry carries one. */
export interface ProgressionSet {
  weight?: number | null;
  reps?: number | null;
  completed?: boolean | number | null;
  method?: string | null;
}

/**
 * One completed session's progression input. `reps` already holds the session's
 * working-set reps when coming from `getRecentExerciseSets`; `sets`, when
 * present, lets the engine apply the working-set filter itself.
 */
export interface ProgressionHistoryEntry {
  weight: number;
  reps: number[];
  sets?: ProgressionSet[];
}

export interface ProgressionSuggestion {
  kind: ProgressionKind;
  weight: number;
  targetReps: number;
  repsMin: number;
  repsMax: number;
  reason: ProgressionReason;
}

/**
 * The reps that count for progression in one session: only completed linear
 * sets with both a weight and reps. Dropsets, partials, clusters and incomplete
 * sets are excluded for v1.
 */
export function workingSets(entry: ProgressionHistoryEntry): number[] {
  if (entry.sets !== undefined) {
    return entry.sets
      .filter((set) => {
        const completed = set.completed === true || set.completed === 1;
        const method = set.method ?? 'linear';
        return (
          completed &&
          method === 'linear' &&
          typeof set.weight === 'number' &&
          Number.isFinite(set.weight) &&
          typeof set.reps === 'number' &&
          Number.isFinite(set.reps) &&
          set.reps > 0
        );
      })
      .map((set) => set.reps as number);
  }

  return entry.reps.filter((reps) => Number.isFinite(reps) && reps > 0);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundToHalf(value: number): number {
  return round2(Math.max(0, Math.round(value * 2) / 2));
}

/**
 * Suggests the next weight and rep target for one exercise. `history` is
 * newest-first; entries without working sets are ignored.
 */
export function suggest(
  rule: ProgressionRule,
  history: ProgressionHistoryEntry[]
): ProgressionSuggestion | null {
  const sessions: Array<{
    entry: ProgressionHistoryEntry;
    working: number[];
    topReps: number;
  }> = [];

  for (const entry of history) {
    const working = workingSets(entry);
    if (working.length === 0) continue;
    sessions.push({ entry, working, topReps: Math.max(...working) });
  }

  if (sessions.length === 0) return null;

  const repsMin = rule.repMin;
  const repsMax = rule.repMax;
  const newest = sessions[0];

  // Increase only when EVERY working set of the newest session reached repMax:
  // a missed rep never adds load.
  if (newest.working.every((reps) => reps >= repsMax)) {
    return {
      kind: 'increase',
      weight: round2(newest.entry.weight + rule.increment),
      targetReps: repsMin,
      repsMin,
      repsMax,
      reason: 'rangeCompleted',
    };
  }

  // Deload after `deloadAfter` consecutive sessions at the same weight with the
  // same top reps that never reached repMax.
  const stallWindow = sessions.slice(0, rule.deloadAfter);
  if (
    rule.deloadAfter >= 1 &&
    stallWindow.length === rule.deloadAfter &&
    newest.topReps < repsMax &&
    stallWindow.every(
      (session) =>
        session.entry.weight === newest.entry.weight &&
        session.topReps === newest.topReps &&
        session.topReps < repsMax
    )
  ) {
    return {
      kind: 'deload',
      weight: roundToHalf(newest.entry.weight * (1 - rule.deloadPercent / 100)),
      targetReps: repsMin,
      repsMin,
      repsMax,
      reason: 'stalled',
    };
  }

  const targetReps = Math.min(repsMax, newest.topReps + 1);
  return {
    kind: 'buildReps',
    weight: round2(newest.entry.weight),
    targetReps,
    repsMin,
    repsMax,
    reason: 'addReps',
  };
}
