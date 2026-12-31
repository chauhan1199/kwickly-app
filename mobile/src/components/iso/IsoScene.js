import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Ellipse } from 'react-native-svg';
import IsoIcon from './IsoIcon';
import { useTheme } from '../../context/ThemeContext';
import { useReduceMotion } from '../../hooks/useReduceMotion';

// Small pieces floating around the main object. Positions and sizes are fractions of the scene.
const PIECES = {
  coins: [['coin', 0.04, 0.2, 0.2], ['coin', 0.8, 0.1, 0.15], ['cube', 0.84, 0.56, 0.1]],
  cubes: [['cube', 0.05, 0.28, 0.12], ['cube', 0.84, 0.16, 0.15], ['coin', 0.82, 0.6, 0.14]],
  stars: [['star', 0.02, 0.18, 0.2], ['cube', 0.84, 0.14, 0.12], ['star', 0.82, 0.54, 0.16]],
  bolts: [['bolt', 0.03, 0.2, 0.19], ['cube', 0.85, 0.16, 0.12], ['bolt', 0.82, 0.54, 0.16]],
};

/**
 * A large isometric scene: the object pops in and floats above a base while a few
 * small pieces drift around it at their own height, which gives the depth.
 * One native-driver loop moves everything. It stays still when the phone asks for reduced motion.
 */
const IsoScene = ({ name, size = 180, pieces = 'cubes', style }) => {
  const { isDarkMode } = useTheme();
  const reduceMotion = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      enter.setValue(1);
      return undefined;
    }
    Animated.spring(enter, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }).start();
    const loop = Animated.loop(
      Animated.timing(t, { toValue: 1, duration: 4200, easing: Easing.linear, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [enter, t, reduceMotion]);

  // A sine wave sampled into an interpolation, so the loop has no visible seam
  const wave = (height, phase = 0) => {
    const steps = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
    return t.interpolate({
      inputRange: steps,
      outputRange: steps.map((v) => (reduceMotion ? 0 : Math.sin((v + phase) * Math.PI * 2) * height)),
    });
  };

  const main = size * 0.62;
  const glow = isDarkMode ? '#A78BFA' : '#6C47FF';

  return (
    <View style={[{ width: size, height: size }, styles.scene, style]}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Ellipse cx={50} cy={76} rx={44} ry={19} fill={glow} opacity={0.07} />
        <Ellipse cx={50} cy={76} rx={33} ry={14} fill={glow} opacity={0.1} />
        <Ellipse cx={50} cy={76} rx={20} ry={8} fill={isDarkMode ? '#000000' : '#312E81'} opacity={0.16} />
      </Svg>

      {(PIECES[pieces] || []).map(([piece, left, top, scale], i) => (
        <Animated.View
          key={i}
          style={[
            styles.piece,
            {
              left: left * size,
              top: top * size,
              opacity: enter,
              transform: [{ translateY: wave(size * 0.035, 0.3 * (i + 1)) }, { scale: enter }],
            },
          ]}
        >
          <IsoIcon name={piece} size={scale * size} />
        </Animated.View>
      ))}

      <Animated.View
        style={{
          marginBottom: size * 0.1,
          opacity: enter,
          transform: [
            { translateY: wave(size * 0.03) },
            { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
          ],
        }}
      >
        <IsoIcon name={name} size={main} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  scene: { alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  piece: { position: 'absolute' },
});

export default IsoScene;
