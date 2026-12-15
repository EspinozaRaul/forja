import * as Notifications from 'expo-notifications';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import i18n from '../../lib/i18n';
import { RestTimer } from '../../components/RestTimer';
import {
  showRestChronometer,
  hideRestChronometer,
} from '../../lib/notifications/rest-chronometer';

/**
 * `RestTimer` drives the live Android chronometer notification: it shows the
 * countdown whenever a rest starts or restarts, and hides it wherever the rest
 * leaves the counting state (skip, cancel, unmount).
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

jest.mock('../../lib/notifications/rest-chronometer', () => ({
  showRestChronometer: jest.fn(),
  hideRestChronometer: jest.fn(),
}));

const mockedNotifications = Notifications as jest.Mocked<typeof Notifications>;
const mockedShow = showRestChronometer as jest.Mock;
const mockedHide = hideRestChronometer as jest.Mock;

describe('RestTimer · chronometer notification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockedNotifications.getPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
    });
    (mockedNotifications.scheduleNotificationAsync as jest.Mock).mockResolvedValue(
      'rest-notification-9'
    );
  });

  it('shows the chronometer when an auto-started rest begins', async () => {
    const before = Date.now();
    await render(
      <RestTimer sessionId="1" duration={60} autoStart visible restartKey={1} />
    );

    await waitFor(() => expect(mockedShow).toHaveBeenCalledTimes(1));

    const [endTs, title, body] = mockedShow.mock.calls[0];
    expect(endTs).toBeGreaterThanOrEqual(before + 60_000);
    expect(endTs).toBeLessThanOrEqual(Date.now() + 61_000);
    expect(title).toBe(i18n.t('restTimer.rest'));
    expect(body).toBe(
      i18n.t('restTimer.continueBody', { label: i18n.t('restTimer.nextSet') })
    );
  });

  it('shows the chronometer when the user starts a rest manually', async () => {
    await render(<RestTimer duration={0} visible />);

    await fireEvent.press(await screen.findByText(i18n.t('restTimer.startRest')));

    await waitFor(() => expect(mockedShow).toHaveBeenCalledTimes(1));
    expect(mockedShow.mock.calls[0][1]).toBe(i18n.t('restTimer.rest'));
  });

  it('hides the chronometer when the rest is skipped', async () => {
    await render(
      <RestTimer sessionId="1" duration={60} autoStart visible restartKey={1} />
    );

    await waitFor(() => expect(mockedShow).toHaveBeenCalled());
    const hidesBeforeSkip = mockedHide.mock.calls.length;

    await fireEvent.press(await screen.findByText(i18n.t('restTimer.skip')));

    expect(mockedHide.mock.calls.length).toBe(hidesBeforeSkip + 1);
  });

  it('hides the chronometer when the timer unmounts', async () => {
    const view = await render(
      <RestTimer sessionId="1" duration={60} autoStart visible restartKey={1} />
    );

    await waitFor(() => expect(mockedShow).toHaveBeenCalled());
    const hidesBeforeUnmount = mockedHide.mock.calls.length;

    await view.unmount();

    expect(mockedHide.mock.calls.length).toBe(hidesBeforeUnmount + 1);
  });
});
