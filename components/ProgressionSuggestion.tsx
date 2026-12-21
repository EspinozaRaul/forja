import type { TFunction } from 'i18next';
import type { ProgressionSuggestion } from '../lib/progression/engine';
import type { WeightUnit } from '../lib/utils/weight-unit';
import { formatWeight } from '../lib/utils/weight-unit';

/**
 * Formats one progression suggestion as the muted line shown under an
 * exercise row. Pure so the wording and unit handling are testable without
 * rendering the screen.
 */
export function formatProgressionSuggestion(
  suggestion: ProgressionSuggestion,
  unit: WeightUnit,
  t: TFunction,
): string {
  const weight = formatWeight(suggestion.weight, unit);

  switch (suggestion.kind) {
    case 'increase':
      return t('progression.suggestion.increase', {
        weight,
        repsMin: suggestion.repsMin,
        repsMax: suggestion.repsMax,
      });
    case 'buildReps':
      return t('progression.suggestion.buildReps', {
        weight,
        targetReps: suggestion.targetReps,
      });
    case 'deload':
      return t('progression.suggestion.deload', {
        weight,
        repsMin: suggestion.repsMin,
        repsMax: suggestion.repsMax,
      });
  }
}
