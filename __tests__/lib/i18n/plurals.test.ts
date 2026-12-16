import i18n from '../../../lib/i18n';
import { formatRelativeDate } from '../../../lib/utils/format';

/**
 * Guards the count-bearing strings against the "Hace 1 semanas" / "1 sets"
 * class of bug. i18next v4 resolves `count` through JSON plural suffixes
 * (`_one`, `_other`), so a plain string key renders the plural form for a
 * count of 1. These assertions go through the real catalogs and the real
 * i18next instance, and through `formatRelativeDate`, which owns the
 * relative-time counts.
 */

const translate = (key: string, options?: Record<string, unknown>) =>
  i18n.t(key, options) as string;

const DAY_MS = 24 * 60 * 60 * 1000;

describe('i18n plural forms', () => {
  afterEach(async () => {
    await i18n.changeLanguage('es');
  });

  describe('relative time in Spanish', () => {
    it('uses the singular form for a count of one day', async () => {
      await i18n.changeLanguage('es');
      expect(i18n.t('common.daysAgo', { count: 1 })).toBe('Hace 1 día');
      expect(i18n.t('common.daysAgo', { count: 5 })).toBe('Hace 5 días');
    });

    it('uses the singular form for a count of one week', async () => {
      await i18n.changeLanguage('es');
      expect(i18n.t('common.weeksAgo', { count: 1 })).toBe('Hace 1 semana');
      expect(i18n.t('common.weeksAgo', { count: 2 })).toBe('Hace 2 semanas');
    });
  });

  describe('relative time in English', () => {
    it('uses the singular form for counts of one', async () => {
      await i18n.changeLanguage('en');
      expect(i18n.t('common.daysAgo', { count: 1 })).toBe('1 day ago');
      expect(i18n.t('common.daysAgo', { count: 5 })).toBe('5 days ago');
      expect(i18n.t('common.weeksAgo', { count: 1 })).toBe('1 week ago');
      expect(i18n.t('common.weeksAgo', { count: 2 })).toBe('2 weeks ago');
    });
  });

  describe('relative time through formatRelativeDate', () => {
    it('renders a single elapsed week as singular', async () => {
      await i18n.changeLanguage('es');
      const eightDaysAgo = new Date(Date.now() - 8 * DAY_MS);
      const sixteenDaysAgo = new Date(Date.now() - 16 * DAY_MS);

      expect(formatRelativeDate(eightDaysAgo, translate)).toBe('Hace 1 semana');
      expect(formatRelativeDate(sixteenDaysAgo, translate)).toBe('Hace 2 semanas');
    });

    it('still renders today and yesterday without a count', async () => {
      await i18n.changeLanguage('es');
      expect(formatRelativeDate(new Date(), translate)).toBe('Hoy');
      expect(formatRelativeDate(new Date(Date.now() - DAY_MS), translate)).toBe('Ayer');
    });
  });

  describe('exercise set counts', () => {
    it('uses the singular form for a single set in both languages', async () => {
      await i18n.changeLanguage('es');
      expect(i18n.t('exercises.setCount', { count: 1 })).toBe('1 serie');
      expect(i18n.t('exercises.setCount', { count: 4 })).toBe('4 series');

      await i18n.changeLanguage('en');
      expect(i18n.t('exercises.setCount', { count: 1 })).toBe('1 set');
      expect(i18n.t('exercises.setCount', { count: 4 })).toBe('4 sets');
    });
  });

  describe('hand-written singular/plural pairs still work', () => {
    it('keeps the caller-selected label form in collapsedSummary', async () => {
      await i18n.changeLanguage('es');
      expect(
        i18n.t('session.collapsedSummary', { count: 1, label: i18n.t('session.set') })
      ).toBe('1 serie · tocar para expandir');
    });
  });
});

describe('counts shown on the home, progress and picker screens', () => {
  afterEach(async () => {
    await i18n.changeLanguage('es');
  });

  it('uses the singular form for one exercise, workout and session', async () => {
    await i18n.changeLanguage('es');
    expect(i18n.t('session.new.exerciseCount', { count: 1 })).toBe('1 ejercicio');
    expect(i18n.t('session.new.exerciseCount', { count: 3 })).toBe('3 ejercicios');
    expect(i18n.t('progress.trainingCount', { count: 1 })).toBe('1 entrenamiento');
    expect(i18n.t('progress.trainingCount', { count: 5 })).toBe('5 entrenamientos');
    expect(i18n.t('exercises.sessionCount', { count: 1 })).toBe('1 sesión');
    expect(i18n.t('exercises.sessionCount', { count: 4 })).toBe('4 sesiones');
    expect(i18n.t('exercisePicker.selectedCount', { count: 1 })).toBe('1 seleccionado');
    expect(i18n.t('exercisePicker.selectedCount', { count: 2 })).toBe('2 seleccionados');

    await i18n.changeLanguage('en');
    expect(i18n.t('progress.trainingCount', { count: 1 })).toBe('1 workout');
    expect(i18n.t('progress.trainingCount', { count: 5 })).toBe('5 workouts');
    expect(i18n.t('exercises.sessionCount', { count: 1 })).toBe('1 session');
    expect(i18n.t('exercises.sessionCount', { count: 4 })).toBe('4 sessions');
  });
});
