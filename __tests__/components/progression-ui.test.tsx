import React from 'react';
import { render, fireEvent, screen, waitFor, configure } from '@testing-library/react-native';
import i18n from '../../lib/i18n';
import { formatProgressionSuggestion } from '../../components/ProgressionSuggestion';
import type { ProgressionSuggestion as Suggestion } from '../../lib/progression/engine';

// CI runners are slower than a local machine: the screen mounts a lot of mocked
// hooks before the suggestion line appears, and the 1 s default async timeout
// made this suite flaky on CI.
configure({ asyncUtilTimeout: 5000 });
// The first render of this screen loads a large module graph; a cold CI
// runner can take seconds, and the 5 s Jest default aborts the test before
// findByText reports. Give the suite room.
jest.setTimeout(20000);

// CI runs on an English locale: expo-localization starts i18n in 'en' and the
// async getSettings() override races the first query. Pin Spanish so the suite
// does not depend on the runner's locale.
beforeAll(async () => {
  await i18n.changeLanguage('es');
});

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockUseProgressionRules = jest.fn();
const mockUseProgressionSuggestions = jest.fn();
const mockSetProgressionRuleMutateAsync = jest.fn(async () => ({}));
const mockSetProgressionRuleState = { isPending: false };

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '1' }),
  useRouter: () => ({ push: mockPush, back: mockBack }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    LinearTransition: { duration: () => ({}) },
  };
});

jest.mock('../../components/ExercisePicker', () => ({
  ExercisePicker: () => null,
}));

jest.mock('../../lib/utils/haptics', () => ({
  haptics: {
    press: jest.fn(async () => {}),
    success: jest.fn(async () => {}),
    error: jest.fn(async () => {}),
    warning: jest.fn(async () => {}),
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

const noopMutation = () => ({
  mutateAsync: jest.fn(async () => ({})),
  isPending: false,
  isError: false,
});

jest.mock('../../lib/hooks/useRoutines', () => ({
  useRoutine: () => ({
    data: [{ id: 1, name: 'Push', description: null }],
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useRoutineExercises: () => ({
    data: [
      { id: 11, routineId: 1, exerciseId: 1, order: 1, targetSets: 3, targetReps: 8 },
      { id: 12, routineId: 1, exerciseId: 2, order: 2, targetSets: 3, targetReps: 8 },
      { id: 13, routineId: 1, exerciseId: 3, order: 3, targetSets: 3, targetReps: 8 },
    ],
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useUpdateRoutine: noopMutation,
  useAddExerciseToRoutine: noopMutation,
  useRemoveExerciseFromRoutine: noopMutation,
  useDeleteRoutine: noopMutation,
  useDuplicateRoutine: noopMutation,
  useUpdateRoutineExerciseOrder: noopMutation,
  useReplaceRoutineExercise: noopMutation,
}));

jest.mock('../../lib/hooks/useExercises', () => ({
  useExercises: () => ({
    data: [
      { id: 1, name: 'bench press', unit: 'kg' },
      { id: 2, name: 'squat', unit: 'kg' },
      { id: 3, name: 'deadlift', unit: 'kg' },
    ],
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useLastWorkoutPerExercise: () => ({ data: {} }),
}));

jest.mock('../../lib/hooks/useSessions', () => ({
  useCreateSession: noopMutation,
  useAddExerciseToSession: noopMutation,
  useLastSessionForRoutine: () => ({ data: null }),
  useDuplicateSessionData: noopMutation,
}));

jest.mock('../../lib/hooks/useSets', () => ({
  useCreateSet: noopMutation,
}));

jest.mock('../../lib/hooks/useProgression', () => ({
  useProgressionRules: () => mockUseProgressionRules(),
  useProgressionSuggestions: (ids: number[]) => mockUseProgressionSuggestions(ids),
  useSetProgressionRule: () => ({
    mutateAsync: mockSetProgressionRuleMutateAsync,
    isPending: mockSetProgressionRuleState.isPending,
  }),
}));

// Imported after the mocks so the screen binds to them.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const RoutineDetailScreen = require('../../app/routine/[id]').default;

const SUGGESTIONS: Record<number, Suggestion | null> = {
  1: {
    kind: 'increase',
    weight: 102.5,
    targetReps: 8,
    repsMin: 8,
    repsMax: 12,
    reason: 'rangeCompleted',
  },
  2: {
    kind: 'buildReps',
    weight: 100,
    targetReps: 9,
    repsMin: 8,
    repsMax: 12,
    reason: 'addReps',
  },
  3: {
    kind: 'deload',
    weight: 90,
    targetReps: 8,
    repsMin: 8,
    repsMax: 12,
    reason: 'stalled',
  },
};

const EXISTING_RULE = {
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

describe('formatProgressionSuggestion', () => {
  const increase: Suggestion = {
    kind: 'increase',
    weight: 12.5,
    targetReps: 8,
    repsMin: 8,
    repsMax: 12,
    reason: 'rangeCompleted',
  };
  const buildReps: Suggestion = {
    kind: 'buildReps',
    weight: 10,
    targetReps: 11,
    repsMin: 8,
    repsMax: 12,
    reason: 'addReps',
  };
  const deload: Suggestion = {
    kind: 'deload',
    weight: 9,
    targetReps: 8,
    repsMin: 8,
    repsMax: 12,
    reason: 'stalled',
  };

  it('renders the increase suggestion in the exercise unit', () => {
    expect(formatProgressionSuggestion(increase, 'kg', i18n.t)).toBe(
      'Próximo: 12.5 kg × 8–12'
    );
    expect(formatProgressionSuggestion(increase, 'lbs', i18n.t)).toBe(
      'Próximo: 12.5 lbs × 8–12'
    );
  });

  it('renders the buildReps suggestion with its target reps', () => {
    expect(formatProgressionSuggestion(buildReps, 'kg', i18n.t)).toBe(
      'Seguí 10 kg · apuntá a 11 reps'
    );
  });

  it('renders the deload suggestion with the rep range', () => {
    expect(formatProgressionSuggestion(deload, 'kg', i18n.t)).toBe(
      'Deload: 9 kg × 8–12'
    );
  });
});

describe('routine detail progression UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSetProgressionRuleState.isPending = false;
    mockSetProgressionRuleMutateAsync.mockResolvedValue({});
    mockUseProgressionRules.mockReturnValue({ data: [] });
    mockUseProgressionSuggestions.mockReturnValue({ data: SUGGESTIONS });
  });

  it('renders one translated suggestion line per exercise with a suggestion', async () => {
    await render(React.createElement(RoutineDetailScreen));

    expect(await screen.findByText('Próximo: 102.5 kg × 8–12')).toBeTruthy();
    expect(screen.getByText('Seguí 100 kg · apuntá a 9 reps')).toBeTruthy();
    expect(screen.getByText('Deload: 90 kg × 8–12')).toBeTruthy();
  });

  it('shows the no-history hint when a rule exists but the suggestion is null', async () => {
    mockUseProgressionRules.mockReturnValue({ data: [EXISTING_RULE] });
    mockUseProgressionSuggestions.mockReturnValue({ data: { 1: null, 2: null, 3: null } });
    await render(React.createElement(RoutineDetailScreen));

    // Only exercise 1 has a rule, so only its row carries the hint.
    expect(
      screen.getAllByText(i18n.t('progression.noHistoryHint'))
    ).toHaveLength(1);
    expect(screen.queryByText('Próximo: 102.5 kg × 8–12')).toBeNull();
  });

  it('shows no progression hint for an exercise without a rule', async () => {
    await render(React.createElement(RoutineDetailScreen));

    expect(screen.queryByText(i18n.t('progression.noHistoryHint'))).toBeNull();
  });

  it('offers the Progresión action on every row even without a rule', async () => {
    mockUseProgressionSuggestions.mockReturnValue({ data: {} });
    await render(React.createElement(RoutineDetailScreen));

    expect(
      screen.getAllByLabelText(i18n.t('progression.action'))
    ).toHaveLength(3);
    expect(
      screen.queryByText('Próximo: 102.5 kg × 8–12')
    ).toBeNull();
  });

  it('saves the parsed rule when the modal is enabled and submitted', async () => {
    await render(React.createElement(RoutineDetailScreen));

    await fireEvent.press(
      screen.getAllByLabelText(i18n.t('progression.action'))[0]
    );

    expect(await screen.findByText(i18n.t('progression.modal.title'))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(i18n.t('progression.modal.toggleLabel')));
    await fireEvent.changeText(screen.getByLabelText(i18n.t('progression.modal.repMin')), '6');
    await fireEvent.changeText(screen.getByLabelText(i18n.t('progression.modal.repMax')), '10');
    await fireEvent.changeText(screen.getByLabelText(i18n.t('progression.modal.increment', { unit: 'kg' })), '1,25');
    await fireEvent.changeText(screen.getByLabelText(i18n.t('progression.modal.deloadAfter')), '2');
    await fireEvent.press(screen.getByText(i18n.t('progression.modal.save')));

    await waitFor(() =>
      expect(mockSetProgressionRuleMutateAsync).toHaveBeenCalledWith({
        exerciseId: 1,
        rule: {
          repMin: 6,
          repMax: 10,
          increment: 1.25,
          deloadAfter: 2,
        },
      })
    );
  });

  it('does not save when the modal is cancelled', async () => {
    await render(React.createElement(RoutineDetailScreen));

    await fireEvent.press(
      screen.getAllByLabelText(i18n.t('progression.action'))[0]
    );
    await screen.findByText(i18n.t('progression.modal.title'));

    await fireEvent.changeText(screen.getByLabelText(i18n.t('progression.modal.repMin')), '6');
    await fireEvent.press(screen.getByText(i18n.t('progression.modal.cancel')));

    await waitFor(() =>
      expect(screen.queryByText(i18n.t('progression.modal.title'))).toBeNull()
    );
    expect(mockSetProgressionRuleMutateAsync).not.toHaveBeenCalled();
  });

  it('saves null when an existing rule is switched off', async () => {
    mockUseProgressionRules.mockReturnValue({ data: [EXISTING_RULE] });
    await render(React.createElement(RoutineDetailScreen));

    await fireEvent.press(
      screen.getAllByLabelText(i18n.t('progression.action'))[0]
    );
    await screen.findByText(i18n.t('progression.modal.title'));

    // Existing rule starts enabled; toggling it off saves null.
    await fireEvent.press(screen.getByLabelText(i18n.t('progression.modal.toggleLabel')));
    await fireEvent.press(screen.getByText(i18n.t('progression.modal.save')));

    await waitFor(() =>
      expect(mockSetProgressionRuleMutateAsync).toHaveBeenCalledWith({
        exerciseId: 1,
        rule: null,
      })
    );
  });

  it('preserves the existing deloadPercentage when editing an enabled rule', async () => {
    mockUseProgressionRules.mockReturnValue({
      data: [{ ...EXISTING_RULE, deloadPercent: 15 }],
    });
    await render(React.createElement(RoutineDetailScreen));

    await fireEvent.press(
      screen.getAllByLabelText(i18n.t('progression.action'))[0]
    );
    await screen.findByText(i18n.t('progression.modal.title'));
    await fireEvent.press(screen.getByText(i18n.t('progression.modal.save')));

    await waitFor(() =>
      expect(mockSetProgressionRuleMutateAsync).toHaveBeenCalledWith({
        exerciseId: 1,
        rule: {
          repMin: 8,
          repMax: 12,
          increment: 2.5,
          deloadAfter: 3,
          deloadPercent: 15,
        },
      })
    );
  });

  it('shows a validation error and does not save invalid numbers', async () => {
    await render(React.createElement(RoutineDetailScreen));

    await fireEvent.press(
      screen.getAllByLabelText(i18n.t('progression.action'))[0]
    );
    await screen.findByText(i18n.t('progression.modal.title'));

    await fireEvent.press(screen.getByLabelText(i18n.t('progression.modal.toggleLabel')));
    await fireEvent.changeText(screen.getByLabelText(i18n.t('progression.modal.repMin')), '10');
    await fireEvent.changeText(screen.getByLabelText(i18n.t('progression.modal.repMax')), '8');
    await fireEvent.press(screen.getByText(i18n.t('progression.modal.save')));

    expect(
      await screen.findByText(i18n.t('progression.modal.invalidRepMax'))
    ).toBeTruthy();
    expect(mockSetProgressionRuleMutateAsync).not.toHaveBeenCalled();
  });
});
