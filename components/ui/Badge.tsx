import { View, Text } from 'react-native';
import { colors } from '../../lib/theme/tokens';

interface BadgeProps {
  label: string;
  color?: string;
}

export function Badge({ label, color = colors.accent.primary }: BadgeProps) {
  return (
    <View
      style={{ backgroundColor: `${color}25` }}
    >
      <Text style={{ color }}>
        {label}
      </Text>
    </View>
  );
}
