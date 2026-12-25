import React from 'react';
import { render, screen, configure } from '@testing-library/react-native';
import i18n from '../../lib/i18n';
import type { ProgressionSuggestion as Suggestion } from '../../lib/progression/engine';

/**
 * S8a — the progression suggestion line on the session screen. The owner saved
 * a rule and could not see it anywhere while logging sets; each exercise card
 * in the session now shows the same translated line the routine detail does,
 * read-only. The superset block and the "Anterior" placeholders are untouched.
 */

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(20000);

beforeAll(async () => {
  await i18n.changeLanguage('es');
});

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockUseProgressionRules = jest.fn();
const mockUseProgressionSuggestions = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '1' }),
  useRouter: () => ({ push: mockPush, back: mockBack }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-keyboard-controller', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Passthrough = ({ children, ...props }: { children?: unknown }) =>
    React.createElement(View, props, children);
  return {
    KeyboardAwareScrollView: Passthrough,
    KeyboardStickyView: Passthrough,
    useKeyboardState: (selector: (state: { isVisible: boolean }) => unknown) =>
      selector({ isVisible: false }),
  };
});

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    LinearTransition: { duration: () => ({}) },
  };
});

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    invalidateQueries: jest.fn(),
    setQueryData: jest.fn(),
  }),
}));

jest.mock('../../components/ExercisePicker', () => ({
  ExercisePicker: () => null,
}));

jest.mock('../../lib/utils/haptics', () => ({
  haptics: {
    press: jest.fn(async () => {}),
    complete: jest.fn(async () => {}),
    heavy: jest.fn(async () => {}),
    error: jest.fn(async () => {}),
    warning: jest.fn(async () => {}),
    success: jest.fn(async () => {}),
    medium: jest.fn(async () => {}),
    light: jest.fn(async () => {}),
    selection: jest.fn(async () => {}),
  },
}));

jest.mock('../../lib/utils/settings', () => ({
  useSettings: () => ({ data: { weightUnit: 'kg' } }),
  getSettings: jest.fn(async () => ({ weightUnit: 'kg', language: 'es' })),
  setSettings: jest.fn(async () => ({ weightUnit: 'kg', language: 'es' })),
}));

jest.mock('../../lib/hooks/useConfirmDialog', () => ({
  useConfirmDialog: () => ({
    dialog: { visible: false, title: '', onConfirm: () => {} },
    showAlert: jest.fn(),
    showConfirm: jest.fn(),
  }),
}));

jest.mock('../../lib/db/queries', () => ({
  deleteSuperSetMembers: jest.fn(async () => {}),
}));

jest.mock('../../lib/hooks/useCurrentUser', () => ({
  useCurrentUserId: () => 'user-1',
}));

const noopMutation = () => ({
  mutateAsync: jest.fn(async () => ({})),
  isPending: false,
  isError: false,
});

const SESSION_EXERCISES = [
  { id: 101, sessionId: 1, exerciseId: 1, order: 1, supersetPairId: null, restTime: null, notes: null, noteType: null },
  { id: 102, sessionId: 1, exerciseId: 2, order: 2, supersetPairId: null, restTime: null, notes: null, noteType: null },
];

const EXERCISES = [
  { id: 1, name: 'bench press', unit: 'kg' },
  { id: 2, name: 'squat', unit: 'kg' },
];

jest.mock('../../lib/hooks/useSessions', () => ({
  useSession: () => ({
    data: [{ id: 1, routineId: null, startedAt: Date.now(), name: null }],
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useSessionExercises: () => ({
    data: SESSION_EXERCISES,
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useSessionExercisesWithSets: () => ({
    data: [],
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useCompleteSession: noopMutation,
  useDeleteSession: noopMutation,
  useAddExerciseToSession: noopMutation,
  useUpdateSessionExerciseOrder: noopMutation,
  useReplaceSessionExercise: noopMutation,
  useCreateSuperSetPair: noopMutation,
  useUnlinkSuperSet: noopMutation,
  useDeleteSessionExercise: noopMutation,
  useLastSessionForRoutine: () => ({ data: null }),
  useLastSetsPerExercise: () => ({ data: {} }),
  useUpdateExerciseRestTime: noopMutation,
  useUpdateSessionExerciseNotes: noopMutation,
}));

jest.mock('../../lib/hooks/useExercises', () => ({
  useExercises: () => ({ data: EXERCISES }),
  useExercise: (id: number) => ({ data: EXERCISES.filter((e) => e.id === id) }),
  useMaxWeightByExerciseIds: () => ({ data: {} }),
  useLastWeightByExerciseIds: () => ({ data: {} }),
  useLastRepsByExerciseIds: () => ({ data: {} }),
  useLastRirByRoutineExerciseIds: () => ({ data: {} }),
  useUpdateExercise: noopMutation,
}));

jest.mock('../../lib/hooks/useSets', () => ({
  useSets: () => ({ data: [] }),
  useCreateSet: noopMutation,
  useUpdateSet: noopMutation,
  useDeleteSet: noopMutation,
  useDeleteDropSetGroup: noopMutation,
  useReplaceDropSetGroup: noopMutation,
}));

jest.mock('../../lib/hooks/useRoutines', () => ({
  useRoutineExercises: () => ({
    data: [],
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useRemoveExerciseFromRoutine: noopMutation,
  useAddExerciseToRoutine: noopMutation,
  useUpdateRoutineExerciseOrder: noopMutation,
  useUpdateRoutineExerciseTargets: noopMutation,
}));

jest.mock('../../lib/hooks/useProgression', () => ({
  useProgressionRules: () => mockUseProgressionRules(),
  useProgressionSuggestions: (ids: number[]) => mockUseProgressionSuggestions(ids),
  useSetProgressionRule: noopMutation,
}));

// Imported after the mocks so the screen binds to them.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SessionScreen = require('../../app/session/[id]').default;

const EXERCISE_1_RULE = {
  id: 9,
  userId: 'user-1',
  exerciseId: 1,
  repMin: 8,
  repMax: 12,
  increment: 2.5,
  deloadAfter: 3,
  deloadPercent: 10,
  createdAt: 0,
  uuid: 'rule-1',
  updatedAt: 0,
  deletedAt: null,
};

const SUGGESTIONS: Record<number, Suggestion | null> = {
  1: {
    kind: 'increase',
    weight: 12.5,
    targetReps: 8,
    repsMin: 8,
    repsMax: 12,
    reason: 'rangeCompleted',
  },
  // Exercise 2 has no rule, so its suggestion must never render.
  2: {
    kind: 'buildReps',
    weight: 100,
    targetReps: 9,
    repsMin: 8,
    repsMax: 12,
    reason: 'addReps',
  },
};

describe('session screen · progression suggestion line (S8a)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseProgressionRules.mockReturnValue({ data: [EXERCISE_1_RULE] });
    mockUseProgressionSuggestions.mockReturnValue({ data: SUGGESTIONS });
  });

  it('renders the translated suggestion line for an exercise with a rule and suggestion', async () => {
    await render(React.createElement(SessionScreen));

    expect(await screen.findByText('Próximo: 12.5 kg × 8–12')).toBeTruthy();
  });

  it('renders nothing for an exercise without a progression rule', async () => {
    await render(React.createElement(SessionScreen));

    await screen.findByText('Próximo: 12.5 kg × 8–12');
    expect(screen.queryByText('Seguí 100 kg · apuntá a 9 reps')).toBeNull();
  });

  it('renders nothing when a rule has no suggestion yet', async () => {
    mockUseProgressionSuggestions.mockReturnValue({
      data: { 1: null, 2: null },
    });
    await render(React.createElement(SessionScreen));

    expect(screen.queryByText('Próximo: 12.5 kg × 8–12')).toBeNull();
    expect(screen.queryByText('Seguí 100 kg · apuntá a 9 reps')).toBeNull();
  });
});
