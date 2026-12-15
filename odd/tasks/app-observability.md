# app-observability

**Status**: IN PROGRESS — task 1 (version footer) landed, released in v1.0.9 and verified on the
device. Task 2 (Sentry) is **landed on `feat/sentry-observability` and gate-green as measured on
2026-12-14** (`tsc --noEmit` exit 0; `jest` 672 passed, 4 skipped, 0 failed, nine consecutive clean
runs). **CLOSED 2026-12-15 — S7 verified on the device**: FORJA-2 in the `forja` project (
`Sentry verification: deliberate render crash`, `DebugCrashRoute`, release
`com.espinoza21.fitnesstracker@1.0.14+24`, 1 event). The branch has no PR yet and `main` is 41
commits behind it.

**Why this feature exists.** On 2026-10-01 the owner reported the start-session dialog and, with it,
the first question nobody could answer: **which build is on the phone**. Four published releases all
report `versionName 1.0.8` (codes 12–15) and Android's app-info screen shows only the name. So every
diagnostic conversation started with a guess, and a wrong guess costs a whole round trip through
GitHub. The second hole: a crash on that phone leaves no trace at all — no Sentry, no Crashlytics, and
the local build's R8 `mapping.txt` dies with EAS's temp directory, so a stack someone managed to send
would still be unreadable. The R8 incident of 2026-09-13 is the proof that this costs real days.

## Specs

- **S1 — Sentry, and only Sentry.** One crash SDK. No Crashlytics, no second dashboard, no new
  Google dependency for a feature Sentry already covers.
- **S2 — Errors only in this unit.** `tracesSampleRate: 0`: no performance tracing, no profiling, no
  session replay. The free tier is ~5k events/month and the purpose here is "a crash leaves a trace",
  not throughput analysis.
- **S3 — No PII leaves the phone.** Never an email, a routine name, an exercise, a weight, a rep
  count or a note. The SDK runs with `sendDefaultPii: false`, and the event is stripped before send:
  no `user`, no `request`, no `extra`; console breadcrumbs are dropped because their messages are
  arbitrary app strings.
- **S4 — An event names the exact installed build.** `release` comes from the **installed package**
  (`expo-application`'s `nativeApplicationVersion` / `nativeBuildVersion`), the same source the
  Settings footer reads. A report that cannot be tied to one APK is the defect this feature exists
  to end.
- **S5 — A build with no DSN must not pretend to report.** The DSN is injected per build
  (`EXPO_PUBLIC_SENTRY_DSN`, git-ignored, alongside the existing Supabase vars) because the repo is
  public and a leaked DSN burns the monthly quota. A missing DSN disables the SDK, and the standing
  preflight (`scripts/check-signing.sh`) must **fail** rather than let a silent build through.
- **S6 — Source maps reach Sentry for the release build.** An obfuscated stack reads normally, using
  the SDK's debug IDs plus the upload step. `SENTRY_AUTH_TOKEN` stays out of the repo.
- **S7 — Verified from a device build, not from a dev server.** A deliberate crash from an installed
  APK appears in the dashboard with a readable stack. Acceptance is the dashboard, not the code.

## Tasks

| ID | Specs | Task | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | — | Reconcile this document into the Specs/Tasks/Log shape, mirror in Engram, todo list | orchestrator | `8173cd6` |
| T2 | S2, S3, S4 | Pure observability module (options + redaction) with tests written first | inline | `257941b` |
| T3 | S1, S4 | One init call, the root wrapped, and the error boundary reporting to Sentry | inline | `257941b` |
| T4 | S6 | Metro config so every bundle carries a debug ID | inline | `257941b` |
| T5 | S5, S6 | Preflight refusal for a missing DSN; runbook documentation | inline | `c617c3e` |
| T5b | S5 | Verification round: the entry point narrowed to three functions, and the preflight taught Expo's env precedence | inline | `df712ef`, `76b5402` |
| T6 | S1, S6 | Sentry project wiring: org/project in the plugin, DSN and token in the owner's env files, the build wrapper that exports them, and the artifact check. **Done** | inline | `2802a76`, `ae4b5d1`, `c10a545`, `7b30996` |
| T7 | S7 | Device verification: install the build, trigger the crash, read the dashboard. **Waiting on T6 and the phone** | inline | — |

**Review slices.** The code of T2-T5b is `257941b..76b5402` — five commits whose authored size is well
under one review slice, so they read as one change. Note the branch: it was taken from
`fix/modal-scroll-and-actions`, which is **unmerged**, so a pull request from here would also carry
the 27 modal commits it descends from. Splitting that is the owner's call, not this document's.

## Decisions recorded: Sentry, and only Sentry

The owner first said "Sentry and Crashlytics". They are **not complementary** — both capture crashes
and errors and both ship a dashboard, so running both doubles the SDK, the native configuration and
the privacy surface for one function.

| | Sentry (`@sentry/react-native`) | Crashlytics (`@react-native-firebase/crashlytics`) |
| --- | --- | --- |
| Fit for this app | Purpose-built for apps; first-class Expo support | Standard **if the app already uses Firebase** |
| What it costs to start | one dependency and a DSN | a new Firebase project, `@react-native-firebase/app`, `google-services.json`, a config plugin and a native rebuild |
| Source maps / R8 | **Uploads them automatically**, so an obfuscated stack reads normally | Works, but the mapping upload is a separate step to wire |
| JS **and** native errors | Yes, plus breadcrumbs (the actions before the crash) | Yes, via the native crash reporter |
| Free tier | ~5k errors/month | Generous (Spark plan) |

**The deciding argument is the R8 wound**: Sentry's automatic source-map upload is the only one of the
two that closes that hole out of the box, and this app has no Firebase anywhere.

**Recorded, not built**: analytics and product telemetry are a different problem. Sentry is not that,
and nothing here should be stretched to make it do that.

## Task 1 — the version footer (landed, released, verified)

A discreet line at the bottom of `app/settings.tsx` naming the app, the `versionName` and the
`versionCode` of the **installed package**, read from `expo-application` (deliberately not
`expo-constants`, which resolves from the bundle manifest and can disagree with the binary).

`a85ee64` (the footer), `edb3371` (`1.0.9`), `ec83221` (the build's versionCode bump). Artifact
`build-1790873788953.apk`, verified by `scripts/check-signing.sh --apk`: `versionCode 16`,
`versionName 1.0.9`, published key `38E23AA3…`, R8 off, bundle hash different from code 15. Published
as the `v1.0.9` pre-release, `sha256 b3542aee…`. Settings then rendered `Versión 1.0.9 (compilación 16)`.

## Task 3 — device verification of the scroll, 2026-10-03 (closed the scroll question)

`adb pair` + mDNS got the phone connected with no cable. Two obstacles recorded because they recur:
**MIUI/HyperOS refuses `adb shell input tap`** with `INJECT_EVENTS` unless Developer options →
**"Depuración USB (ajustes de seguridad)"** is on (`uiautomator dump` and `screencap` work regardless);
and **`am start -a android.intent.action.VIEW -d "forja://routines"`** navigates without a tap.

Measured with a swipe inside the scrollable node: both code 15 and code 16 moved the list from
Elevación lateral · Peso muerto rumano · Remo en Barra T to Aperturas pecho · Remo sentado · Extensión
de pierna. So `829040e` is correct, code 15 did fix it, and the build the owner called broken was
code 14. The `Pressable`-around-`ScrollView` pattern in the other sites did not break this modal.

## Log

- **L1** — `continuemos con lo que teniamos pendiente` (2026-10-18, opening this session).
- **L2** — `Arrancamos Sentry (ítem 5)`: the owner's answer to the three-way choice left open when the
  modal-scroll thread turned out to be blocked on a disconnected phone. That thread is unchanged and
  still waits for the device; this feature is the next item on his list.
- **L0 (context, not verbatim)** — the feature was opened on 2026-10-01 with the report that the
  start-session dialog still did not scroll, which is the request task 1 answers. The exact wording
  was not preserved; the paraphrase above is not a quotable string.

### L3 — the implementation, and what the verification round changed (2026-10-19)

Tests first: the two suites were written before the module existed, so the RED was a missing module
(`__tests__/lib/observability/sentry-options.test.ts`, `__tests__/components/sentry-wiring.test.ts`),
and the boundary's reporting test was observed RED by removing the `captureRenderError` call — it
failed and nothing else did.

Gate after the first slice: `npx tsc --noEmit` clean, **76 suites / 646 tests** green (from 74/617).
After T5b: **77 suites / 663 tests**.

An independent verification round read the whole document and reported per spec. It found one real
gap and several advisories, all of which were fixed before the report:

1. **The S5 hole (fixed).** `@expo/env` gives `.env.local` and the `.production` files higher
   precedence than `.env`, so a build whose `.env.local` says `EXPO_PUBLIC_SENTRY_DSN=` while `.env`
   carries a real value ships with the SDK disabled — and the preflight, reading only `.env`, called
   that build healthy. `scripts/lib/env-file.sh` now resolves in Expo's order, with a behavioural
   test per case and a negative control (inverting the order fails exactly the four precedence
   cases).
2. **Parsing divergences (fixed).** `export KEY=value` and leading whitespace were accepted by Expo
   and missed by the preflight, which failed closed; both are covered now.
3. **Weak static guard (improved, not closed).** The wiring guard asserts the preflight's source text
   contains the failure message, which would still pass if that line were unreachable. The behaviour
   was verified by running the preflight (exit 1 unset, exit 0 with the escape hatch), and the env
   resolution now has a behavioural suite; the text assertion stays as a cheap tripwire.
4. **The entry point handed out the whole SDK (fixed).** `export { Sentry }` gave future callers
   `setUser` and `captureMessage`, which are ways around the redaction. It exports three functions
   now, and a guard pins it.
5. **Two wrong docblocks (fixed):** a `.env.example` that does not exist (the file was blocked by
   the local safety policy; the runbook documents both variables), and an understated description of
   `getSentryExpoConfig`.

### L4 — residuals, named rather than implied

- **T6** waits on the Sentry account: the DSN, the organization slug, the project slug and an auth
  token. The plugin is already in `app.json`; the upload only runs when `shouldSentryAutoUpload()`
  is true, which needs that data.
- **T7** waits on T6 and the phone. The probe proves a JS crash end to end; it does **not** prove a
  native crash (a SIGSEGV in the native layer), which is a different path in the SDK.
- The preflight still only **warns** about a missing upload token. It becomes a failure on the build
  that turns the upload on (T6), otherwise it would block builds that cannot upload anything yet.
- `@sentry/react-native` is pinned by Expo SDK 57 at `~7.11.0`, not the newest 8.x: `npx expo install`
  is the sanctioned path and that is the version the SDK's bundled-native-modules map names.
- Nothing here is a substitute for the owner's own check: acceptance is the dashboard (S7), and no
  local test can stand in for it.

### L5 — the Sentry account, 2026-10-19

The owner created the organization **`forja-s4`** and the project **`forja`**. Both are now in
`app.json` as plugin options (`2802a76`), with a guard that fails if `app.json` ever carries a DSN.

**The DSN works, and that was proven before spending a build.** A synthetic event posted straight to
the project's store endpoint returned `200` and an event id, so the next failure — if there is one —
belongs to the APK, not to the configuration. The event carries `release: forja@1.0.13+20` and the tag
`source: preflight-smoke-test`, and it can be deleted from the dashboard.

**The account also found a defect in this change** (`ae4b5d1`): the DSN the project hands out lives on
`o<org>.ingest.**us**.sentry.io`, and the preflight only accepted `…ingest.sentry.io`. Every build
would have warned that a correct DSN looked wrong. The check is now `looks_like_sentry_dsn`, which
accepts any `https://<key>@<host>.sentry.io/<project>` and tests both the accept and the reject side.

Still the owner's to do, because `.env` is a path this session's safety policy keeps read-only: paste
the DSN line into `.env`, and put the organization auth token in `.env.local`.

### L6 — the first v1.0.14 build failed, and why that was useful

The DSN and the token went into `.env` and `.env.local` (600, both git-ignored). The preflight then
said `SAFE TO BUILD` for both. The build still died, at 4m53s, after the JS was already bundled:

```text
Execution failed for task ':app:createBundleReleaseJsAndAssets_SentryUpload_…'
error: Auth token is required for this request. Please run `sentry-cli login` and try again!
```

**The cause is a difference between two processes, not a defect in the SDK.** Expo reads `.env*`
itself and inlines every `EXPO_PUBLIC_*` value into the bundle, so the app's configuration works
without exporting anything. The Sentry Gradle step is a separate process: it runs `sentry-cli` and
reads `SENTRY_AUTH_TOKEN` from the **environment** (`sentry.gradle:172`). A token that lives only in
`.env.local` is invisible there. The failure also lands at the worst moment — after five minutes of
work, with a message that names neither `.env.local` nor the wrapper.

`scripts/build-local.sh` closes it: it loads `.env`, `.env.production`, `.env.local` and
`.env.production.local` with `set -a` in Expo's precedence order, runs the preflight, and only then
calls `eas build --local`. `AGENTS.md`, the runbook and the preflight's own `SAFE TO BUILD` line now
name the wrapper, and `__tests__/scripts/check-signing-env.test.js` pins the four facts — including
that `.env.local` is ordered after `.env`, because the reverse would silently export the wrong value.

**Two measurements of mine were wrong, and both were the command rather than the file.** The token
is **191** characters, not 146: my `awk -F=` length check split the value on `=`, and Sentry tokens
contain one. And `android.versionCode` went back to 20, because the failed build never produced an
APK and its bumped 21 was never used by anything.

### L7 — v1.0.14 (code 22) built, and S6 proven

The wrapper build succeeded in 4m55s: `build-1792512763249.apk`, 96.8 MB, `versionCode 22`,
`versionName 1.0.14`, published key, R8 off, and the artifact check reports **the bundle carries the
crash reporter** (four matching lines).

**The source maps did upload, and my first reading of the API said they had not.** The build log is
unambiguous:

```text
> Uploaded files to Sentry
> Organization: forja-s4     > Projects: forja
> Release: com.espinoza21.fitnesstracker@1.0.14+22   > Dist: 22
> Upload type: artifact bundle
  index.android.bundle.map (debug id 5e4ae0e8-5f6e-4c26-8a98-5c09db0af731)
```

The mistake was the check, not the upload: I queried `/releases/` and found only the release my own
smoke event had created. This upload is an **artifact bundle keyed by debug id**, which is what the
`metro.config.js` serializer and the `--dist` pair are for, and it does not need a release row to
symbolicate — the debug id does the matching. The lesson is the same shape as the `grep -q` one
below: absence in a listing is not absence of the thing.

**Two defects the artifact checks had, both found by running them on a real APK:**

1. `--apk` announced "the bundle has no Sentry DSN" about a bundle that carried it four times:
   `grep -q` under `set -o pipefail` exits on the first match, `unzip` dies of SIGPIPE, and the
   pipeline reports 141. Fixed by counting matches, with a 2 MB fixture in the suite so the small
   fixture cannot hide it again.
2. The `SENTRY_AUTH_TOKEN` check warned where it should fail. It is a failure now: with the upload
   wired, a build that skips it ships unreadable stacks, and `FORJA_ALLOW_NO_SENTRY=1` remains the
   single explicit opt-out for both variables.

**Artifacts, so nobody installs the wrong one.** `build-1792512078479.apk` (code 21) was built by the
same JS and verified, but it is the build whose log I did not keep, and its upload cannot be
distinguished from code 22's. Install **`build-1792512763249.apk` (code 22)**. Both are gitignored.

**What is still not proven** is the only thing that counts (S7): the crash on the phone and the event
in the dashboard.

### L8 — the gate, re-measured (2026-12-14)

A session started from the 2026-09-22 handoff and nearly re-planned `db-integrity-foreign-keys` as
pending work. It is closed and merged (`92264cb`, 2026-09-27); the memo was stale, `docs/roadmap.md`
was right. The lesson is recorded in `docs/reference/opengym-guide.md` §10: read the repo, not the
memo.

Measured on `HEAD` = `7c6f890` (`feat/sentry-observability`):

- `npx tsc --noEmit` → exit 0.
- `npx jest` → **672 passed, 4 skipped, 0 failed** (77 suites), nine consecutive runs.
- Branch topology: `feat/sentry-observability` ⊃ `fix/modal-scroll-and-actions` (26 commits) ⊃
  `fix/release-v1.0.8` (2 commits). Exactly **0** commits of either stale branch are missing from it,
  so merging Sentry into `main` carries every unreleased fix — including the R8 regression (`4b6c399`)
  and the legacy-database startup fix (`92c1fc2`). Nothing was lost, and those two branches can go.

**One false red removed.** The four `check-signing.sh --apk` cases shell out to `aapt2` and
`apksigner`, which only exist where the Android SDK build-tools are installed; this machine has no
`~/Library/Android/sdk/build-tools` and no `ANDROID_HOME`, so three of them reported red on every gate
run. They now skip when the toolchain is absent (`__tests__/scripts/check-signing-env.test.js`,
`hasAndroidToolchain()` mirroring the script's own resolution) and print why, so a machine that loses
its build-tools is told instead of silently dropping coverage. The fourth was a **vacuous green**
before: it asserted that two strings are *absent*, which the early failure also satisfied.

**One flake, observed once and not reproduced.** The first run after editing that test file reported
`1 failed`; nine further runs were clean. No failing test name was captured, and it did not recur, so
it is recorded as an observation rather than a defect. If it returns, the first suspect is a
timing-sensitive case, not the guard.

### L9 — S7 verified on the device (2026-12-15)

**FORJA-2** in project `forja`: `Sentry verification: deliberate render crash`,
`DebugCrashRoute(app/debug/crash)`, release `com.espinoza21.fitnesstracker@1.0.14+24`, one event.
Built `build-1797336101270.apk` (versionCode 24), installed over the published key, crash forced on
mobile data (`forja://debug/crash?confirm=1`). Source maps uploaded (artifact bundle, debug id
`8dbe636f-d4d5-4806-9718-ce6864eb3c44`).

**Why it had never worked: the DSN was never inlined.** `initSentry()` called `readDsn()` with no
argument, and `readDsn` read `env[DSN_ENV_VAR]` — a dynamic lookup. Expo's babel preset inlines
`process.env.EXPO_PUBLIC_*` only as a static member expression, so the bundle shipped with
`process.env` empty: `dsn: ''`, `enabled: false`, a silent no-op. Evidence: the bundle carried
`o4512289185398784.ingest.us.sentry.io` **zero** times. Fixed by passing
`{ EXPO_PUBLIC_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN }` from `sentry.ts`.

**The artifact check passed on a false positive for the same reason:** it grepped `sentry.io`, which
any bundle carrying the SDK contains (its own documentation example, `o447951.ingest.sentry.io` in
`@sentry/react-native`). It now greps the configured DSN's **host**; on the old APK it correctly
prints `the bundle has no Sentry DSN`.

**Also fixed on the way:** `scripts/check-signing.sh` read the keystore fingerprint with keytool,
which under the build shell's locale died with a Spanish-JDK-26
`MissingFormatArgumentException: Format specifier '%2$s'` and reported "wrong password". Now runs
`keytool -J-Duser.language=en`.

**Not this:** the 403 from `sentry.io` on 2026-12-14 was the owner's network; the phone's LTE never
had it (a browser on 4G loaded sentry.io fine).

**Slice boundary (2026-12-15).** The branch `feat/sentry-observability` carries 44 commits / ~3,860
authored lines since `origin/main` and holds five features (Sentry, intensity-method-lockout,
session-data-integrity units 1 and 3, the scroll/keyboard fixes, the release tooling). Delivery
strategy: one PR, reviewed as a whole, with the closeout commits `08ae3f4` (deps),
`862df4a` (tests) and `bae1e54` (observability) before this documentation commit.

## The gate

`npx tsc --noEmit` clean and `npx jest` green, per the repo's standing rule. Every behaviour change
lands with a test that fails without it, and the parent observes the negative control.

## Out of scope, recorded

- The scroll defect on the start-session dialog is its own investigation
  (`odd/tasks/session-data-integrity.md` and the device measurements above). This feature exists
  because of it, but does not fix it.
- Analytics, product telemetry, session replay, tracing, profiling: not this feature (S2).
