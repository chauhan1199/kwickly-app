import React, { Children, useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import { useReduceMotion } from '../../hooks/useReduceMotion';

const STEP_MS = 55;
const LAST_STEP = 7; // cards further down are below the fold: they must not wait

/** Fades its content in while it rises a little. Runs once, when the content first appears. */
export const Reveal = ({ order = 0, style, children }) => {
  const progress = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return undefined;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 420,
      delay: Math.min(order, LAST_STEP) * STEP_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [order, progress, reduceMotion]);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  return <Animated.View style={[style, { opacity: progress, transform: [{ translateY }] }]}>{children}</Animated.View>;
};

/** Reveals each block of a screen one after the other. Put it directly inside the ScrollView. */
export const Stagger = ({ children }) =>
  Children.map(children, (child, index) => (child ? <Reveal order={index}>{child}</Reveal> : null));
