import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import i18n from '../../lib/i18n';
import { hideRestChronometer } from '../../lib/notifications/rest-chronometer';

/**
 * The live chronometer notification is owned by a fixed Android notification
 * id, so the session screen must hide it on the same paths that cancel the
 * scheduled rest alert: completing, discarding and hardware-back exit.
 */

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockCompleteMutate = jest.fn(async () => ({}));
const mockDeleteMutate = jest.fn(async () => ({}));

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  AndroidNotificationPriority: { HIGH: 'high' },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  setNotificationChannelAsync: jest.fn(async () => {}),
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: jest.fn(async () => 'rest-notification-1'),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
}));

jest.mock('../../lib/notifications/rest-chronometer', () => ({
  showRestChronometer: jest.fn(),
  hideRestChronometer: jest.fn(),
}));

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
    heavy: jest.fn(async () => {}),
    error: jest.fn(async () => {}),
    warning: jest.fn(async () => {}),
    success: jest.fn(async () => {}),
    medium: jest.fn(async () => {}),
    light: jest.fn(async () => {}),
    selection: jest.fn(async () => {}),
  },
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

jest.mock('../../lib/hooks/useSessions', () => ({
  useSession: () => ({
    data: [{ id: 1, routineId: null, startedAt: Date.now(), name: null }],
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useSessionExercises: () => ({
    data: [],
    isLoading: false,
    isError: false,
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useSessionExercisesWithSets: () => ({
    data: [],
    refetch: jest.fn(async () => ({ data: [] })),
  }),
  useCompleteSession: () => ({
    mutateAsync: mockCompleteMutate,
    isPending: false,
  }),
  useDeleteSession: () => ({
    mutateAsync: mockDeleteMutate,
    isPending: false,
  }),
  useAddExerciseToSession: noopMutation,
  useUpdateSessionExerciseOrder: noopMutation,
  useReplaceSessionExercise: noopMutation,
  useCreateSuperSetPair: noopMutation,
  useUnlinkSuperSet: noopMutation,
  useDeleteSessionExercise: noopMutation,
  useLastSessionForRoutine: () => ({ data: null }),
  useLastSetsPerExercise: () => ({ data: {} }),
}));

jest.mock('../../lib/hooks/useExercises', () => ({
  useExercises: () => ({ data: [] }),
  useMaxWeightByExerciseIds: () => ({ data: {} }),
  useLastWeightByExerciseIds: () => ({ data: {} }),
  useLastRepsByExerciseIds: () => ({ data: {} }),
  useLastRirByRoutineExerciseIds: () => ({ data: {} }),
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

// The progression suggestion line (S8a) plays no part in the chronometer paths.
jest.mock('../../lib/hooks/useProgression', () => ({
  useProgressionRules: () => ({ data: [] }),
  useProgressionSuggestions: () => ({ data: {} }),
  useSetProgressionRule: noopMutation,
}));

// Imported after the mocks so the screen binds to them.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SessionScreen = require('../../app/session/[id]').default;

const mockedHide = hideRestChronometer as jest.Mock;

describe('session screen · chronometer notification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedHide.mockClear();
  });

  it('hides the chronometer when the session is completed', async () => {
    await render(require('react').createElement(SessionScreen));

    await fireEvent.press(await screen.findByText(i18n.t('session.endButton')));
    await fireEvent.press(await screen.findByText(i18n.t('session.confirm.finish')));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/session/history/1'));
    expect(mockedHide).toHaveBeenCalled();
  });

  it('hides the chronometer when the session is discarded', async () => {
    await render(require('react').createElement(SessionScreen));

    await fireEvent.press(await screen.findByText(i18n.t('session.cancel')));
    await fireEvent.press(await screen.findByText(i18n.t('session.confirm.discard')));

    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockedHide).toHaveBeenCalled();
  });
});
