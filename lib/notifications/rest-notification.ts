import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { TIMER_CONFIG } from '../constants/config';

/**
 * Ownership of the pending rest-timer notification.
 *
 * The scheduled id used to live in a ref inside `RestTimer`, so it could only
 * be cancelled by the mounted component. A screen that stays mounted after the
 * session ends (the session screen pushes the history route, keeping the rest
 * timer alive in the stack) therefore left the notification pending, and it
 * fired minutes later with no session open. Holding the id here lets any
 * screen cancel it, including on paths that never unmount the timer.
 */

// Android 8.0+ requires all notifications to belong to a channel; without an
// explicit channel with sound, Android falls back to a silent "Miscellaneous"
// channel. Create one channel for rest-timer alerts and always target it.
export const REST_CHANNEL_ID = 'rest-timer';

let pendingRestNotificationId: string | null = null;

async function ensureRestChannel(channelName: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(REST_CHANNEL_ID, {
      name: channelName,
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [...TIMER_CONFIG.VIBRATION_PATTERN],
    });
  } catch {
    // Channel creation is best-effort; scheduling still proceeds on the fallback channel.
  }
}

async function requestNotificationPermission(): Promise<boolean> {
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  return finalStatus === 'granted';
}

export interface ScheduleRestNotificationArgs {
  /** Epoch milliseconds when the rest ends. */
  endTs: number;
  /** Android channel name (translated by the caller). */
  channelName: string;
  title: string;
  body: string;
  sound: boolean;
}

/**
 * Schedules the rest-finished notification, replacing any notification this
 * module previously scheduled. Returns the scheduled id, or null when the
 * permission was refused (nothing is scheduled or stored in that case).
 */
export async function scheduleRestNotification({
  endTs,
  channelName,
  title,
  body,
  sound,
}: ScheduleRestNotificationArgs): Promise<string | null> {
  // Android 13+ shows the permission prompt only after a channel exists, so
  // create the channel before requesting permission.
  await ensureRestChannel(channelName);

  const hasPermission = await requestNotificationPermission();
  if (!hasPermission) return null;

  // Cancel any existing notification before replacing it.
  await cancelRestNotification();

  const secondsUntilEnd = Math.max(1, Math.floor((endTs - Date.now()) / 1000));

  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      sound,
      priority: Notifications.AndroidNotificationPriority.HIGH,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: secondsUntilEnd,
      channelId: REST_CHANNEL_ID,
    },
  });

  pendingRestNotificationId = id;
  return id;
}

/**
 * Cancels the pending rest notification, if any, and forgets its id. Safe to
 * call from any screen and any number of times; it never throws, because a
 * failed cancellation must not break the navigation that triggered it.
 */
export async function cancelRestNotification(): Promise<void> {
  const id = pendingRestNotificationId;
  pendingRestNotificationId = null;
  if (!id) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // The notification may already have fired or been cancelled by the OS.
  }
}
