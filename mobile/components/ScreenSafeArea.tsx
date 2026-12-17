import React from 'react';
import {
  Platform,
  StatusBar as RNStatusBar,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const getTopSafePadding = (insetsTop: number): number => {
  if (Platform.OS === 'web') {
    return 0;
  }
  if (Platform.OS === 'android') {
    const statusHeight = RNStatusBar.currentHeight ?? 0;
    return Math.max(insetsTop, statusHeight, 40);
  }
  return Math.max(insetsTop, 0);
};

export const getBottomSafePadding = (
  insetsBottom: number,
  minAndroid = 12,
): number => {
  if (Platform.OS === 'web') {
    return 0;
  }
  return Math.max(insetsBottom, Platform.OS === 'android' ? minAndroid : 8);
};

interface ScreenSafeAreaProps {
  children: React.ReactNode;
  className?: string;
  style?: ViewStyle;
  edges?: Array<'top' | 'bottom'>;
}

/**
 * Reliable top/bottom inset container across notched/punch-hole Android phones, iOS, and Desktop Web.
 */
export const ScreenSafeArea: React.FC<ScreenSafeAreaProps> = ({
  children,
  className = 'flex-1 bg-brand-paper',
  style,
  edges = ['top'],
}) => {
  const insets = useSafeAreaInsets();
  const paddingTop = edges.includes('top') ? getTopSafePadding(insets.top) : 0;
  const paddingBottom = edges.includes('bottom')
    ? getBottomSafePadding(insets.bottom)
    : 0;

  return (
    <View
      style={[{ flex: 1, paddingTop, paddingBottom }, style]}
      className={className}
    >
      {children}
    </View>
  );
};

