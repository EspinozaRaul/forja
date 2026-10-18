import type { Breadcrumb, ErrorEvent, ReactNativeOptions } from '@sentry/react-native';

/**
 * The Sentry configuration, as data and pure functions.
 *
 * Kept apart from `sentry.ts` on purpose: this half has no runtime dependency on the SDK,
 * so the rules that matter can be tested without a native module. The rules are the specs of
 * `odd/tasks/app-observability.md`:
 *
 * - **S2** errors only. No transactions, no profiles, no replays, and no session events:
 *   the free tier is ~5k events/month and this feature exists to learn that a crash
 *   happened, not to measure throughput.
 * - **S3** nothing identifiable or trainable leaves the phone. The SDK default PII is off,
 *   no screenshot and no view hierarchy are attached (a screenshot of the session screen is
 *   a picture of the owner's weights), and the event loses `user`, `request` and `extra` on
 *   the way out. Console breadcrumbs are dropped: their messages are arbitrary app strings.
 * - **S4** an event names the installed build, from `expo-application` — the same source the
 *   Settings footer reads. A report that cannot be tied to one APK is the defect this
 *   feature exists to end.
 * - **S5** the DSN is injected per build, never committed: the repository is public and a
 *   leaked DSN spends the monthly quota. With no DSN the SDK is disabled, and the build
 *   preflight in `scripts/check-signing.sh` refuses to ship one that would report nowhere.
 */

/** The one variable a build injects. Documented in `.env.example` and the release runbook. */
export const DSN_ENV_VAR = 'EXPO_PUBLIC_SENTRY_DSN';

export type SentryOptionsInput = {
  dsn: string;
  appId: string | null | undefined;
  versionName: string | null | undefined;
  buildNumber: string | null | undefined;
  isDev: boolean;
};

/** Reads the DSN, trimmed. A blank value counts as absent, not as a configured build. */
export function readDsn(env: Record<string, string | undefined> = process.env): string {
  return (env[DSN_ENV_VAR] ?? '').trim();
}

/**
 * Sentry's release convention for mobile: `<package id>@<versionName>+<versionCode>`, which
 * is the same identity the phone shows in Settings. Each part is dropped when it cannot be
 * read rather than being filled with a placeholder: an invented value is worse than a short
 * one, because it looks authoritative.
 */
export function sentryRelease(input: {
  appId: string | null | undefined;
  versionName: string | null | undefined;
  buildNumber: string | null | undefined;
}): string | undefined {
  const { appId, versionName, buildNumber } = input;
  if (!appId) return undefined;
  const version = versionName ? `@${versionName}` : '';
  const build = buildNumber ? `+${buildNumber}` : '';
  return `${appId}${version}${build}`;
}

/** Drops the fields that can carry who the person is or what they were lifting. */
/** Fields that can carry who the person is, what they were lifting, or where they came from. */
const REDACTED_FIELDS = new Set(['user', 'request', 'extra']);

/** Returns a copy without those fields; the event the SDK handed us is left untouched. */
export function redactEvent(event: ErrorEvent): ErrorEvent {
  const kept = Object.entries(event).filter(([field]) => !REDACTED_FIELDS.has(field));
  return Object.fromEntries(kept) as ErrorEvent;
}

/** Console messages are app strings; every other category describes navigation or the UI. */
export function redactBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  return breadcrumb.category === 'console' ? null : breadcrumb;
}

export function buildSentryOptions(input: SentryOptionsInput): ReactNativeOptions {
  const dsn = input.dsn.trim();

  return {
    dsn: dsn || undefined,
    // `enabled: false` is the honest state of a build with no DSN: the SDK is a no-op
    // instead of holding a dead transport that silently drops every event.
    enabled: dsn.length > 0,
    release: sentryRelease(input),
    environment: input.isDev ? 'development' : 'production',
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableAutoSessionTracking: false,
    tracesSampleRate: 0,
    beforeSend: (event) => redactEvent(event),
    beforeBreadcrumb: (breadcrumb) => redactBreadcrumb(breadcrumb),
  };
}
