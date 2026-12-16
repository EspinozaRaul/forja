import { TextInput, View, Text, type TextInputProps, type TextStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors, spacing, borderRadius, fonts, fontSizes, borderWidths } from '../../lib/theme/tokens';

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
}

export function Input({ label, error, accessibilityLabel, placeholder, ...props }: InputProps) {
  const { t } = useTranslation();
  const inputStyle = {
    backgroundColor: colors.bg.elevated,
    borderWidth: borderWidths.thin,
    borderColor: error ? colors.error : colors.border.primary,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    fontSize: fontSizes.lg, fontFamily: fonts.body,
    color: colors.text.primary,
    tintColor: colors.accent.primary,
  };

  return (
    <View style={{ marginBottom: spacing.md }}>
      {label && (
        <Text style={{ fontSize: fontSizes.sm, fontFamily: fonts.bodyMedium, color: colors.text.secondary, marginBottom: spacing.sm }}>{label}</Text>
      )}
      <TextInput
        style={inputStyle as TextStyle}
        placeholderTextColor={colors.text.muted}
        placeholder={placeholder}
        accessibilityLabel={
          accessibilityLabel ?? label ?? placeholder ?? t('accessibility.common.textInput')
        }
        {...props}
      />
      {error && <Text style={{ color: colors.error, fontSize: fontSizes.sm, marginTop: spacing.xs }}>{error}</Text>}
    </View>
  );
}
