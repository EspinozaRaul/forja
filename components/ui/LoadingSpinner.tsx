import { View, ActivityIndicator, Text } from 'react-native';
import { colors, spacing, fonts, fontSizes } from '../../lib/theme/tokens';

interface LoadingSpinnerProps {
  message?: string;
}

export function LoadingSpinner({ message }: LoadingSpinnerProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xxl, backgroundColor: colors.bg.primary }}>
      <ActivityIndicator size="large" color={colors.accent.primary} />
      {message && (
        <Text style={{ fontSize: fontSizes.md, fontFamily: fonts.body, color: colors.text.secondary, marginTop: spacing.md }}>{message}</Text>
      )}
    </View>
  );
}
