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

const TabFade = ({ route, navigation, children }) => {
  const shown = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useFocusEffect(useCallback(() => {
    if (reduceMotion) {
      shown.setValue(1);
      return undefined;
    }
    Animated.timing(shown, { toValue: 1, duration: 200, easing: EASE, useNativeDriver: true }).start();
    return () => {
      // Chat opens above the tabs and also takes the focus: the tab is still seen behind it then.
      // Only a tab that is hidden starts its next visit from the beginning.
      const { routes, index } = navigation.getState();
      if (routes[index].key === route.key) return;
      shown.stopAnimation();
      shown.setValue(0);
    };
  }, [reduceMotion, shown, navigation, route.key]));

  return <Animated.View style={[styles.fill, { opacity: shown }]}>{children}</Animated.View>;
};

/** `screenLayout` for the tab navigators: the tab that opens fades in softly. */
export const tabFadeLayout = ({ route, navigation, children }) => <TabFade route={route} navigation={navigation}>{children}</TabFade>;

const styles = StyleSheet.create({ fill: { flex: 1 } });
