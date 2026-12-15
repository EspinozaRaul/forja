// Web mock — renders children without animation
// This file is only used on web (Metro resolves .web.ts over .ts)

import { View } from 'react-native';

interface AnimatedListItemProps {
  children: React.ReactNode;
  index?: number;
  delay?: number;
  duration?: number;
}

export function AnimatedListItem({ children }: AnimatedListItemProps) {
  return <View>{children}</View>;
}

// Pre-defined animation variants (no-ops for web)
export const fadeIn = undefined;
export const fadeInDown = undefined;
