// Single source of truth for routine/session target defaults.
export const DEFAULT_TARGET_SETS = 3;
export const DEFAULT_TARGET_REPS = 10;
export const DEFAULT_REST_SECONDS = 60;

/** Human-readable "N sets × R reps" label (translated) using the given targets (or defaults). */
export function formatSetsRepsLabel(
  sets: number | null | undefined,
  reps: number | null | undefined,
  t: (key: string, options?: { count: number }) => string,
): string {
  const setCount = t('exercises.setCount', { count: sets ?? DEFAULT_TARGET_SETS });
  const repCount = t('exercises.repCount', { count: reps ?? DEFAULT_TARGET_REPS });
  return `${setCount} × ${repCount}`;
}