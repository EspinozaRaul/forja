import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getProgressionRules,
  setProgressionRule,
  getRecentExerciseSets,
} from '../db/queries';
import { suggest } from '../progression/engine';
import type { ProgressionRule, ProgressionRuleInput, ProgressionSuggestion } from '../progression/engine';
import { mutationErrorHandler } from '../utils/mutation-error';
import { useCurrentUserId } from './useCurrentUser';

const PROGRESSION_RULES_KEY = ['progressionRules'];
const PROGRESSION_SUGGESTIONS_KEY = ['progressionSuggestions'];

export function useProgressionRules() {
  const userId = useCurrentUserId();
  return useQuery({
    queryKey: [...PROGRESSION_RULES_KEY, userId],
    queryFn: getProgressionRules,
    enabled: !!userId,
  });
}

export function useSetProgressionRule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ exerciseId, rule }: { exerciseId: number; rule: ProgressionRuleInput | null }) =>
      setProgressionRule(exerciseId, rule),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PROGRESSION_RULES_KEY });
      queryClient.invalidateQueries({ queryKey: PROGRESSION_SUGGESTIONS_KEY });
    },
    onError: mutationErrorHandler('Error al guardar la regla de progresión'),
  });
}

export function useProgressionSuggestions(exerciseIds: number[]) {
  const userId = useCurrentUserId();
  return useQuery<Record<number, ProgressionSuggestion | null>>({
    queryKey: [...PROGRESSION_SUGGESTIONS_KEY, [...exerciseIds].sort((a, b) => a - b), userId],
    queryFn: async () => {
      const [rules, history] = await Promise.all([
        getProgressionRules(),
        getRecentExerciseSets(exerciseIds),
      ]);

      const ruleByExercise = new Map<number, ProgressionRule>();
      for (const row of rules) {
        if (!ruleByExercise.has(row.exerciseId)) {
          ruleByExercise.set(row.exerciseId, {
            repMin: row.repMin,
            repMax: row.repMax,
            increment: row.increment,
            deloadAfter: row.deloadAfter ?? 3,
            deloadPercent: row.deloadPercent ?? 10,
          });
        }
      }

      const result: Record<number, ProgressionSuggestion | null> = {};
      for (const exerciseId of exerciseIds) {
        const rule = ruleByExercise.get(exerciseId);
        result[exerciseId] = rule ? suggest(rule, history[exerciseId] ?? []) : null;
      }
      return result;
    },
    enabled: exerciseIds.length > 0 && !!userId,
  });
}
