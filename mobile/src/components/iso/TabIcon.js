import React, { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import IsoIcon from './IsoIcon';
import { useReduceMotion } from '../../hooks/useReduceMotion';

/** Bottom-tab icon: a line icon at rest, its 3D version with a small pop when the tab is open. */
const TabIcon = ({ focused, icon: Icon, iso, color }) => {
  const pop = useRef(new Animated.Value(1)).current;
  const wasFocused = useRef(focused);
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (focused && !wasFocused.current && !reduceMotion) {
      pop.setValue(0.82);
      Animated.spring(pop, { toValue: 1, friction: 7, tension: 120, useNativeDriver: true }).start();
    }
    wasFocused.current = focused;
  }, [focused, reduceMotion, pop]);

  if (!focused) return <Icon size={22} color={color} strokeWidth={1.8} />;

  return (
    // Same height as the line icon, so the label does not move
    <Animated.View style={{ height: 22, justifyContent: 'center', transform: [{ scale: pop }] }}>
      <IsoIcon name={iso} size={28} />
    </Animated.View>
  );
};

export default TabIcon;
