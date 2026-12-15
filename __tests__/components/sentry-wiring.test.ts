import fs from 'node:fs';
import path from 'node:path';

/**
 * Guards the wiring of the Sentry SDK: `app/_layout.tsx`, `components/ErrorBoundary.tsx`,
 * `metro.config.js`, `app/debug/crash.tsx` and the build preflight.
 *
 * These are structural assertions for the same reason as `__tests__/components/
 * settings-version-footer.test.ts`: the root layout is not extractable, and what matters
 * here is not how the code looks but that the SDK is started exactly once, before anything
 * can crash, that a render crash reaches it, and that a build with no DSN cannot leave the
 * machine looking healthy.
 */

const ROOT = path.join(__dirname, '..', '..');
const LAYOUT = path.join(ROOT, 'app', '_layout.tsx');
const BOUNDARY = path.join(ROOT, 'components', 'ErrorBoundary.tsx');
const INIT = path.join(ROOT, 'lib', 'observability', 'sentry.ts');
const METRO = path.join(ROOT, 'metro.config.js');
const CRASH_ROUTE = path.join(ROOT, 'app', 'debug', 'crash.tsx');
const PREFLIGHT = path.join(ROOT, 'scripts', 'check-signing.sh');
const PACKAGE = path.join(ROOT, 'package.json');
const APP_JSON = path.join(ROOT, 'app.json');

const read = (file: string) => fs.readFileSync(file, 'utf8');

describe('Sentry wiring', () => {
  it('starts the SDK once, at module scope, before the tree renders', () => {
    const source = read(LAYOUT);

    expect(source.match(/initSentry\(\)/g)).toHaveLength(1);
    expect(source).toMatch(/from '\.\.\/lib\/observability\/sentry'/);
    // Module scope, not an effect: an error thrown by the first render has to be
    // reportable, and an effect that has not run yet cannot report it.
    expect(source.indexOf('initSentry()')).toBeLessThan(source.indexOf('export default'));
    expect(source).not.toMatch(/useEffect\(\s*\(\)\s*=>\s*\{[^}]*initSentry/);
  });

  it('wraps the root component the router mounts, without handing out the SDK', () => {
    expect(read(LAYOUT)).toMatch(/export default wrapRoot\(/);
    // The entry point exposes three narrow functions. Re-exporting the SDK namespace would
    // hand future code `setUser` and `captureMessage`, which are ways around the redaction
    // this feature is built on.
    expect(read(INIT)).not.toMatch(/export \{?\s*Sentry/);
    expect(read(INIT)).not.toMatch(/export \* from/);
  });

  it('reports a render crash from the app error boundary', () => {
    const source = read(BOUNDARY);

    expect(source).toMatch(/from '\.\.\/lib\/observability\/sentry'/);
    // The boundary is the only place that sees a render crash with its component stack;
    // the SDK's own native handler never receives it.
    expect(source.match(/componentDidCatch/g)).toHaveLength(1);
    expect(source).toMatch(/captureRenderError\(/);
    expect(source).toContain('componentStack');
  });

  it('ships a crash route that only crashes on an explicit confirmation', () => {
    const source = read(CRASH_ROUTE);

    expect(source).toContain("confirm === '1'");
    expect(source).toMatch(/throw new Error/);
    // Reachable by deep link from adb, unreachable by tapping anything in the app.
    expect(source).toMatch(/Redirect/);
    expect(source).not.toMatch(/router\.(push|navigate)\(['"]\/debug\/crash/);
  });

  it('gives every bundle a debug id, which is what ties a stack to its source map', () => {
    expect(read(METRO)).toContain('getSentryExpoConfig');
  });

  it('declares the SDK as a runtime dependency', () => {
    const pkg = JSON.parse(read(PACKAGE));
    expect(pkg.dependencies['@sentry/react-native']).toBeTruthy();
  });

  it('names the Sentry project in the build config, and no DSN', () => {
    const app = JSON.parse(read(APP_JSON));
    const plugin = (app.expo.plugins as unknown[][]).find(
      (entry) => Array.isArray(entry) && String(entry[0]).startsWith('@sentry/react-native'),
    );
    expect(plugin).toBeTruthy();

    const options = (plugin?.[1] ?? {}) as Record<string, unknown>;
    // The upload step needs to know where to send the maps; these two are not secrets.
    expect(options.organization).toBe('forja-s4');
    expect(options.project).toBe('forja');
    // The DSN is injected per build (S5): committing one here would publish it, and this
    // repository is public.
    expect(options.dsn).toBeUndefined();
    expect(read(APP_JSON)).not.toMatch(/ingest\.sentry\.io/);
  });

  it('reads the SDK from one entry point, so the redaction cannot be bypassed', () => {
    for (const file of [LAYOUT, BOUNDARY]) {
      expect(read(file)).not.toMatch(/from '@sentry\/react-native'/);
    }
    expect(read(INIT)).toMatch(/from '@sentry\/react-native'/);
  });

  it('fails the preflight when a build would ship with crash reporting off', () => {
    const source = read(PREFLIGHT);

    expect(source).toContain('EXPO_PUBLIC_SENTRY_DSN');
    // `fail`, not `warn`: an APK with no DSN is indistinguishable from a working one
    // until the crash that never arrives.
    expect(source).toMatch(/fail "EXPO_PUBLIC_SENTRY_DSN is unset/);
    // The upload step is wired now, so a missing token is not a warning: the Gradle step would
    // fail the build anyway, and skipping it ships stacks nobody can read.
    expect(source).toMatch(/fail "SENTRY_AUTH_TOKEN is unset/);
  });

  it('lets a build without crash reporting through only when it is said out loud', () => {
    const source = read(PREFLIGHT);
    expect(source).toContain('FORJA_ALLOW_NO_SENTRY');
  });
});
