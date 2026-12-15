import fs from 'node:fs';
import path from 'node:path';
import { motion } from '../../lib/theme/motion';
import { ANIMATION_CONFIG } from '../../lib/constants/config';

/**
 * Pins the motion design tokens (S1/S2) and that reduced motion is configured
 * at the app root (S3). All values are read from source, so a change to a
 * duration or easing is re-checked against the floor and the token scale.
 */

const ROOT = path.join(__dirname, '..', '..');
const LAYOUT_SOURCE = path.join(ROOT, 'app', '_layout.tsx');

describe('motion tokens', () => {
  it('keeps every duration a finite number in [0, 400] ms', () => {
    const durations = Object.values(motion.duration);
    expect(durations.length).toBeGreaterThan(0);
    for (const duration of durations) {
      expect(Number.isFinite(duration)).toBe(true);
      expect(duration).toBeGreaterThanOrEqual(0);
      expect(duration).toBeLessThanOrEqual(400);
    }
  });

  it('keeps every easing a 4-tuple of numbers in [0, 1]', () => {
    const easings = Object.values(motion.easing);
    expect(easings.length).toBeGreaterThan(0);
    for (const easing of easings) {
      expect(Array.isArray(easing)).toBe(true);
      expect(easing).toHaveLength(4);
      for (const value of easing) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('ANIMATION_CONFIG derives its durations from the motion tokens', () => {
  it('matches the token scale', () => {
    expect(ANIMATION_CONFIG.BANNER_FADE_IN).toBe(motion.duration.base);
    expect(ANIMATION_CONFIG.BANNER_FADE_OUT).toBe(motion.duration.slow);
    expect(ANIMATION_CONFIG.LIST_ITEM_DURATION).toBe(motion.duration.list);
  });
});

describe('reduced motion', () => {
  it('is configured once at the app root', () => {
    const source = fs.readFileSync(LAYOUT_SOURCE, 'utf8');
    expect(source).toContain('ReducedMotionConfig');
  });
});
