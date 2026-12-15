// Motion design tokens — one source of truth for animation durations and
// easing curves. Plain numbers/tuples only: no Reanimated import here so the
// theme stays dependency-free and testable.
//
// Duration scale (ms): fast for micro-feedback, base for standard transitions,
// slow for exits, list for staggered list items. Easings are cubic-bezier
// control points (x1, y1, x2, y2) ready for Easing.bezier.
export const motion = {
  duration: {
    fast: 120,
    base: 160,
    slow: 220,
    list: 300,
  },
  easing: {
    out: [0.23, 1, 0.32, 1],
    inOut: [0.32, 0.72, 0, 1],
  },
} as const;
