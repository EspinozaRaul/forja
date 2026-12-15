import * as Notifications from 'expo-notifications';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import i18n from '../../lib/i18n';
import { RestTimer } from '../../components/RestTimer';

/**
 * `RestTimer` no longer owns the scheduled notification id directly — it hands
 * ownership to `lib/notifications/rest-notification` so a screen that stays
 * mounted can cancel it. These asserts pin the component side of that contract:
 * a running rest still schedules an alert, and the two paths that leave the
 * rest (skip and unmount) still cancel it, through the same module.
 */

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  AndroidNotificationPriority: { HIGH: 'high' },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  setNotificationChannelAsync: jest.fn(async () => {}),
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: jest.fn(async () => 'rest-notification-9'),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
}));

const mockedNotifications = Notifications as jest.Mocked<typeof Notifications>;

describe('RestTimer · rest notification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockedNotifications.getPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
    });
    (mockedNotifications.scheduleNotificationAsync as jest.Mock).mockResolvedValue(
      'rest-notification-9'
    );
  });

  it('cancels the scheduled notification when the timer unmounts', async () => {
    const view = await render(
      <RestTimer sessionId="1" duration={60} autoStart visible restartKey={1} />
    );

    await waitFor(() => expect(mockedNotifications.scheduleNotificationAsync).toHaveBeenCalled());
    expect(mockedNotifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();

    await view.unmount();
    expect(mockedNotifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'rest-notification-9'
    );
  });

  it('cancels the scheduled notification when the rest is skipped', async () => {
    await render(<RestTimer sessionId="1" duration={60} autoStart visible restartKey={1} />);

    await waitFor(() => expect(mockedNotifications.scheduleNotificationAsync).toHaveBeenCalled());

    await fireEvent.press(await screen.findByText(i18n.t('restTimer.skip')));

    expect(mockedNotifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'rest-notification-9'
    );
  });
});
