import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * A deliberate crash, because "does the crash reporter work?" cannot be answered any other
 * way: without one, the only test is a real failure that nobody can schedule.
 *
 * Reachable only by deep link, never by tapping anything in the app:
 *
 *   adb shell am start -a android.intent.action.VIEW -d "forja://debug/crash?confirm=1"
 *
 * Without `confirm=1` it goes home, so a stray link or a mistyped URL cannot kill the app.
 * The throw happens during render, which is the path that ends in `ErrorBoundary` and then
 * in `captureRenderError` — the same path a real render crash takes. What it proves, when
 * the event appears in the dashboard with a readable stack, is that the release tag, the
 * source maps and the redaction are wired end to end (spec S7).
 */
export default function DebugCrashRoute() {
  const { confirm } = useLocalSearchParams<{ confirm?: string }>();

  if (confirm === '1') {
    throw new Error('Sentry verification: deliberate render crash');
  }

  return <Redirect href="/(tabs)" />;
}
