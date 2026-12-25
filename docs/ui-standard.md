# Forja — UI Standard

> Last updated: 2026-09-29
> Status: v1.6 (Layout foundation + query states + modal containment + action roles + className is not a styling source + one scroll region)

How screens are built in this app. Follow it for every new screen. The shared
components exist so that the correct screen is also the shortest one to write.

## 1. Every screen starts with `<Screen>`

`components/ui/Screen.tsx` applies the device safe areas. Never use a raw `View`
as a screen root: when the native header is hidden, nothing else offsets the
content, and the title ends up underneath the status bar / Dynamic Island.

```tsx
import { Screen } from '../../components/ui/Screen';
import { ScreenHeader } from '../../components/ui/ScreenHeader';

export default function MyNewScreen() {
  const { t } = useTranslation();

  return (
    <Screen>
      <ScreenHeader
        title={t('myScreen.title')}
        icon="barbell"
        onBack={() => router.back()}
        divider
      />
      {/* content */}
    </Screen>
  );
}
```

| Screen type | Root |
| --- | --- |
| Custom header rendered in the content (native header hidden) | `<Screen>` — the default clears the top and the bottom |
| NATIVE header kept (the three tab screens) | `<Screen edges={[]}>` — the header bar and the tab bar already clear the insets |
| Modal / bottom sheet | clears its own bottom inset; see `components/progress/RoutinePickerModal.tsx` |

## 2. Every header is `<ScreenHeader>`

One header design for the whole app: title at `fontSizes.xl`, icons at `size={24}`,
`paddingHorizontal: spacing.lg`. Do not hand-roll a header row.

- `divider` — only on screens whose header stays **fixed** while the content scrolls. If the header lives inside the `ScrollView`, omit it.
- `right` — slot for a right-side action (see `measurements.tsx`).
- Titles render on one line (`numberOfLines={1}`). Long titles truncate on purpose: that keeps a right-side action from being pushed off-screen.

## 3. Space comes from the device, not from a number

The device reports how much room its own chrome needs — the *inset*: ~34pt on a
gesture iPhone, ~48pt with Android 3-button navigation, ~24pt with Android
gestures. `Screen` reads it and adds one small step of breathing room
(`spacing.sm`) on top.

Consequences:

- **Never add a large design padding on top of an inset.** The two add up, and the device with the largest inset looks empty and wrong.
- **Never set the tab bar's `height`** (`app/(tabs)/_layout.tsx`). A fixed height makes react-navigation skip its own inset math and forces the same numbers onto every phone.
- **There is no device-detection code, and there should never be one.** The inset *is* the detection.

## 4. Style values come from tokens

`lib/theme/tokens.ts` is the only source for colours, spacing, font sizes, fonts
and radii. Literal numbers for those are not allowed.

**Colours are chosen by ROLE, not just by hue.** One colour cannot serve as both the fill
under a light label and as text on a dark background, because those two need opposite
luminance — that is how three button variants and the app's most-used text colour ended up
below the 4.5:1 minimum. The tokens now carry the roles:

- `text.muted` is the dimmest text that still clears 4.5:1 on **every** background it is used on. If you need text dimmer than this, it is decoration, not information.
- `text.onAccent` is the foreground for anything sitting on a **coloured surface** (a filled or tinted button, a status chip). Never place `accent.primary` text on `accent.muted`; that pair measures 2.8:1.
- `error` is the light cold red for text, borders and icons on dark; `errorStrong` is the same hue deep enough for a filled destructive button. Use the one that matches the role.

Contrast is checkable without a device: compute the ratio from the two token values
(relative luminance, then `(L1+0.05)/(L2+0.05)`). Text needs 4.5:1, or 3:1 when it is
large (≥18pt, or ≥14pt bold). Anything that is not text — an icon, a border, a chart line —
needs 3:1.

**Motion comes from `lib/theme/motion.ts`.** `motion.duration` is the duration scale — `fast` 120, `base` 160, `slow` 220, `list` 300 ms — and `motion.easing` holds the two cubic-bezier curves (`out` `[0.23, 1, 0.32, 1]`, `inOut` `[0.32, 0.72, 0, 1]`). New animation code reads these tokens instead of inventing millisecond values; `ANIMATION_CONFIG` derives its animation durations from them. Reduced motion is honoured app-wide: `<ReducedMotionConfig mode={ReduceMotion.System} />` is mounted once at the app root (`app/_layout.tsx`), so entering and layout animations follow the OS setting without per-component branches.

**`className` is not a styling source in this app.** There is no `babel.config.js` and no
`metro.config.js`, so NativeWind's runtime never reaches the bundle — `react-native-css-interop`
appears **zero** times in the exported bundle, against 3534 `node_modules` paths. Every `className`
prop is a dead string that reads like styling and does nothing. Style with `style` and the tokens
above. This is how the database-failure screen in `app/_layout.tsx` rendered its message at the
top-left, under the status bar, on the Android window background instead of centred on
`bg.primary`: the props were there, the styles were not.

## 5. Every user-facing string goes through i18n

`t('group.key')`, with the key present in **both** `lib/i18n/es.json` and
`lib/i18n/en.json`. `__tests__/lib/i18n/catalog-parity.test.ts` enforces that parity.

## 6. Accessibility labels are translated too

`accessibilityLabel={t('accessibility.something')}` — never a hardcoded Spanish
string. The label must exist in both catalogues like any other string.

## 7. A query-backed screen shows loading, failure and empty — never one for another

A screen whose data comes from react-query must tell those three states apart.
The old pattern — `if (!data) return <EmptyState title="not found" />` — cannot: a
dropped connection, an empty table and a wrong id all render the same "no
encontrado", so the user concludes their data is gone. That is a lie, and it is
the failure this rule exists to prevent.

Route the states through `components/ui/QueryState.tsx`. It takes the query
objects themselves so a screen cannot forget the failure case, and its failure
branch always renders a retry action:

```tsx
import { QueryState } from '../../components/ui/QueryState';

const sessionQuery = useSession(sessionId);
const exercisesQuery = useSessionExercises(sessionId);
const session = sessionQuery.data?.[0];

return (
  <QueryState
    queries={[sessionQuery, exercisesQuery]}
    loadingMessage={t('session.loadingMessage')}
    empty={!session}
    emptyTitle={t('session.notFound')}
  >
    {/* real content — only rendered once every query has data */}
  </QueryState>
);
```

- Pass **every** query the content depends on, not just the first. Six reads
  behind one spinner are six chances to half-load a screen; `QueryState` fails the
  whole view (with a retry) when any one of them errors.
- The empty state keeps the copy it already had. `QueryState` decides *whether* to
  show it, never what it says: `emptyTitle` / `emptyMessage` / `emptyIcon` build the
  same `EmptyState` the screen used before.
- The failure copy and the Retry button come from `common.queryError.title`,
  `common.queryError.message` and `common.retry` in both catalogues. Do not invent
  a second empty or error look.
- When "empty" is a section inside otherwise-valid content (an empty list under a
  working header), keep that inline empty — but still wrap the screen so the
  failure state stays reachable.

## 8. A modal card is height-bounded, and its actions are outside the scroll

**This is the target the repo is being brought to, not the state of every modal.**
Two modals bound their card and their scroll body with the shared `MODAL` tokens
today: the start-session dialog in `app/routine/[id].tsx` and the custom-rest dialog in
`components/session/SessionExerciseItem.tsx`. The reference
`components/progress/RoutinePickerModal.tsx` bounds both as well, but with the literals
`'70%'` and `360` and no `flexShrink`, so it carries the principle and not the tokens.
The other modal-bearing files still have no bound at all and are tracked as their own
work unit.

The rule: a modal card takes its height bound from `MODAL.MAX_HEIGHT`, and its
scrollable body takes its own bound from `MODAL.MAX_BODY_HEIGHT`
(`lib/constants/layout.ts`). Without a bound, variable-length content grows past the
viewport; on a centred card the action row is the last child of the column, so it
is pushed off-screen and there is nothing left to scroll. The user is then trapped:
they cannot confirm and they cannot dismiss.

- **Only the action row is outside the scroll region, and there is exactly one
  region.** It is the container whose content actually varies — the list's box — and
  **both** its `flexShrink: 1` and its `maxHeight` of `MODAL.MAX_BODY_HEIGHT` sit on
  the scrolling node itself. The title and the message are fixed chrome above it.
  Containment comes from the card's own `maxHeight` plus that `flexShrink`: when the
  content does not fit, the box is the node that gives up height, so the actions keep
  theirs. The body cap only limits how tall the box grows on a tall screen; it is not
  a containment proof.
- **The bound must be on the scrolling node, not on a wrapper.** A `maxHeight` on the
  wrapper around a `ScrollView` does not bound the `ScrollView` inside it: with no cap
  of its own it measures its content, so nothing overflows and nothing scrolls — and
  the wrapper, whose overflow is hidden, clips whatever does not fit. The result
  looks right in a screenshot and cannot be scrolled, and no static test sees it:
  v1.0.8 (code 14) shipped exactly that. The cap moved onto the `ScrollView` in
  v1.0.8 (code 15), and `__tests__/components/routine-start-modal.test.ts` now holds
  that one property, which is as far as a structural test can go for this defect.
- **One region, not two.** A second scroll view of the same orientation inside the
  first is the interaction `scroll-views.md › Best practices` warns against ("Avoid
  putting a scroll view inside another scroll view with the same orientation"), and a
  scroll indicator belongs to the content that moves. With the region on the card's
  body, the indicator ran down the whole card and read as "the dialog scrolls", while
  the list — the only thing that grows — did not scroll at all.
- **Why the shrinking node carries the `flexShrink`, and not the actions.** Text grows
  with the OS accessibility size, and so does every piece of chrome left outside the
  box. Measured on a 667pt viewport: the card's content box is ~383pt, and the action
  row alone is 70pt at the default text size and 185pt at
  `accessibility-extra-extra-extra-large`. With the box's 16pt bottom margin that
  leaves it about 180pt at the largest size, and less once the title and the message —
  fixed chrome now — have taken their share. That trade is deliberate: at the largest
  size the box becomes a small window onto the list while the actions keep their
  place. What must never happen is the other direction — chrome that cannot shrink, or
  actions outside the shrinking budget — because then the user is trapped again.
  *Changed 2026-09-29:* the title and the message used to live inside the scroll
  region. They moved out so the region could be the list's own box; the guarantee
  above is what that move had to preserve, and
  `__tests__/components/routine-start-modal.test.ts` re-pins it.
- The **actions stay as siblings after** the scroll region, so scrolling the list can
  never carry them away. That placement on its own is not containment: in the
  original defect the actions were already outside any scroll region and were pushed
  off-screen anyway. What keeps them reachable is the card's `maxHeight` plus the
  body's `flexShrink` `1`, described above.
- The bound resolves **against the parent's content box, not the screen.**
  `MODAL.MAX_HEIGHT: '70%'` is a Yoga percentage resolved against the backdrop
  `Pressable`'s content box, not the viewport: on a 667pt device with 24pt of
  backdrop padding the card is capped at `(667 - 2 * 24) * 0.70 ≈ 433pt`, not 467pt.
  The card's real budget is smaller than a naive read of the percentage suggests.
- The bound is also the escape hatch. A centred card capped at 70% leaves a strip of
  backdrop above and below, so tapping outside still dismisses the dialog. Keep
  `onRequestClose` wired for the Android hardware back button.

`components/progress/RoutinePickerModal.tsx` already demonstrates the **principle** —
a bounded body with its actions outside it — and is the shape to follow. It does not
demonstrate the tokens: it uses the literals `'70%'` and `360`, and no `flexShrink`.
Replacing those literals with the shared `MODAL` values belongs to the work unit that
brings the remaining modals onto this rule; following the reference means following
the principle, not copying its structure literally.

## 9. Actions are a button, a pill or a link — never a glyph

- **A button is `components/ui/Button.tsx`.** Do not hand-roll one as a
  `TouchableOpacity` with its own `backgroundColor`: that is how padding, radius
  and font size drifted into three shapes, and how the routine detail header
  became a row of full-size buttons that collapsed the screen title to zero
  width — measured with a seven-character routine name. The name was the reason
  the row existed and it was invisible.
- **Variant by role** (§4). `primary` for the screen's main action in that
  state, at most one primary **visible at a time** — two primaries in mutually
  exclusive states (a form and its success screen) are one main action, not two;
  `secondary` for every other real button; `danger` for a destructive **filled**
  action; `accent` for the low-emphasis tinted one.
  `colors.error` is the destructive **text or icon** red and `colors.errorStrong`
  the fill under a **filled** destructive action — the same split §4 draws,
  because the light red reaches only 2.97:1 under a near-white label.
- **Size by context.** Full size is for the bottom action bar and a screen's main
  action. `compact` is for an action that shares a row with other content — a
  header, a list row, a section header — because a full-size button is about
  53pt tall and its intrinsic width can claim the whole row.
- **Header actions are pills**, in `ScreenHeader`'s `right` slot:
  `borderRadius.full`, `paddingHorizontal: spacing.md`,
  `paddingVertical: spacing.sm`, an Ionicons icon at 16 and a short label at
  `fontSizes.sm`, filled with `colors.accent.primary` — `colors.errorStrong` for
  a destructive one — and icon and label in `colors.text.onAccent`. The
  reference is the "new measurement" control in `app/progress/measurements.tsx`;
  its label is `colors.text.primary` (4.3:1 on the accent fill) where §4 asks
  for the on-surface token (5.1:1).
- **Never a text glyph as an action** (`✕`, `›`, `←`, `×`, `↻`). Use Ionicons: a
  glyph has no accessible name and renders differently per platform and font.
  24 in a header (§2), 14–16 inline.
- **A sweep for glyphs can report a clean tree and still miss them.** Searching for
  `>X<` finds only a glyph that is a `<Text>`'s sole child; a glyph written as a string
  literal — one branch of a ternary (`set.completed ? '✓' : '○'`), or a value in a map —
  is invisible to that pattern and survived an earlier sweep. Search the character as a
  **string literal** too (`'✓'`, `'↑'`), or the check says the tree is clean while
  conditionals still hold glyphs.
- **Only a glyph that *does* something is an action.** A chevron, a close, a back arrow,
  a check, a remove, or a forward arrow that means "tap to go" is an affordance: an
  Ionicons icon under the rule above, and the class the sweep is looking for. A glyph that
  is a **data annotation inside a string the app composes** — a delta arrow in a label
  (`▲ 5kg`), or a separator between items (`·`) — is typography, not a control, and is
  allowed. It is not a target, it carries no interaction, and converting it would mean
  composing a React node where the app composes a string today: a real refactor for no
  accessibility gain. A sweep that chases every non-ASCII character stops being an
  affordance check and becomes a rename of the app's typography; this rule was written
  about controls.
- **Radii: three shapes, no fourth.** `borderRadius.md` for a rectangular button
  (what `Button` uses), `borderRadius.sm` for its `compact` size,
  `borderRadius.full` for pills and round icon-only actions.
- **A text link is not a button.** A link is for navigation inside copy, or for a
  row of tertiary actions below content (the session screen's "add series ·
  unlink" row). A header action is a pill, not a link.

**This is the target, not the state of the repo.** The divergences below were
measured, not guessed, and each is its own migration work unit. `<Button>` is used
29 times, and all 29 call sites choose a variant explicitly — none falls through to
`primary`. The `compact` size is passed at 7 call sites. 31 files still mount a bare
`TouchableOpacity` (130 tags in total) and 28 of them paint their own
`backgroundColor`, so most buttons in the app are not the button. `borderRadius.md`
(83), `.lg` (38) and `.full` (22) still compete for the same rectangular job. No
named text glyph (`✕`, `›`, `←`, `×`, `↻`) survives as an action: the remaining
occurrences are separators inside strings the app composes, which the boundary above
allows. **The ASCII arrow class is closed too.** The three standalone arrows that once
survived were `{'<'}` and `{'>'}` in `app/(tabs)/progress.tsx` (month back, month forward,
and the session-row chevron) — a sweep for the named characters is structurally blind to
them, which is why they outlived every earlier pass. They are Ionicons now
(`chevron-back` / `chevron-forward`, the convention in `components/progress/NavigationButton.tsx`),
and `glyphAsciiCandidates` is quoted in the block below and pinned at 0 by
`__tests__/lib/metrics.test.ts` so the class cannot return silently. `app/routine/[id].tsx`
is the first screen brought onto this section; the rest is backlog.

The counts above are the output of `scripts/ui-metrics.js`, not prose. The block
below is those numbers in a shape a test can read. `__tests__/lib/metrics.test.ts`
re-runs the script and fails when any quoted count drifts from the tree, so this
paragraph cannot go stale silently again.

```text
<!-- ui-metrics:begin -->
modals = 19
buttonCallsites = 29
buttonVariants = 29
buttonVariantFallthroughs = 0
buttonCompactCallsites = 7
pressables = 179
pressableAuditDenominator = 33
bareTouchableOpacityFiles = 31
bareTouchableOpacityTags = 130
ownBackgroundColorFiles = 28
radiusMd = 83
radiusLg = 38
radiusFull = 23
glyphActions = 0
glyphAsciiCandidates = 0
unlabelledInteractive = 0
accessibilityLabelSites = 127
accessibilityHintSites = 35
accessibilityHintKeys = 29
roleHeaderOccurrences = 0
catalogueKeysEs = 723
catalogueKeysEn = 723
<!-- ui-metrics:end -->
```

## Checklist for a new screen

- [ ] Root is `<Screen>` (or `<Screen edges={[]}>` under a native header)
- [ ] Header is `<ScreenHeader>`, with `divider` only when the header is fixed
- [ ] No `paddingTop` / `paddingBottom` in `style` fighting the safe area
- [ ] Colours, spacing, fonts and radii come from `tokens.ts`
- [ ] Actions are `<Button>` (never a hand-rolled `TouchableOpacity`) or a header
      pill, and no text glyph stands in for an icon
- [ ] The `variant` matches the role (`primary` at most once per screen), the size
      matches the context (`compact` in a row shared with other content), and a
      destructive pill uses `colors.errorStrong`, never `colors.error`
- [ ] Every string goes through `t()` and exists in both catalogues
- [ ] Query-backed data routes loading / failure / empty through `<QueryState>`
      (failure always offers a retry) — never a bare `!data` fallback
- [ ] A modal card is height-bounded (`MODAL.MAX_HEIGHT`), **only its actions** sit
      outside the single scroll region, and that region is the container whose content
      varies — with `MODAL.MAX_BODY_HEIGHT` and `flexShrink: 1` **on the scrolling node
      itself**, never on a wrapper
- [ ] Tapping outside a modal dismisses it: the backdrop is a `Pressable` with a
      translated label and role, and the card swallows the tap (`stopPropagation`)
- [ ] `npx tsc --noEmit` is clean and `npx jest` stays green

## Why this file exists

Every rule here comes from something that actually went wrong: titles under the
Dynamic Island, tab labels under the Android navigation bar, five screens with
two different header designs, a fixed tab bar height that looked wrong on
gesture devices, and a start-session dialog whose unbounded exercise list pushed
its buttons off-screen and trapped the user with no way to close it. The standard
is the memory of those fixes; the components are what keeps them from coming back.
