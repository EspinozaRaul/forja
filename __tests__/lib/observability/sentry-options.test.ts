import fs from 'node:fs';
import path from 'node:path';

/**
 * Guards the Sentry configuration: `lib/observability/sentry-options.ts`.
 *
 * Why these properties and not others. The feature exists because a crash on the owner's
 * phone left no trace, and because four published releases could not be told apart. So the
 * configuration has exactly four jobs: it must be OFF unless a DSN was injected (nobody
 * should be able to ship a build that reports nowhere and looks healthy), it must send
 * errors only, it must not carry anything identifiable or trainable off the phone, and it
 * must name the installed build so a report can be tied to one APK.
 *
 * The module is deliberately importable without the SDK: it is plain data and pure
 * functions, which is what makes these assertions possible without a native module.
 */

import {
  DSN_ENV_VAR,
  buildSentryOptions,
  readDsn,
  redactBreadcrumb,
  redactEvent,
  sentryRelease,
} from '../../../lib/observability/sentry-options';
import type { ErrorEvent } from '@sentry/react-native';

const ROOT = path.join(__dirname, '..', '..', '..');
const DSN = 'https://a1b2c3@o4507.ingest.sentry.io/4507';
const APP_ID = 'com.espinoza21.fitnesstracker';

/**
 * `ErrorEvent` demands a `type` field that only the SDK's own internals ever set, so the
 * literals below are shaped here instead of being spelled out at every call.
 */
const errorEvent = (fields: Record<string, unknown>): ErrorEvent =>
  fields as unknown as ErrorEvent;

const optionsFor = (dsn: string = DSN) =>
  buildSentryOptions({
    dsn,
    appId: APP_ID,
    versionName: '1.0.14',
    buildNumber: '21',
    isDev: false,
  });

describe('Sentry configuration', () => {
  describe('the DSN is injected per build and never committed', () => {
    it('reads the documented environment variable', () => {
      expect(DSN_ENV_VAR).toBe('EXPO_PUBLIC_SENTRY_DSN');
      expect(readDsn({ EXPO_PUBLIC_SENTRY_DSN: DSN })).toBe(DSN);
    });

    it('trims a value and treats a blank one as absent', () => {
      expect(readDsn({ EXPO_PUBLIC_SENTRY_DSN: `  ${DSN}\n` })).toBe(DSN);
      expect(readDsn({ EXPO_PUBLIC_SENTRY_DSN: '   ' })).toBe('');
      expect(readDsn({})).toBe('');
    });

    it('disables the SDK when there is no DSN', () => {
      // The negative control is a build with no DSN that still reports `enabled: true`:
      // it ships, the dashboard stays empty, and nobody finds out until there is a crash.
      const options = optionsFor('');
      expect(options.enabled).toBe(false);
      expect(options.dsn).toBeUndefined();
    });

    it('enables the SDK when the DSN is present', () => {
      expect(optionsFor().enabled).toBe(true);
      expect(optionsFor().dsn).toBe(DSN);
    });

    it('is not written into the source', () => {
      for (const file of ['sentry-options.ts', 'sentry.ts']) {
        const source = fs.readFileSync(
          path.join(ROOT, 'lib', 'observability', file),
          'utf8',
        );
        expect(source).not.toMatch(/ingest\.sentry\.io/);
      }
    });
  });

  describe('errors only — no tracing, no profiling, no replay', () => {
    it('samples no transactions', () => {
      expect(optionsFor().tracesSampleRate).toBe(0);
    });

    it('starts none of the paid features', () => {
      const options = optionsFor();
      expect(options.profilesSampleRate).toBeUndefined();
      expect(options.replaysSessionSampleRate).toBeUndefined();
      expect(options.replaysOnErrorSampleRate).toBeUndefined();
      expect(options.integrations).toBeUndefined();
    });

    it('does not spend the monthly quota on session tracking', () => {
      expect(optionsFor().enableAutoSessionTracking).toBe(false);
    });
  });

  describe('nothing identifiable or trainable leaves the phone', () => {
    it('turns the SDK default PII off', () => {
      expect(optionsFor().sendDefaultPii).toBe(false);
    });

    it('attaches no screenshot and no view hierarchy', () => {
      // A screenshot of the session screen is a picture of the owner's weights.
      const options = optionsFor();
      expect(options.attachScreenshot).toBe(false);
      expect(options.attachViewHierarchy).toBe(false);
    });

    it('strips the user, the request and any extra from the event', () => {
      const event = errorEvent({
        message: 'boom',
        release: `${APP_ID}@1.0.14+21`,
        user: { email: 'someone@example.com' },
        request: { url: 'https://example.com/?token=1' },
        extra: { weight: 80, exercise: 'Sentadilla Pendular' },
      });

      expect(redactEvent(event)).toEqual({
        message: 'boom',
        release: `${APP_ID}@1.0.14+21`,
      });
    });

    it('redacts a copy, so the caller is not surprised', () => {
      const event = errorEvent({
        message: 'boom',
        user: { email: 'someone@example.com' },
      });
      redactEvent(event);
      expect(event.user).toEqual({ email: 'someone@example.com' });
    });

    it('drops console breadcrumbs, whose messages are arbitrary app strings', () => {
      expect(
        redactBreadcrumb({ category: 'console', message: 'Sentadilla 80 kg x 5' }),
      ).toBeNull();
    });

    it('keeps breadcrumbs that carry routes and no content', () => {
      const breadcrumb = { category: 'navigation', data: { from: '/routines' } };
      expect(redactBreadcrumb(breadcrumb)).toEqual(breadcrumb);
    });

    it('wires both redactions into the options it returns', () => {
      const options = optionsFor();
      expect(
        options.beforeSend?.(errorEvent({ message: 'x', user: { email: 'a@b.c' } }), {}),
      ).toEqual({
        message: 'x',
      });
      expect(options.beforeBreadcrumb?.({ category: 'console', message: 'x' }, {})).toBeNull();
    });
  });

  describe('the event names the installed build', () => {
    it('builds the release out of the package id, the versionName and the versionCode', () => {
      expect(
        sentryRelease({ appId: APP_ID, versionName: '1.0.14', buildNumber: '21' }),
      ).toBe(`${APP_ID}@1.0.14+21`);
    });

    it('omits what it cannot read instead of inventing it', () => {
      expect(
        sentryRelease({ appId: APP_ID, versionName: null, buildNumber: '21' }),
      ).toBe(`${APP_ID}+21`);
      expect(
        sentryRelease({ appId: APP_ID, versionName: '1.0.14', buildNumber: null }),
      ).toBe(`${APP_ID}@1.0.14`);
      expect(
        sentryRelease({ appId: null, versionName: null, buildNumber: null }),
      ).toBeUndefined();
    });

    it('puts that release in the options', () => {
      expect(optionsFor().release).toBe(`${APP_ID}@1.0.14+21`);
    });

    it('reads the numbers from the installed package, not from the bundle manifest', () => {
      // Same trap as the Settings footer: `expo-constants` resolves from the embedded
      // manifest, which a dev build can disagree with. The point is the binary.
      const source = fs.readFileSync(
        path.join(ROOT, 'lib', 'observability', 'sentry.ts'),
        'utf8',
      );
      expect(source).toMatch(/from 'expo-application'/);
      // Matched as an import, not as a substring: the comment above this file's code names
      // `expo-constants` on purpose, to say why it is not the source.
      expect(source).not.toMatch(/from 'expo-constants'/);
      expect(source).not.toMatch(/Constants\.expoConfig/);
    });
  });
});
