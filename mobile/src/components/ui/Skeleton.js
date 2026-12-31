import React, { useEffect, useRef } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import { useReduceMotion } from '../../hooks/useReduceMotion';

// One clock for every placeholder on screen, so they shimmer together.
const useShimmer = () => {
  const x = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (reduceMotion) return undefined;
    const loop = Animated.loop(
      Animated.timing(x, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [x, reduceMotion]);

  return x;
};

const Bone = ({ x, width = '100%', height = 14, radius = 8, style }) => {
  const { isDarkMode } = useTheme();
  const { width: screen } = useWindowDimensions();
  const base = isDarkMode ? '#1E293B' : '#E9EDF4';
  const shine = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(255,255,255,0.75)';

  return (
    <View style={[{ width, height, borderRadius: radius, backgroundColor: base, overflow: 'hidden' }, style]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-screen, screen] }) }] },
        ]}
      >
        <LinearGradient
          colors={['rgba(255,255,255,0)', shine, 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
};

const CardBones = ({ x, styles }) => (
  <View style={styles.card}>
    <View style={styles.row}>
      <Bone x={x} width={56} height={56} radius={16} />
      <View style={styles.lines}>
        <Bone x={x} width="70%" height={14} />
        <Bone x={x} width="45%" height={11} style={styles.gap} />
      </View>
    </View>
    <Bone x={x} width="100%" height={11} style={styles.gapLg} />
    <Bone x={x} width="60%" height={11} style={styles.gap} />
  </View>
);

/** Card-shaped loading list, for a list area inside a screen that already has its header. */
export const SkeletonList = ({ count = 4, style }) => {
  const x = useShimmer();
  const { theme } = useTheme();
  const styles = createStyles(theme);

  return (
    <View style={[styles.list, style]} accessible accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }, (_, i) => <CardBones key={i} x={x} styles={styles} />)}
    </View>
  );
};

/** Whole-screen loading state: title bar, banner and cards. */
export const SkeletonScreen = ({ topInset = 0 }) => {
  const x = useShimmer();
  const { theme } = useTheme();
  const styles = createStyles(theme);

  return (
    <ScrollView
      scrollEnabled={false}
      style={styles.screen}
      contentContainerStyle={{ paddingTop: topInset }}
      accessible
      accessibilityLabel="Loading"
      accessibilityRole="progressbar"
    >
      <View style={[styles.row, styles.bar]}>
        <Bone x={x} width={40} height={40} radius={20} />
        <Bone x={x} width="45%" height={18} style={styles.barTitle} />
      </View>
      <View style={styles.list}>
        <Bone x={x} height={150} radius={20} style={styles.banner} />
        {[0, 1, 2].map((i) => <CardBones key={i} x={x} styles={styles} />)}
      </View>
    </ScrollView>
  );
};

const createStyles = (theme) => StyleSheet.create({
  screen: { flex: 1, width: '100%', backgroundColor: theme.colors.background },
  list: { width: '100%', padding: 16 },
  row: { flexDirection: 'row', alignItems: 'center' },
  bar: { paddingHorizontal: 16, paddingVertical: 10 },
  barTitle: { marginLeft: 14 },
  banner: { marginBottom: 16 },
  lines: { flex: 1, marginLeft: 14 },
  gap: { marginTop: 9 },
  gapLg: { marginTop: 16 },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.borderLight,
    padding: 16,
    marginBottom: 14,
  },
});
