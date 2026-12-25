import * as Notifications from 'expo-notifications';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import i18n from '../../lib/i18n';
import {
  scheduleRestNotification,
  REST_CHANNEL_ID,
} from '../../lib/notifications/rest-notification';

/**
 * The ghost rest notification: `completeSessionAndNavigate()` pushes the
 * history route, so the session screen stays mounted in the stack and the rest
 * timer never unmounts. The pending "descanso terminado" alert was therefore
 * left scheduled and fired later with no session open.
 *
 * This exercises the real session screen (hooks mocked to fixtures, the
 * notification boundary mocked by expo-notifications) and asserts two things
 * through the public interfaces: the notification scheduled while the screen is
 * open is cancelled when the session is completed, and the push still happens.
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

// The picker pulls in the exercise catalog hooks; it plays no part in the end-session path.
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

// The progression suggestion line (S8a) plays no part in the rest-notification path.
jest.mock('../../lib/hooks/useProgression', () => ({
  useProgressionRules: () => ({ data: [] }),
  useProgressionSuggestions: () => ({ data: {} }),
  useSetProgressionRule: noopMutation,
}));

// Imported after the mocks so the screen binds to them.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SessionScreen = require('../../app/session/[id]').default;

const mockedNotifications = Notifications as jest.Mocked<typeof Notifications>;

describe('session screen · rest notification on completion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockedNotifications.scheduleNotificationAsync as jest.Mock).mockResolvedValue(
      'rest-notification-1'
    );
    (mockedNotifications.getPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
    });
  });

  it('cancels the pending rest notification when the session is completed', async () => {
    // A rest is running while the screen is open; the id is owned by the module.
    const scheduledId = await scheduleRestNotification({
      endTs: Date.now() + 60_000,
      channelName: 'Descanso',
      title: i18n.t('restTimer.finished'),
      body: i18n.t('restTimer.continueBody', { label: 'Sentadilla' }),
      sound: true,
    });
    expect(scheduledId).toBe('rest-notification-1');

    await render(require('react').createElement(SessionScreen));

    // End session → confirm dialog → finish.
    await fireEvent.press(await screen.findByText(i18n.t('session.endButton')));
    await fireEvent.press(await screen.findByText(i18n.t('session.confirm.finish')));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/session/history/1'));

    expect(mockedNotifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'rest-notification-1'
    );
    expect(REST_CHANNEL_ID).toBe('rest-timer');
  });
});
