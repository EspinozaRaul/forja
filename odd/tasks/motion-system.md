# motion-system

**Status**: IMPLEMENTED on `feat/motion-system` (from `main` @ `579eb4d`) — T1–T4 landed, gate
`tsc` 0 and **84 suites / 710 passed**. Pending: merge PR.

**Why it exists.** The owner asked how openGym gets its visual polish and wanted the same quality of
motion in Forja: *"el tema de animaciones… la estética… para entender cómo lo hacen y cómo nosotros
poder hacerlo para que tengamos una mejor estética visual"* (2026-12-15).

What openGym does (measured in `frontend/src/index.css`, 4 975 lines): one CSS file holds ~96 design
tokens including two motion variables (`--fast`, `--ease`); durations cluster at **120 / 160 / 180 /
220 ms**; two easings (`ease`, `cubic-bezier(.23,1,.32,1)`, `cubic-bezier(.32,.72,0,1)`); ~20 named
`@keyframes` tied to moments (pop, countpop, setrec-pop, burst); **21 `prefers-reduced-motion`**
rules including a global `*{animation:none!important}`; and design tests (`design-review`,
`a11y-contrast-transparency`, `color-mix fallback`) that make the system an assertion, not a taste.

Forja today: `lib/constants/config.ts` holds `ANIMATION_CONFIG` with ad-hoc numbers (200, 250, 300,
50) outside the themed tokens; `lib/theme/tokens.ts` has colours/spacing/fonts and no motion; one
`withTiming` (ProgressionBubble) and two `FadeIn*` entering animations; **no reduced-motion handling
anywhere**. Reanimated 4.5.1 exports `ReducedMotionConfig`, `ReduceMotion`, `useReducedMotion` and
`Easing.bezier`.

## Specs

- **S1 — One motion source of truth.** `lib/theme/motion.ts` exports `motion` with
  `duration: { fast: 120, base: 160, slow: 220, list: 300 }` and
  `easing: { out: [0.23, 1, 0.32, 1], inOut: [0.32, 0.72, 0, 1] }` (plain numbers/tuples; no
  Reanimated import in the theme file so the design tokens stay dependency-free and testable).
- **S2 — Existing config derives from the tokens.** `ANIMATION_CONFIG.BANNER_FADE_IN` → `base`,
  `BANNER_FADE_OUT` → `slow`, `LIST_ITEM_DURATION` → `list` (300, unchanged). Non-duration values
  (`LIST_ITEM_DELAY`, `BANNER_DISPLAY`, `BANNER_SLIDE`) stay as they are. Export names unchanged so
  every caller keeps compiling.
- **S3 — Reduced motion is honoured app-wide.** `<ReducedMotionConfig />` from Reanimated mounted once
  at the app root (`app/_layout.tsx`) with the default system mode, so entering and layout animations
  follow the OS setting. (One line + a comment; no per-component branches.)
- **S4 — One documented way to ease.** A short note in `docs/ui-standard.md` names the tokens, the
  duration scale and the reduced-motion rule, so new animation code reads the tokens instead of
  inventing ms values.
- **S5 — Design tests pin it.** `__tests__/theme/motion-tokens.test.ts`: every duration is a finite
  number in `[0, 400]`; every easing is a 4-tuple of numbers in `[0, 1]`; `ANIMATION_CONFIG`'s three
  animation durations equal the tokens; `app/_layout.tsx` renders `<ReducedMotionConfig`.

## Tasks

- **T1** — `lib/theme/motion.ts` + tokens.
- **T2** — re-point `ANIMATION_CONFIG` at the tokens.
- **T3** — mount `<ReducedMotionConfig />` in `app/_layout.tsx`.
- **T4** — docs entry + the test suite.

## Log

### L1 — the request (2026-12-15)

> el tema de animaciones o de todo ese tipo de cosas, la estética, todo eso cómo lo hace Open gym…
> para entender cómo ellos lo hacen y cómo nosotros poder hacerlo para que tengamos una mejor
> estética visual, en las interfaz y en todo eso cómo se ajusta

### L2 — implemented (2026-12-15)

- `lib/theme/motion.ts`: `motion.duration { fast: 120, base: 160, slow: 220, list: 300 }` and
  `motion.easing { out: [0.23, 1, 0.32, 1], inOut: [0.32, 0.72, 0, 1] }`, plain data, no Reanimated
  import in the theme.
- `lib/constants/config.ts`: `BANNER_FADE_IN → base` (was 200), `BANNER_FADE_OUT → slow` (was 250),
  `LIST_ITEM_DURATION → list` (300, unchanged); names and the non-duration keys untouched.
- `app/_layout.tsx`: `<ReducedMotionConfig mode={ReduceMotion.System} />` at the top of `RootLayout` —
  the prop is required (`{ mode: ReduceMotion }` in the reanimated 4.5.1 types, a bare element
  would fail `tsc`), and `System` is the default behaviour.
- `docs/ui-standard.md` §4 and `__tests__/theme/motion-tokens.test.ts` (S5; RED observed:
  `Cannot find module '../../lib/theme/motion'`).
