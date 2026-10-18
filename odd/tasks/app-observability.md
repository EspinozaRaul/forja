# app-observability

**Status**: IN PROGRESS — task 1 (version footer) landed, released in v1.0.9 and verified on the
device. Task 2 (Sentry) is **in implementation**: the SDK-side work lands with tests; the Sentry
account wiring and the device verification wait on the DSN and the auth token.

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
| T1 | — | Reconcile this document into the Specs/Tasks/Log shape, mirror in Engram, todo list | orchestrator | — |
| T2 | S2, S3, S4 | Pure observability module (options + redaction) with tests written first | inline | `feat(observability)` |
| T3 | S1, S4 | One init call, the root wrapped, and the error boundary reporting to Sentry | inline | `feat(observability)` |
| T4 | S6 | Metro config so every bundle carries a debug ID | inline | `chore(observability)` |
| T5 | S5, S6 | Preflight check for the DSN and the upload token; runbook and `.env` documentation | inline | `chore(release)` |
| T6 | S1, S6 | Sentry project wiring: plugin with org/project, auth token for the upload. **Waiting on the account data** | inline | `feat(observability)` |
| T7 | S7 | Device verification: install the build, trigger the crash, read the dashboard. **Waiting on T6 and the phone** | inline | — |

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

## The gate

`npx tsc --noEmit` clean and `npx jest` green, per the repo's standing rule. Every behaviour change
lands with a test that fails without it, and the parent observes the negative control.

## Out of scope, recorded

- The scroll defect on the start-session dialog is its own investigation
  (`odd/tasks/session-data-integrity.md` and the device measurements above). This feature exists
  because of it, but does not fix it.
- Analytics, product telemetry, session replay, tracing, profiling: not this feature (S2).
