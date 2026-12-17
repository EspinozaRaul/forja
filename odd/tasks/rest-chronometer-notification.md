# rest-chronometer-notification

**Status**: IMPLEMENTED on `feat/rest-chronometer` — T1–T4 landed, Kotlin compiled in a real local
build (`:rest-chronometer:compileReleaseKotlin`, autolinked as `rest-chronometer (0.1.0)`, build
successful), gate `tsc` 0 and **86 suites / 716 passed**. **Pending: visual proof on the device**
(rest timer running → the notification ticks in the shade).

**Branch** `feat/rest-chronometer` from `main` @ `579eb4d`. `app.json` `versionCode` is 26 (the
build that compiled the module).

**Why it exists.** The rest timer only notifies when it finishes. The owner asked for the timer
itself to be visible outside the app: *"cuando sea que el temporizador se marque en las
notificaciones que yo no tenga que entrar a la app para verla. Cómo va el cronómetro, sino que se
marque afuera del teléfono corriendo como una notificación"* (2026-12-15).

**Why a native module and not `expo-notifications`.** The JS API of `expo-notifications` (57.x)
exposes `sticky` (→ `setOngoing`) and `autoDismiss`, but no `setUsesChronometer` /
`setChronometerCountDown`: grep over `node_modules/expo-notifications/android/src` matches
`setOngoing(content.isSticky)` and nothing else. A notification that *ticks* needs the Android
chronometer flags, so a small local Expo module is the only way.

## Specs

- **S1 — Live countdown.** While a rest is counting down, an Android notification shows the remaining
  time as a live, big (≥ 32sp) chronometer in a custom `RemoteViews` layout
  (`RemoteViews.setChronometer` + `RemoteViews.setChronometerCountDown`), ticking without opening the
  app.
- **S2 — Ongoing and quiet.** The notification is ongoing (`setOngoing(true)`) and does not alert
  again on update (`setOnlyAlertOnce(true)`); it uses the existing channel `rest-timer` so the
  permission and sound settings are the ones the app already asks for.
- **S3 — It disappears when the rest does.** Rest ends, skip, restart, session completed, session
  discarded, hardware-back save/exit, or `RestTimer` unmounts → the chronometer notification is
  cancelled.
- **S4 — The finished alert still fires.** The existing scheduled "descanso terminado" notification
  is unchanged.
- **S5 — Nothing crashes where the module is absent.** iOS, Expo Go and web have no Android module:
  the JS wrapper no-ops and the app behaves exactly as today.
- **S6 — Small icon resolution is the SDK's, not an invented resource.** Use the same fallback
  `expo-notifications` uses (`expo.modules.notifications.default_notification_icon` metadata when
  present, otherwise the application icon), so the build cannot miss a drawable.

## Tasks

- **T1** — `modules/rest-chronometer/`: `expo-module.config.json` (platforms: ["android"]), android
  Gradle, and a Kotlin `RestChronometerModule` exposing `show(endTimestampMs: Double, title: String,
  body: String)` and `hide()`. `package.json` gains `expo.autolinking.nativeModulesDir: "modules"`
  (merge into the existing `expo` block — it already holds `install.exclude`).
- **T2** — `lib/notifications/rest-chronometer.ts`: `showRestChronometer(...)` / `hideRestChronometer()`
  wrapping `requireNativeModule` in try/catch so absence is a no-op.
- **T3** — wire `RestTimer`: show on start/restart, hide on complete/skip/cancel/unmount; the session
  screen's existing `cancelRestNotification()` call sites hide it too.
- **T4** — tests for the wrapper and the wiring; gate.

## Log

### L1 — the request (2026-12-15)

> cuando sea que el temporizador se marque en las notificaciones que yo no tenga que entrar a la app
> para verla. Cómo va el cronómetro, sino que se marque afuera del teléfono corriendo como una
> notificación

### L2 — implemented (2026-12-15)

- `modules/rest-chronometer/`: Android-only local Expo module (`expo-module.config.json`, Gradle,
  `RestChronometerModule.kt`). `show(endTimestampMs, title, body)` posts an ongoing, only-alert-once
  `NotificationCompat` on channel `rest-timer` with `setUsesChronometer(true)`,
  `setChronometerCountDown(true)`, `setWhen(endTimestampMs)`; `hide()` cancels by fixed id. Small
  icon resolved like `ExpoNotificationBuilder`: meta-data
  `expo.modules.notifications.default_notification_icon`, else the application icon.
- `package.json`: `expo.autolinking.nativeModulesDir: "modules"` (merged beside `install.exclude`).
- `lib/notifications/rest-chronometer.ts`: `showRestChronometer` / `hideRestChronometer` via
  `requireOptionalNativeModule('RestChronometer')` — no-op when absent (iOS, Expo Go, web, jest).
- `components/RestTimer.tsx`: shows after the channel exists (after `scheduleRestNotification`) on
  start/restart/adjust; hides on cancel, skip, adjust-to-zero, completion and unmount.
- `app/session/[id].tsx`: hides alongside the four existing `cancelRestNotification()` sites.
- Tests: `__tests__/lib/rest-chronometer.test.ts` (wrapper present/absent/throwing),
  `__tests__/components/rest-timer-chronometer.test.tsx`,
  `__tests__/components/session-rest-chronometer.test.tsx` — all red before the implementation.
- Build: first run failed `:rest-chronometer:compileReleaseKotlin` (early-return inferred type); fixed
  with `?.let`. Second run: `BUILD SUCCESSFUL in 2m 55s`, autolinked `rest-chronometer (0.1.0)`.
- **Not proven yet**: that it ticks on the phone. That is S1 and needs one rest timer running.

### L3 — big number feedback and custom layout (2026-12-16)

**Feedback (tested on device, Android 16):** the chronometer ticks, but the numbers are too small.
`NotificationCompat.Builder.setUsesChronometer(true)` renders in the standard `notification_time`
timestamp line (~12sp), so the countdown is hard to read.

**Change:**
- New layout `modules/rest-chronometer/android/src/main/res/layout/rest_chronometer_notification.xml`:
  `rest_chronometer_time` (`36sp`, `sans-serif-medium`/bold, `fontFeatureSettings="tnum"`),
  `rest_chronometer_title` (12sp eyebrow from `title`), `rest_chronometer_label` (14sp label from
  `body`); theme attributes for color, 16dp horizontal / 12dp vertical padding.
- `RestChronometerModule.kt`: builds a `RemoteViews` for that layout,
  `views.setChronometer(R.id.rest_chronometer_time, SystemClock.elapsedRealtime() +
  (endTimestampMs - now).coerceAtLeast(0), null, true)`,
  `views.setChronometerCountDown(R.id.rest_chronometer_time, true)`, and sets the title/label texts.
  Builder keeps the small icon, channel `rest-timer`, `setContentTitle`/`setContentText`,
  `setOngoing(true)`, `setOnlyAlertOnce(true)`; adds `DecoratedCustomViewStyle`,
  `setCustomContentView` and `setCustomBigContentView`. Removed the builder's
  `setUsesChronometer(true)` / `setChronometerCountDown(true)` (and the now-unused `setWhen`) so the
  standard timestamp line does not duplicate or compete with the custom chronometer.
- JS contract unchanged (`show(endTimestampMs, title, body)` / `hide()`).
