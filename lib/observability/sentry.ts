import * as Sentry from '@sentry/react-native';
import type { ComponentType } from 'react';
import { applicationId, nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { buildSentryOptions, readDsn } from './sentry-options';

/**
 * The single entry point to the crash reporter.
 *
 * Everything else in the app imports the crash reporter from here, never from the package:
 * that is what keeps `sentry-options.ts` (the redaction and the errors-only budget)
 * impossible to bypass by accident. The SDK namespace itself is deliberately **not**
 * re-exported — handing out `setUser` or `captureMessage` would hand out a way around the
 * redaction, and nothing in this app needs one.
 *
 * The identity of the build comes from `expo-application`, which reads the installed
 * package, exactly like the Settings footer. `expo-constants` would resolve from the bundle's
 * embedded manifest and can disagree with the binary in a dev build — and the whole point of
 * the release tag is to name the thing that crashed.
 */

/**
 * Wraps the root component, which is what connects an error thrown outside React — an event
 * handler, an async task, the touch layer — to the reporter. A render crash is the boundary's
 * job (`captureRenderError`); this covers everything that escapes it.
 */
export function wrapRoot<P extends Record<string, unknown>>(
  component: ComponentType<P>,
): ComponentType<P> {
  return Sentry.wrap(component);
}

export function initSentry(): void {
  Sentry.init(
    buildSentryOptions({
      // The member expression has to be written out here, statically. Expo's babel preset
      // inlines `process.env.EXPO_PUBLIC_*` only when it sees that exact literal access; the
      // `env[DSN_ENV_VAR]` inside `readDsn` is dynamic, so the build never replaced it and
      // the bundle shipped with `process.env` undefined — `dsn: ''`, `enabled: false`, and a
      // crash that was captured by the boundary and then dropped in silence (2026-12-14,
      // v1.0.14 code 23: the artifact check passed on a `sentry.io` string from the SDK's own
      // documentation, while the real DSN host appeared nowhere in the bundle).
      dsn: readDsn({ EXPO_PUBLIC_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN }),
      appId: applicationId,
      versionName: nativeApplicationVersion,
      buildNumber: nativeBuildVersion,
      isDev: __DEV__,
    }),
  );
}

/**
 * Reports a render crash with the React component stack.
 *
 * The app's own boundary is the only place that sees it: the SDK's native handler never
 * receives a crash React caught, so without this call the most common class of hard failure
 * in this app would still be invisible in the dashboard.
 */
export function captureRenderError(
  error: Error,
  componentStack: string | null | undefined,
): void {
  Sentry.captureException(error, {
    contexts: { react: { componentStack: componentStack ?? 'unavailable' } },
  });
}
