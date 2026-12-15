import * as Notifications from 'expo-notifications';
import {
  scheduleRestNotification,
  cancelRestNotification,
  REST_CHANNEL_ID,
} from '../../../lib/notifications/rest-notification';

/**
 * The rest notification used to be owned by a ref inside `RestTimer`, so a
 * screen that stayed mounted (the session screen pushes a route on completion)
 * never cancelled it: the pending "descanso terminado" alert fired minutes
 * later with no session open. Ownership now lives in this module, which is what
 * makes both "cancel from outside the component" and "nothing is left pending
 * after cancel" observable through the expo-notifications boundary.
 */

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  AndroidNotificationPriority: { HIGH: 'high' },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  setNotificationChannelAsync: jest.fn(async () => {}),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  scheduleNotificationAsync: jest.fn(async () => 'rest-notification-1'),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
}));

const mocked = Notifications as jest.Mocked<typeof Notifications>;

function scheduleArgs(endTs: number) {
  return {
    endTs,
    channelName: 'Descanso',
    title: 'Descanso terminado',
    body: 'Continuá con la próxima serie',
    sound: true,
  };
}

describe('rest notification module', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mocked.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (mocked.scheduleNotificationAsync as jest.Mock).mockResolvedValue('rest-notification-1');
  });

  it('leaves nothing pending when a scheduled notification is cancelled', async () => {
    const id = await scheduleRestNotification(scheduleArgs(Date.now() + 60_000));
    expect(id).toBe('rest-notification-1');
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    await cancelRestNotification();
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledWith('rest-notification-1');

    // A second cancel must not re-cancel a notification that is already gone.
    await cancelRestNotification();
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('cancels the previous notification before scheduling a new one', async () => {
    (mocked.scheduleNotificationAsync as jest.Mock)
      .mockResolvedValueOnce('rest-notification-1')
      .mockResolvedValueOnce('rest-notification-2');

    await scheduleRestNotification(scheduleArgs(Date.now() + 60_000));
    const second = await scheduleRestNotification(scheduleArgs(Date.now() + 30_000));

    expect(second).toBe('rest-notification-2');
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledWith('rest-notification-1');

    await cancelRestNotification();
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenLastCalledWith('rest-notification-2');
  });

  it('is a no-op when nothing was scheduled', async () => {
    await cancelRestNotification();
    expect(mocked.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules nothing and stores nothing without permission', async () => {
    (mocked.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });
    (mocked.requestPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });

    const id = await scheduleRestNotification(scheduleArgs(Date.now() + 60_000));
    expect(id).toBeNull();
    expect(mocked.scheduleNotificationAsync).not.toHaveBeenCalled();

    await cancelRestNotification();
    expect(mocked.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
  });

  it('schedules the expected content and channel for the remaining seconds', async () => {
    await scheduleRestNotification(scheduleArgs(Date.now() + 60_000));

    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledWith({
      content: {
        title: 'Descanso terminado',
        body: 'Continuá con la próxima serie',
        sound: true,
        priority: 'high',
      },
      trigger: {
        type: 'timeInterval',
        seconds: expect.any(Number),
        channelId: REST_CHANNEL_ID,
      },
    });
    const call = (mocked.scheduleNotificationAsync as jest.Mock).mock.calls[0][0];
    expect(call.trigger.seconds).toBeGreaterThan(0);
    expect(call.trigger.seconds).toBeLessThanOrEqual(60);
  });
});
