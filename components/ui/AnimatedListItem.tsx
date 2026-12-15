import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { ANIMATION_CONFIG } from '../../lib/constants/config';

interface AnimatedListItemProps {
  children: React.ReactNode;
  index?: number;
  delay?: number;
  duration?: number;
}

/**
 * Fade-in list item wrapper (Reanimated).
 *
 * Uses a native entering animation instead of manually driving a shared value
 * with a setTimeout. Mounting is guaranteed to play the animation, so an item
 * can never get stuck invisible when a screen remounts (e.g. navigating back).
 */
export function AnimatedListItem({
  children,
  index = 0,
  delay = ANIMATION_CONFIG.LIST_ITEM_DELAY,
  duration = ANIMATION_CONFIG.LIST_ITEM_DURATION,
}: AnimatedListItemProps) {
  const entering = FadeInDown.delay(index * delay).duration(duration);

  return (
    <Animated.View entering={entering}>
      {children}
    </Animated.View>
  );
}

// Pre-defined animation variants
export const fadeIn = FadeIn;
export const fadeInDown = FadeInDown;