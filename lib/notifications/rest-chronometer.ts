import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * Live Android chronometer notification for the rest timer.
 *
 * `expo-notifications` exposes `sticky` (ongoing) but not the Android
 * chronometer flags (`setUsesChronometer` / `setChronometerCountDown`), so the
 * ticking notification lives in a local Android-only Expo module. Everywhere
 * the module is absent (iOS, Expo Go, web, jest) these calls are silent no-ops.
 */

interface RestChronometerNativeModule {
  show(endTimestampMs: number, title: string, body: string): void;
  hide(): void;
}

function getRestChronometerModule(): RestChronometerNativeModule | null {
  try {
    return requireOptionalNativeModule<RestChronometerNativeModule>('RestChronometer');
  } catch {
    return null;
  }
}

export function showRestChronometer(
  endTimestampMs: number,
  title: string,
  body: string
): void {
  try {
    getRestChronometerModule()?.show(endTimestampMs, title, body);
  } catch {
    // Native failure must never break the rest timer or navigation.
  }
}

export function hideRestChronometer(): void {
  try {
    getRestChronometerModule()?.hide();
  } catch {
    // Native failure must never break the rest timer or navigation.
  }
}
