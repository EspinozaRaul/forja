import i18n from '../../../lib/i18n';
import { formatSetsRepsLabel } from '../../../lib/constants/routine-defaults';

/**
 * The "N sets × R reps" label used to be hardcoded English (`{n} sets`), so the
 * Spanish UI read "1 sets × 1 reps". It now goes through the same plural keys
 * as the rest of the count-bearing strings; these assertions pin singular and
 * plural in both catalogs, and the default fallback for null targets.
 */

const t = (key: string, options?: { count: number }) => i18n.t(key, options) as string;

describe('formatSetsRepsLabel', () => {
  afterEach(async () => {
    await i18n.changeLanguage('es');
  });

  it('uses the singular forms in Spanish for one set and one rep', async () => {
    await i18n.changeLanguage('es');
    expect(formatSetsRepsLabel(1, 1, t)).toBe('1 serie × 1 repetición');
  });

  it('uses the plural forms in Spanish', async () => {
    await i18n.changeLanguage('es');
    expect(formatSetsRepsLabel(3, 10, t)).toBe('3 series × 10 repeticiones');
  });

  it('uses the singular and plural forms in English', async () => {
    await i18n.changeLanguage('en');
    expect(formatSetsRepsLabel(1, 1, t)).toBe('1 set × 1 rep');
    expect(formatSetsRepsLabel(3, 10, t)).toBe('3 sets × 10 reps');
  });

  it('falls back to the default targets when the values are null', async () => {
    await i18n.changeLanguage('es');
    expect(formatSetsRepsLabel(null, undefined, t)).toBe('3 series × 10 repeticiones');
  });
});
