import { suggest, workingSets } from '../../../lib/progression/engine';
import type { ProgressionRule } from '../../../lib/progression/engine';

const BASE_RULE: ProgressionRule = {
  repMin: 8,
  repMax: 12,
  increment: 2.5,
  deloadAfter: 3,
  deloadPercent: 10,
};

function rule(overrides: Partial<ProgressionRule> = {}): ProgressionRule {
  return { ...BASE_RULE, ...overrides };
}

describe('progression engine — workingSets', () => {
  it('returns the entry reps when the entry carries only working-set reps', () => {
    expect(workingSets({ weight: 100, reps: [8, 8, 7] })).toEqual([8, 8, 7]);
  });

  it('excludes dropset, partial, cluster, incomplete and unweighted raw sets', () => {
    const entry = {
      weight: 100,
      reps: [] as number[],
      sets: [
        { weight: 100, reps: 12, completed: true, method: 'linear' },
        { weight: 100, reps: 11, completed: 1, method: null },
        { weight: 80, reps: 6, completed: true, method: 'dropset' },
        { weight: 100, reps: 13, completed: true, method: 'partial' },
        { weight: 100, reps: 10, completed: true, method: 'cluster' },
        { weight: 100, reps: 12, completed: false, method: 'linear' },
        { weight: null, reps: 12, completed: true, method: 'linear' },
        { weight: 100, reps: null, completed: true, method: 'linear' },
      ],
    };

    expect(workingSets(entry)).toEqual([12, 11]);
  });
});

describe('progression engine — suggest', () => {
  const cases: Array<{
    name: string;
    rule: ProgressionRule;
    history: Array<{ weight: number; reps: number[]; sets?: Array<Record<string, unknown>> }>;
    expected: ReturnType<typeof suggest>;
  }> = [
    {
      name: 'no history returns null',
      rule: BASE_RULE,
      history: [],
      expected: null,
    },
    {
      name: 'entries with no working sets are ignored',
      rule: BASE_RULE,
      history: [
        { weight: 120, reps: [] },
        { weight: 110, reps: [8, 8] },
        { weight: 100, reps: [8, 8] },
      ],
      expected: {
        kind: 'buildReps',
        weight: 110,
        targetReps: 9,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
    },
    {
      name: 'every working set at repMax increases the weight (double progression)',
      rule: BASE_RULE,
      history: [{ weight: 100, reps: [12, 12, 12] }],
      expected: {
        kind: 'increase',
        weight: 102.5,
        targetReps: 8,
        repsMin: 8,
        repsMax: 12,
        reason: 'rangeCompleted',
      },
    },
    {
      name: 'linear rule (repMin === repMax) takes the same increase path',
      rule: rule({ repMin: 5, repMax: 5, increment: 5 }),
      history: [{ weight: 100, reps: [5, 5, 5] }],
      expected: {
        kind: 'increase',
        weight: 105,
        targetReps: 5,
        repsMin: 5,
        repsMax: 5,
        reason: 'rangeCompleted',
      },
    },
    {
      name: 'one missed rep prevents the increase (missed reps never add load)',
      rule: BASE_RULE,
      history: [{ weight: 100, reps: [12, 12, 11] }],
      expected: {
        kind: 'buildReps',
        weight: 100,
        targetReps: 12,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
    },
    {
      name: 'buildReps targets min(repMax, topReps + 1)',
      rule: BASE_RULE,
      history: [{ weight: 100, reps: [10, 9, 8] }],
      expected: {
        kind: 'buildReps',
        weight: 100,
        targetReps: 11,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
    },
    {
      name: 'buildReps never targets above repMax when topReps reached repMax partially',
      rule: rule({ repMin: 5, repMax: 5 }),
      history: [{ weight: 100, reps: [5, 4, 4] }],
      expected: {
        kind: 'buildReps',
        weight: 100,
        targetReps: 5,
        repsMin: 5,
        repsMax: 5,
        reason: 'addReps',
      },
    },
    {
      name: 'three consecutive stalled sessions at the same weight deload',
      rule: BASE_RULE,
      history: [
        { weight: 100, reps: [8, 8, 8] },
        { weight: 100, reps: [8, 8, 8] },
        { weight: 100, reps: [8, 8, 8] },
      ],
      expected: {
        kind: 'deload',
        weight: 90,
        targetReps: 8,
        repsMin: 8,
        repsMax: 12,
        reason: 'stalled',
      },
    },
    {
      name: 'deloadAfter override triggers after two stalled sessions',
      rule: rule({ deloadAfter: 2 }),
      history: [
        { weight: 100, reps: [8, 8] },
        { weight: 100, reps: [8, 8] },
      ],
      expected: {
        kind: 'deload',
        weight: 90,
        targetReps: 8,
        repsMin: 8,
        repsMax: 12,
        reason: 'stalled',
      },
    },
    {
      name: 'a single stalled session under deloadAfter two keeps building',
      rule: rule({ deloadAfter: 2 }),
      history: [{ weight: 100, reps: [8, 8] }],
      expected: {
        kind: 'buildReps',
        weight: 100,
        targetReps: 9,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
    },
    {
      name: 'a progressing session resets the stall run',
      rule: BASE_RULE,
      history: [
        { weight: 100, reps: [9, 9, 9] },
        { weight: 100, reps: [8, 8, 8] },
        { weight: 100, reps: [8, 8, 8] },
        { weight: 100, reps: [8, 8, 8] },
      ],
      expected: {
        kind: 'buildReps',
        weight: 100,
        targetReps: 10,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
    },
    {
      name: 'stalls at a different weight do not deload',
      rule: BASE_RULE,
      history: [
        { weight: 100, reps: [8, 8] },
        { weight: 95, reps: [8, 8] },
        { weight: 95, reps: [8, 8] },
      ],
      expected: {
        kind: 'buildReps',
        weight: 100,
        targetReps: 9,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
    },
    {
      name: 'dropset and partial sets are excluded before deciding to increase',
      rule: BASE_RULE,
      history: [
        {
          weight: 100,
          reps: [] as number[],
          sets: [
            { weight: 100, reps: 12, completed: true, method: 'linear' },
            { weight: 100, reps: 12, completed: true, method: 'linear' },
            { weight: 70, reps: 5, completed: true, method: 'dropset' },
            { weight: 100, reps: 2, completed: true, method: 'partial' },
          ],
        },
      ],
      expected: {
        kind: 'increase',
        weight: 102.5,
        targetReps: 8,
        repsMin: 8,
        repsMax: 12,
        reason: 'rangeCompleted',
      },
    },
    {
      name: 'increase weight rounds to two decimals',
      rule: rule({ increment: 1.234 }),
      history: [{ weight: 10, reps: [12, 12] }],
      expected: {
        kind: 'increase',
        weight: 11.23,
        targetReps: 8,
        repsMin: 8,
        repsMax: 12,
        reason: 'rangeCompleted',
      },
    },
    {
      name: 'buildReps weight rounds to two decimals',
      rule: BASE_RULE,
      history: [{ weight: 20.004, reps: [8] }],
      expected: {
        kind: 'buildReps',
        weight: 20,
        targetReps: 9,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
    },
    {
      name: 'deload weight rounds to the nearest 0.5',
      rule: rule({ deloadPercent: 10 }),
      history: [
        { weight: 97, reps: [8] },
        { weight: 97, reps: [8] },
        { weight: 97, reps: [8] },
      ],
      expected: {
        kind: 'deload',
        weight: 87.5,
        targetReps: 8,
        repsMin: 8,
        repsMax: 12,
        reason: 'stalled',
      },
    },
    {
      name: 'deload weight never goes below zero',
      rule: rule({ deloadPercent: 150 }),
      history: [
        { weight: 10, reps: [8] },
        { weight: 10, reps: [8] },
        { weight: 10, reps: [8] },
      ],
      expected: {
        kind: 'deload',
        weight: 0,
        targetReps: 8,
        repsMin: 8,
        repsMax: 12,
        reason: 'stalled',
      },
    },
  ];

  it.each(cases)('$name', ({ rule: caseRule, history, expected }) => {
    expect(suggest(caseRule, history as any)).toEqual(expected);
  });
});
