import React, { useCallback, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { CardStyleInterpolators } from '@react-navigation/stack';
import { useTheme } from '../../context/ThemeContext';
import { useReduceMotion } from '../../hooks/useReduceMotion';

const EASE = Easing.bezier(0.22, 1, 0.36, 1);
const timing = (duration) => ({ animation: 'timing', config: { duration, easing: EASE } });

/** Screen options for every stack: a soft slide from the right on both platforms. */
export const useStackOptions = () => {
  const { theme } = useTheme();
  const reduceMotion = useReduceMotion();
  return {
    headerShown: false,
    // Without this a white card flashes behind the moving screen in dark mode
    cardStyle: { backgroundColor: theme.colors.background },
    ...(reduceMotion
      ? { animation: 'none' }
      : {
          animation: 'default',
          cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
          transitionSpec: { open: timing(340), close: timing(280) },
        }),
  };
};

/** For screens that replace each other instead of going deeper. */
export const fadeOptions = { cardStyleInterpolator: CardStyleInterpolators.forFadeFromCenter };

const TabFade = ({ children }) => {
  const shown = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useFocusEffect(useCallback(() => {
    if (reduceMotion) {
      shown.setValue(1);
      return undefined;
    }
    Animated.timing(shown, { toValue: 1, duration: 200, easing: EASE, useNativeDriver: true }).start();
    // Runs once the tab is already hidden, so the next visit starts from the beginning
    return () => {
      shown.stopAnimation();
      shown.setValue(0);
    };
  }, [reduceMotion, shown]));

  return <Animated.View style={[styles.fill, { opacity: shown }]}>{children}</Animated.View>;
};

/** `screenLayout` for the tab navigators: the tab that opens fades in softly. */
export const tabFadeLayout = ({ children }) => <TabFade>{children}</TabFade>;

const styles = StyleSheet.create({ fill: { flex: 1 } });
