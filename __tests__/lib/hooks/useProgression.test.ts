jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn(() => ({ data: undefined, isLoading: false, error: null })),
  useMutation: jest.fn((options) => options),
  useQueryClient: jest.fn(() => ({ invalidateQueries: jest.fn() })),
}));

jest.mock('../../../lib/hooks/useCurrentUser', () => ({
  useCurrentUserId: jest.fn(),
}));

jest.mock('../../../lib/db/queries', () => ({
  getProgressionRules: jest.fn(),
  setProgressionRule: jest.fn(),
  getRecentExerciseSets: jest.fn(),
}));

import { renderHook } from '@testing-library/react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCurrentUserId } from '../../../lib/hooks/useCurrentUser';
import {
  getProgressionRules,
  setProgressionRule,
  getRecentExerciseSets,
} from '../../../lib/db/queries';
import {
  useProgressionRules,
  useSetProgressionRule,
  useProgressionSuggestions,
} from '../../../lib/hooks/useProgression';

type QueryOptions = {
  queryKey: unknown[];
  enabled?: boolean;
  queryFn: () => Promise<unknown>;
};

const queryMock = useQuery as unknown as jest.Mock;
const mutationMock = useMutation as unknown as jest.Mock;
const queryClientMock = useQueryClient as unknown as jest.Mock;
const userIdMock = useCurrentUserId as unknown as jest.Mock;
const invalidateQueries = jest.fn();

function latestQueryOptions(): QueryOptions {
  const calls = queryMock.mock.calls;
  return calls[calls.length - 1][0] as QueryOptions;
}

describe('progression hooks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    queryClientMock.mockReturnValue({ invalidateQueries });
  });

  it('scopes useProgressionRules to the active user', async () => {
    userIdMock.mockReturnValue('user-a');
    await renderHook(() => useProgressionRules());
    const options = latestQueryOptions();
    expect(options.queryKey[options.queryKey.length - 1]).toBe('user-a');
    expect(options.enabled).toBe(true);

    userIdMock.mockReturnValue(null);
    await renderHook(() => useProgressionRules());
    const anon = latestQueryOptions();
    expect(anon.queryKey[anon.queryKey.length - 1]).toBeNull();
    expect(anon.enabled).toBe(false);
  });

  it('useSetProgressionRule writes the rule and invalidates progression queries', async () => {
    userIdMock.mockReturnValue('user-a');
    const rule = {
      repMin: 8,
      repMax: 12,
      increment: 2.5,
      deloadAfter: 3,
      deloadPercent: 10,
    };
    (setProgressionRule as jest.Mock).mockResolvedValue([]);

    await renderHook(() => useSetProgressionRule());
    const options = mutationMock.mock.calls[mutationMock.mock.calls.length - 1][0];

    await options.mutationFn({ exerciseId: 1, rule });
    expect(setProgressionRule).toHaveBeenCalledWith(1, rule);

    options.onSuccess();
    const invalidatedKeys = invalidateQueries.mock.calls.map((call) => call[0].queryKey);
    expect(invalidatedKeys).toContainEqual(['progressionRules']);
    expect(invalidatedKeys).toContainEqual(['progressionSuggestions']);
  });

  it('joins rules and recent sets into a suggestion map keyed by exercise id', async () => {
    userIdMock.mockReturnValue('user-a');
    (getProgressionRules as jest.Mock).mockResolvedValue([
      {
        exerciseId: 1,
        repMin: 8,
        repMax: 12,
        increment: 2.5,
        deloadAfter: 3,
        deloadPercent: 10,
      },
      {
        exerciseId: 3,
        repMin: 5,
        repMax: 5,
        increment: 5,
        deloadAfter: 3,
        deloadPercent: 10,
      },
    ]);
    (getRecentExerciseSets as jest.Mock).mockResolvedValue({
      1: [{ weight: 100, reps: [8, 8, 8] }],
      3: [],
    });

    await renderHook(() => useProgressionSuggestions([3, 1, 2]));
    const options = latestQueryOptions();

    expect(options.queryKey[options.queryKey.length - 1]).toBe('user-a');
    expect(options.enabled).toBe(true);
    expect(await options.queryFn()).toEqual({
      1: {
        kind: 'buildReps',
        weight: 100,
        targetReps: 9,
        repsMin: 8,
        repsMax: 12,
        reason: 'addReps',
      },
      2: null,
      3: null,
    });
    expect(getRecentExerciseSets).toHaveBeenCalledWith([3, 1, 2]);
  });

  it('disables useProgressionSuggestions without exercises or a user', async () => {
    userIdMock.mockReturnValue('user-a');
    await renderHook(() => useProgressionSuggestions([]));
    expect(latestQueryOptions().enabled).toBe(false);

    userIdMock.mockReturnValue(null);
    await renderHook(() => useProgressionSuggestions([1]));
    expect(latestQueryOptions().enabled).toBe(false);
  });
});
