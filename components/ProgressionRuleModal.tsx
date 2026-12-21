import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, borderRadius, fonts, fontSizes, borderWidths } from '../lib/theme/tokens';
import { MODAL } from '../lib/constants/layout';
import type { ProgressionRule, ProgressionRuleInput } from '../lib/progression/engine';
import type { WeightUnit } from '../lib/utils/weight-unit';
import { Input } from './ui/Input';
import { Button } from './ui/Button';

interface ProgressionRuleModalProps {
  visible: boolean;
  rule: ProgressionRule | null;
  unit: WeightUnit;
  saving?: boolean;
  onClose: () => void;
  onSave: (rule: ProgressionRuleInput | null) => void;
}

const DEFAULTS = {
  repMin: '8',
  repMax: '12',
  increment: '2.5',
  deloadAfter: '3',
};

function parseNumber(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (normalized === '') return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function ProgressionRuleModal({
  visible,
  rule,
  unit,
  saving = false,
  onClose,
  onSave,
}: ProgressionRuleModalProps) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(rule !== null);
  const [repMin, setRepMin] = useState(rule ? String(rule.repMin) : DEFAULTS.repMin);
  const [repMax, setRepMax] = useState(rule ? String(rule.repMax) : DEFAULTS.repMax);
  const [increment, setIncrement] = useState(rule ? String(rule.increment) : DEFAULTS.increment);
  const [deloadAfter, setDeloadAfter] = useState(
    rule ? String(rule.deloadAfter) : DEFAULTS.deloadAfter,
  );
  const [error, setError] = useState<string | null>(null);

  // Sync when the modal opens for a rule (including after rules load late).
  // Depend on primitives so typing in the form never resets the fields.
  useEffect(() => {
    if (!visible) return;
    setEnabled(rule !== null);
    setRepMin(rule ? String(rule.repMin) : DEFAULTS.repMin);
    setRepMax(rule ? String(rule.repMax) : DEFAULTS.repMax);
    setIncrement(rule ? String(rule.increment) : DEFAULTS.increment);
    setDeloadAfter(rule ? String(rule.deloadAfter) : DEFAULTS.deloadAfter);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, rule?.repMin, rule?.repMax, rule?.increment, rule?.deloadAfter]);

  const handleSave = () => {
    if (!enabled) {
      setError(null);
      onSave(null);
      return;
    }

    const min = parseNumber(repMin);
    if (min === null || !Number.isInteger(min) || min < 1) {
      setError(t('progression.modal.invalidRepMin'));
      return;
    }

    const max = parseNumber(repMax);
    if (max === null || !Number.isInteger(max) || max < min) {
      setError(t('progression.modal.invalidRepMax'));
      return;
    }

    const inc = parseNumber(increment);
    if (inc === null || inc <= 0) {
      setError(t('progression.modal.invalidIncrement'));
      return;
    }

    const deload = parseNumber(deloadAfter);
    if (deload === null || !Number.isInteger(deload) || deload < 1) {
      setError(t('progression.modal.invalidDeloadAfter'));
      return;
    }

    setError(null);
    const next: ProgressionRuleInput = {
      repMin: min,
      repMax: max,
      increment: inc,
      deloadAfter: deload,
    };
    // deloadPercent is not editable here; preserve an existing custom value.
    if (rule) next.deloadPercent = rule.deloadPercent;
    onSave(next);
  };

  return (
    <Modal
      accessible={true}
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={t('accessibility.common.close')}
          accessibilityRole="button"
        />
        <View style={styles.card}>
          <Text style={styles.title}>{t('progression.modal.title')}</Text>
          <ScrollView style={styles.body}>
            <Pressable
              onPress={() => setEnabled((value) => !value)}
              accessibilityRole="switch"
              accessibilityLabel={t('progression.modal.toggleLabel')}
              accessibilityState={{ checked: enabled }}
              style={styles.toggle}
            >
              <Text style={styles.toggleText}>
                {enabled
                  ? t('progression.modal.enabled')
                  : t('progression.modal.disabled')}
              </Text>
              <Ionicons
                name={enabled ? 'toggle' : 'toggle-outline'}
                size={28}
                color={enabled ? colors.accent.primary : colors.text.muted}
              />
            </Pressable>

            {error && <Text style={styles.error}>{error}</Text>}

            <Input
              label={t('progression.modal.repMin')}
              accessibilityLabel={t('progression.modal.repMin')}
              value={repMin}
              onChangeText={setRepMin}
              keyboardType="number-pad"
            />
            <Input
              label={t('progression.modal.repMax')}
              accessibilityLabel={t('progression.modal.repMax')}
              value={repMax}
              onChangeText={setRepMax}
              keyboardType="number-pad"
            />
            <Input
              label={t('progression.modal.increment', { unit })}
              accessibilityLabel={t('progression.modal.increment', { unit })}
              value={increment}
              onChangeText={setIncrement}
              keyboardType="decimal-pad"
            />
            <Input
              label={t('progression.modal.deloadAfter')}
              accessibilityLabel={t('progression.modal.deloadAfter')}
              value={deloadAfter}
              onChangeText={setDeloadAfter}
              keyboardType="number-pad"
            />
          </ScrollView>

          <View style={styles.actions}>
            <View style={styles.action}>
              <Button
                title={t('progression.modal.cancel')}
                variant="secondary"
                onPress={onClose}
              />
            </View>
            <View style={styles.action}>
              <Button
                title={t('progression.modal.save')}
                variant="primary"
                onPress={handleSave}
                loading={saving}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay.default,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.bg.card,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 400,
    maxHeight: MODAL.MAX_HEIGHT,
    borderWidth: borderWidths.thin,
    borderColor: colors.border.primary,
  },
  title: {
    fontSize: fontSizes.lg,
    fontFamily: fonts.bodySemiBold,
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  body: {
    flexShrink: 1,
    maxHeight: MODAL.MAX_BODY_HEIGHT,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.bg.elevated,
    borderWidth: borderWidths.thin,
    borderColor: colors.border.primary,
    marginBottom: spacing.md,
  },
  toggleText: {
    fontSize: fontSizes.md,
    fontFamily: fonts.bodyMedium,
    color: colors.text.primary,
  },
  error: {
    fontSize: fontSizes.sm,
    fontFamily: fonts.body,
    color: colors.error,
    marginBottom: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  action: {
    flex: 1,
  },
});
