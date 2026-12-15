const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Covers the env resolution the release preflight depends on
 * (`scripts/lib/env-file.sh` → `scripts/check-signing.sh`).
 *
 * Why it has its own suite. The preflight decides whether a build ships with crash reporting
 * on, and it does it by reading the same files Expo reads. If the two disagree, the
 * preflight says "ok" about a build that reports nowhere — the silent failure of spec S5. The
 * parsing is where they can disagree: precedence between `.env`, `.env.local` and the
 * `.production` files, an `export ` prefix, quotes, a trailing comment, a name defined twice.
 *
 * The cases below were reconstructed from Expo's own loader (`@expo/env` → dotenv) and from
 * a verification round that proved `.env.local` wins over `.env`. Nothing here needs a phone,
 * a keystore or a build.
 */

const ROOT = path.join(__dirname, '..', '..');
const LIB = path.join(ROOT, 'scripts', 'lib', 'env-file.sh');
const PREFLIGHT = path.join(ROOT, 'scripts', 'check-signing.sh');
const GITIGNORE = path.join(ROOT, '.gitignore');

const MANAGED = ['EXPO_PUBLIC_SENTRY_DSN', 'SENTRY_AUTH_TOKEN'];

/**
 * Whether the `--apk` suite can run at all.
 *
 * Its cases shell out to the real `aapt2` and `apksigner` to read the bundle out of a fake
 * APK, and those binaries only exist where the Android SDK build-tools are installed. On a
 * machine that never built an APK locally the script answers `cannot check the artifact` —
 * a fact about the machine, not a regression — and reporting it as three red tests hides the
 * real failures behind noise nobody will investigate twice.
 *
 * The resolution mirrors `scripts/check-signing.sh` so the guard cannot disagree with the
 * script it guards: `ANDROID_HOME`, else `ANDROID_SDK_ROOT`, else the macOS default path.
 */
function hasAndroidToolchain() {
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(os.homedir(), 'Library', 'Android', 'sdk');
  const tools = path.join(sdk, 'build-tools');
  let versions = [];
  try {
    versions = fs.readdirSync(tools);
  } catch {
    return false;
  }
  return versions.some(
    (version) =>
      fs.existsSync(path.join(tools, version, 'aapt2')) &&
      fs.existsSync(path.join(tools, version, 'apksigner')),
  );
}

const TOOLCHAIN = hasAndroidToolchain();
// Same body, different registrar: skipped rather than red, and never silently, so a machine
// that lost its build-tools is told why the coverage went away.
const describeApk = TOOLCHAIN ? describe : describe.skip;
if (!TOOLCHAIN) {
  console.warn(
    'check-signing-env: skipping the --apk cases, no aapt2/apksigner in the Android SDK build-tools.',
  );
}

/** The ambient environment minus the variables under test, so the machine cannot leak in. */
function cleanEnv() {
  const env = { ...process.env };
  for (const name of MANAGED) delete env[name];
  return env;
}

/** Writes a scratch directory holding the given env files. */
function scratchWith(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forja-env-'));
  for (const [name, contents] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), contents);
  }
  return dir;
}

/** Resolves a variable with `dir` as the working directory, the way the preflight does. */
function resolve(name, files, overrides = {}) {
  const dir = scratchWith(files);
  return execFileSync(
    'bash',
    ['-c', `. "${LIB}" && resolve_env_var "${name}"`],
    { cwd: dir, env: { ...cleanEnv(), ...overrides }, encoding: 'utf8' },
  );
}

const DSN = 'https://key@o4507.ingest.sentry.io/4507';

describe('resolve_env_var', () => {
  it('reads a plain definition', () => {
    expect(resolve('EXPO_PUBLIC_SENTRY_DSN', { '.env': `EXPO_PUBLIC_SENTRY_DSN=${DSN}\n` })).toBe(
      DSN,
    );
  });

  it('reads nothing when no file defines the name', () => {
    expect(resolve('EXPO_PUBLIC_SENTRY_DSN', { '.env': 'OTHER=1\n' })).toBe('');
  });

  it('lets the shell win over every file', () => {
    const value = resolve(
      'EXPO_PUBLIC_SENTRY_DSN',
      { '.env': 'EXPO_PUBLIC_SENTRY_DSN=from-file\n', '.env.local': 'EXPO_PUBLIC_SENTRY_DSN=x\n' },
      { EXPO_PUBLIC_SENTRY_DSN: 'from-shell' },
    );
    expect(value).toBe('from-shell');
  });

  describe('precedence, which is where the preflight and the bundle can disagree', () => {
    it('lets .env.local overrule .env', () => {
      const value = resolve('EXPO_PUBLIC_SENTRY_DSN', {
        '.env': `EXPO_PUBLIC_SENTRY_DSN=${DSN}\n`,
        '.env.local': 'EXPO_PUBLIC_SENTRY_DSN=from-local\n',
      });
      expect(value).toBe('from-local');
    });

    it('treats a name defined as empty by the higher-precedence file as absent', () => {
      // The regression this exists for: `.env` carries a real DSN, `.env.local` blanks it,
      // Expo ships a build with the SDK disabled, and a preflight that read only `.env`
      // would call that build healthy.
      const value = resolve('EXPO_PUBLIC_SENTRY_DSN', {
        '.env': `EXPO_PUBLIC_SENTRY_DSN=${DSN}\n`,
        '.env.local': 'EXPO_PUBLIC_SENTRY_DSN=\n',
      });
      expect(value).toBe('');
    });

    it('puts .env.production.local above .env.local', () => {
      const value = resolve('EXPO_PUBLIC_SENTRY_DSN', {
        '.env.local': 'EXPO_PUBLIC_SENTRY_DSN=from-local\n',
        '.env.production.local': 'EXPO_PUBLIC_SENTRY_DSN=from-production-local\n',
      });
      expect(value).toBe('from-production-local');
    });

    it('puts .env.local above .env.production', () => {
      const value = resolve('EXPO_PUBLIC_SENTRY_DSN', {
        '.env.production': 'EXPO_PUBLIC_SENTRY_DSN=from-production\n',
        '.env.local': 'EXPO_PUBLIC_SENTRY_DSN=from-local\n',
      });
      expect(value).toBe('from-local');
    });

    it('puts .env.production above .env', () => {
      const value = resolve('EXPO_PUBLIC_SENTRY_DSN', {
        '.env': 'EXPO_PUBLIC_SENTRY_DSN=from-env\n',
        '.env.production': 'EXPO_PUBLIC_SENTRY_DSN=from-production\n',
      });
      expect(value).toBe('from-production');
    });
  });

  describe('the shapes a hand-written env file actually uses', () => {
    it('accepts an `export ` prefix and leading whitespace', () => {
      expect(
        resolve('EXPO_PUBLIC_SENTRY_DSN', { '.env': `export EXPO_PUBLIC_SENTRY_DSN=${DSN}\n` }),
      ).toBe(DSN);
      expect(
        resolve('EXPO_PUBLIC_SENTRY_DSN', { '.env': `  EXPO_PUBLIC_SENTRY_DSN=${DSN}\n` }),
      ).toBe(DSN);
    });

    it('strips surrounding quotes and a trailing comment', () => {
      expect(
        resolve('EXPO_PUBLIC_SENTRY_DSN', { '.env': `EXPO_PUBLIC_SENTRY_DSN="${DSN}"\n` }),
      ).toBe(DSN);
      expect(
        resolve('EXPO_PUBLIC_SENTRY_DSN', { '.env': `EXPO_PUBLIC_SENTRY_DSN=${DSN} # prod\n` }),
      ).toBe(DSN);
    });

    it('keeps a value that contains an equals sign', () => {
      const value = resolve('SENTRY_AUTH_TOKEN', { '.env.local': 'SENTRY_AUTH_TOKEN=a=b=c\n' });
      expect(value).toBe('a=b=c');
    });

    it('lets the last definition of a name win, as dotenv does', () => {
      const value = resolve('EXPO_PUBLIC_SENTRY_DSN', {
        '.env': 'EXPO_PUBLIC_SENTRY_DSN=first\nEXPO_PUBLIC_SENTRY_DSN=second\n',
      });
      expect(value).toBe('second');
    });

    it('is not confused by a name that merely starts the same', () => {
      const value = resolve('EXPO_PUBLIC_SENTRY_DSN', {
        '.env': 'EXPO_PUBLIC_SENTRY_DSN_OTHER=nope\n',
      });
      expect(value).toBe('');
    });

    it('reads a CRLF file', () => {
      expect(
        resolve('EXPO_PUBLIC_SENTRY_DSN', { '.env': `EXPO_PUBLIC_SENTRY_DSN=${DSN}\r\n` }),
      ).toBe(DSN);
    });

    it('touches nothing: sourcing the library runs no preflight', () => {
      const dir = scratchWith({});
      // `check-signing.sh` exits non-zero and prints a whole report when sourced; the library
      // must be inert, which this asserts by requiring the call to succeed silently.
      expect(
        execFileSync('bash', ['-c', `. "${LIB}" && echo sourced`], {
          cwd: dir,
          env: cleanEnv(),
          encoding: 'utf8',
        }).trim(),
      ).toBe('sourced');
    });
  });

  describe('the preflight and the repository around it', () => {
    const preflight = fs.readFileSync(PREFLIGHT, 'utf8');

    it('resolves the DSN and the token through the shared reader', () => {
      expect(preflight).toContain('lib/env-file.sh');
      expect(preflight).toMatch(/resolve_env_var EXPO_PUBLIC_SENTRY_DSN/);
      expect(preflight).toMatch(/resolve_env_var SENTRY_AUTH_TOKEN/);
      // Reading `.env` by hand is the defect this replaced.
      expect(preflight).not.toMatch(/grep -E '\^EXPO_PUBLIC_SENTRY_DSN='/);
    });

    it('keeps every file the reader trusts out of git', () => {
      const ignore = fs.readFileSync(GITIGNORE, 'utf8');
      for (const rule of ['.env', '.env*.local', '.env.production']) {
        expect(ignore).toContain(rule);
      }
    });
  });
});

describe('looks_like_sentry_dsn', () => {
  /** Runs the predicate and reports only whether it passed, the way the preflight uses it. */
  const accepts = (value) =>
    spawnSync('bash', ['-c', `. "${LIB}" && looks_like_sentry_dsn "$1"`, 'bash', value], {
      env: cleanEnv(),
    }).status === 0;

  it('accepts the classic host', () => {
    expect(accepts('https://abc123@o1234.ingest.sentry.io/5678')).toBe(true);
  });

  it('accepts a regional host, which is what a project created today gets', () => {
    // The regression this exists for: the first version of the check only knew
    // `<org>.ingest.sentry.io`, so a correct DSN on `<org>.ingest.us.sentry.io` produced
    // "this does not look like a Sentry DSN" on every build — and a warning that cries wolf
    // is how a real one gets ignored.
    expect(accepts('https://abc123@o1234.ingest.us.sentry.io/5678')).toBe(true);
    expect(accepts('https://abc123@o1234.ingest.de.sentry.io/5678')).toBe(true);
  });

  it('rejects what is not a DSN', () => {
    expect(accepts('')).toBe(false);
    expect(accepts('not-a-dsn')).toBe(false);
    expect(accepts('abc123@sentry.io/5678')).toBe(false);
    expect(accepts('http://abc123@o1234.ingest.sentry.io/5678')).toBe(false);
    expect(accepts('https://abc123@o1234.ingest.sentry.io')).toBe(false);
  });

  it('is used by the preflight instead of an inline glob', () => {
    expect(fs.readFileSync(PREFLIGHT, 'utf8')).toContain('looks_like_sentry_dsn "$dsn"');
  });
});

describeApk('check-signing.sh --apk: is the reporter inside the bundle?', () => {
  /**
   * `EXPO_PUBLIC_*` values are inlined at bundle time, so a DSN that lives in `.env` but never
   * reached the JS is a build that reports nowhere — and nothing on the outside shows it. These
   * cases build a throwaway archive with the same shape as a real APK, against a throwaway copy
   * of the script, so both answers are covered without a phone, the Android SDK, or this
   * machine's own `.env` (which is exactly what made the first version of these tests lie).
   */
  function scratchRepo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forja-preflight-'));
    fs.mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
    fs.copyFileSync(PREFLIGHT, path.join(dir, 'scripts', 'check-signing.sh'));
    fs.copyFileSync(LIB, path.join(dir, 'scripts', 'lib', 'env-file.sh'));
    return dir;
  }

  function fakeApk(bundleContents) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forja-apk-'));
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'assets', 'index.android.bundle'), bundleContents);
    const apk = path.join(dir, 'probe.apk');
    execFileSync('zip', ['-qr', apk, 'assets'], { cwd: dir });
    return apk;
  }

  const run = (apk, envFiles = {}, overrides = {}) => {
    const repo = scratchRepo();
    for (const [name, contents] of Object.entries(envFiles)) {
      fs.writeFileSync(path.join(repo, name), contents);
    }
    return spawnSync('bash', [path.join(repo, 'scripts', 'check-signing.sh'), '--apk', apk], {
      cwd: repo,
      env: { ...cleanEnv(), ...overrides },
      encoding: 'utf8',
    }).stdout;
  };

  const CONFIGURED = { '.env': 'EXPO_PUBLIC_SENTRY_DSN=https://key@o1.ingest.us.sentry.io/2\n' };

  it('reports that the bundle carries the reporter', () => {
    const apk = fakeApk('var dsn="https://key@o1.ingest.us.sentry.io/2";');
    expect(run(apk, CONFIGURED)).toContain('the bundle carries the crash reporter');
  });

  it('warns instead of passing silently when the bundle does not carry it', () => {
    const apk = fakeApk('var nothing = 1;');
    const output = run(apk, CONFIGURED);
    expect(output).toContain('the bundle has no Sentry DSN');
    expect(output).not.toContain('the bundle carries the crash reporter');
  });

  it('still finds the reporter in a bundle the size of a real one', () => {
    // Regression: this check was written with `grep -q` under `set -o pipefail`. On a real
    // 96 MB bundle the quiet grep exits on the first match, `unzip` dies of SIGPIPE, the
    // pipeline reports 141, and the check announced "no DSN" about an APK that had four.
    // A small fixture reads to completion and hides it, so the padding is the point.
    const apk = fakeApk(
      'var dsn="https://key@o1.ingest.us.sentry.io/2";\n' + 'x'.repeat(2 * 1024 * 1024),
    );
    expect(run(apk, CONFIGURED)).toContain('the bundle carries the crash reporter');
  });

  it('says nothing about crash reporting when no DSN is configured', () => {
    // An A/B against an APK built before the reporter existed must still be checkable.
    const apk = fakeApk('var dsn="https://key@o1.ingest.us.sentry.io/2";');
    const output = run(apk);
    expect(output).not.toContain('crash reporter');
    expect(output).not.toContain('no Sentry DSN');
  });
});

describe('scripts/build-local.sh', () => {
  /**
   * The wrapper exists because of a build that failed *after* bundling: the Sentry Gradle step
   * reads `SENTRY_AUTH_TOKEN` from the environment, and a token that lives only in `.env.local`
   * is invisible to it. These assertions keep the wrapper (a) exporting the files, (b) running
   * the preflight first, and (c) the one command the docs and the preflight name — because the
   * failure mode of forgetting it is a ten-minute build that dies at the end.
   */
  const BUILD = path.join(ROOT, 'scripts', 'build-local.sh');
  const source = fs.readFileSync(BUILD, 'utf8');

  it('exports the env files, lowest precedence first so the highest wins', () => {
    expect(source).toContain('set -a');
    const loopLine = source.split('\n').find((line) => line.includes('for file in'));
    expect(loopLine).toBeTruthy();

    let previous = -1;
    for (const name of ['.env', '.env.production', '.env.local', '.env.production.local']) {
      const at = loopLine.indexOf(name);
      expect(at).toBeGreaterThan(previous);
      previous = at;
    }
  });

  it('runs the preflight before the build, never after or around it', () => {
    expect(source.indexOf('scripts/check-signing.sh')).toBeGreaterThan(-1);
    expect(source.indexOf('scripts/check-signing.sh')).toBeLessThan(source.indexOf('eas-cli'));
  });

  it('is executable', () => {
    expect(fs.statSync(BUILD).mode & 0o111).toBeTruthy();
  });

  it('is the command the docs and the preflight name', () => {
    expect(fs.readFileSync(PREFLIGHT, 'utf8')).toContain('scripts/build-local.sh');
    for (const doc of ['docs/release-runbook.md', 'AGENTS.md']) {
      expect(fs.readFileSync(path.join(ROOT, doc), 'utf8')).toContain('scripts/build-local.sh');
    }
  });
});
