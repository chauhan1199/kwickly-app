import React, { forwardRef, useRef } from 'react';
import { Animated, StyleSheet, TouchableOpacity as RNTouchableOpacity } from 'react-native';

const PRESSED_SCALE = 0.965;

/**
 * Drop-in TouchableOpacity that also shrinks slightly while pressed and springs
 * back on release. Same props, same layout (no extra wrapper view).
 *
 * The scale is skipped for modal backdrops (activeOpacity 1 or a full-bleed
 * absolute fill) and for anything that already has its own transform.
 */
export const TouchableOpacity = forwardRef(({ style, onPressIn, onPressOut, activeOpacity = 0.85, ...rest }, ref) => {
  const scale = useRef(null);
  if (scale.current === null) scale.current = new Animated.Value(1);

  const flat = StyleSheet.flatten(style) || {};
  const isBackdrop = activeOpacity === 1
    || (flat.position === 'absolute' && flat.left === 0 && flat.right === 0 && flat.top === 0);
  const animate = !isBackdrop && !flat.transform;

  const springTo = (toValue, bounciness) => {
    if (!animate) return;
    Animated.spring(scale.current, { toValue, speed: 40, bounciness, useNativeDriver: true }).start();
  };

  return (
    <RNTouchableOpacity
      ref={ref}
      activeOpacity={activeOpacity}
      {...rest}
      onPressIn={(e) => { springTo(PRESSED_SCALE, 0); onPressIn?.(e); }}
      onPressOut={(e) => { springTo(1, 4); onPressOut?.(e); }}
      style={animate ? [style, { transform: [{ scale: scale.current }] }] : style}
    />
  );
});

TouchableOpacity.displayName = 'TouchableOpacity';
