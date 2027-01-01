import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthBackdrop } from '../../components/AuthBackdrop';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import { KwicklyIcon } from '../../components/ui/KwicklyBrand';
import { Text } from '../../components/ui/Text';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { getSafeBottomInset, getSafeTopInset } from '../../utils/safeInsets';

const FLOOR = '#2E1299';
const HEADER_HEIGHT = 48;

// The team picture is laid out on a 390 x 446 board and scaled to the phone. Order is back to front.
const BOARD = { width: 390, height: 446 };
const TEAM = [
  { key: 'beautician', source: require('../../assets/welcome/beautician.png'), left: 88, top: 54, width: 396, height: 396, from: { y: 420 } },
  { key: 'plumber', source: require('../../assets/welcome/plumber.png'), left: -30, top: 26, width: 316, height: 414, from: { y: 420 } },
  { key: 'basket', source: require('../../assets/welcome/basket.png'), left: -8, top: 254, width: 226, height: 200, from: { x: -260 } },
  { key: 'parcels', source: require('../../assets/welcome/parcels.png'), left: 232, top: 264, width: 146, height: 185, from: { x: 260 } },
];
const SETTLE = Easing.bezier(0.16, 1, 0.3, 1);

const slideIn = (value, { x = 0, y = 0 }, scale) => ({
  transform: [
    { translateX: value.interpolate({ inputRange: [0, 1], outputRange: [x * scale, 0] }) },
    { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [y * scale, 0] }) },
  ],
});

/** First screen without an account: browse as a guest, sign up or sign in. */
const WelcomeScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [stageHeight, setStageHeight] = useState(0);

  const team = useRef(TEAM.map(() => new Animated.Value(0))).current;
  const words = useRef(new Animated.Value(0)).current;
  const zoom = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduceMotion) {
      [...team, words].forEach((value) => value.setValue(1));
      return undefined;
    }
    const arrive = (value, delay, duration = 900) =>
      Animated.timing(value, { toValue: 1, delay, duration, easing: SETTLE, useNativeDriver: true });
    const entrance = Animated.parallel([
      ...team.map((value, index) => arrive(value, 120 + index * 130)),
      arrive(words, 420, 600),
      Animated.timing(zoom, { toValue: 1.04, duration: 7000, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    entrance.start();
    return () => entrance.stop();
  }, [reduceMotion, team, words, zoom]);

  const topInset = getSafeTopInset(insets, 10);
  const room = stageHeight - topInset - HEADER_HEIGHT;
  const scale = Math.max(0.4, Math.min(width / BOARD.width, room / BOARD.height));
  const headingSize = Math.round(Math.min(36, (36 * width) / 390));
  const fadeWords = {
    opacity: words,
    transform: [{ translateY: words.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }],
  };

  return (
    <View style={styles.root}>
      <AuthBackdrop />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never">
        <View
          style={styles.stage}
          onLayout={(e) => setStageHeight(e.nativeEvent.layout.height)}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {stageHeight > 0 && (
            <Animated.View
              style={[styles.board, { width: BOARD.width * scale, height: BOARD.height * scale, transform: [{ scale: zoom }] }]}
            >
              {TEAM.map((item, index) => (
                <Animated.Image
                  key={item.key}
                  source={item.source}
                  fadeDuration={0}
                  style={[
                    styles.cutout,
                    { left: item.left * scale, top: item.top * scale, width: item.width * scale, height: item.height * scale },
                    slideIn(team[index], item.from, scale),
                  ]}
                />
              ))}
            </Animated.View>
          )}
          <LinearGradient colors={['rgba(46, 18, 153, 0)', FLOOR]} style={styles.stageFade} />
        </View>

        <View style={[styles.footer, { paddingBottom: getSafeBottomInset(insets, 12) + 12 }]}>
          <Animated.View style={[styles.footerInner, fadeWords]}>
            <Text style={[styles.heading, { fontSize: headingSize, lineHeight: Math.round(headingSize * 1.1), maxWidth: headingSize * 9.4 }]} accessibilityRole="header">
              Shops and experts, one Kwickly team.
            </Text>
            <TouchableOpacity
              style={[styles.button, styles.primary]}
              onPress={() => navigation.navigate('Explore')}
              activeOpacity={0.88}
              accessibilityRole="button"
            >
              <Text style={styles.primaryText} numberOfLines={1}>Get started</Text>
            </TouchableOpacity>
            <View style={styles.pair}>
              <TouchableOpacity
                style={[styles.button, styles.outlined]}
                onPress={() => navigation.navigate('RoleSelection')}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={[styles.outlinedText, width < 360 && styles.outlinedTextSmall]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Create Account</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, styles.outlined]}
                onPress={() => navigation.navigate('Login')}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={[styles.outlinedText, width < 360 && styles.outlinedTextSmall]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Sign In</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </View>
      </ScrollView>

      <View style={[styles.header, { top: topInset }]} pointerEvents="box-none">
        <View style={styles.brand}>
          <KwicklyIcon size={38} />
          <Text style={styles.wordmark}>Kwickly</Text>
        </View>
        <LanguageSwitch compact onPurple />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: FLOOR, overflow: 'hidden' },
  content: { flexGrow: 1 },
  stage: { flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' },
  board: { transformOrigin: 'bottom' },
  cutout: { position: 'absolute' },
  stageFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 76 },
  header: {
    position: 'absolute',
    left: 20,
    right: 20,
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wordmark: { fontSize: 23, fontWeight: '900', letterSpacing: -0.5, color: '#FFFFFF' },
  footer: { backgroundColor: FLOOR, paddingHorizontal: 24, paddingTop: 16 },
  footerInner: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 12 },
  heading: { fontWeight: '900', letterSpacing: -1, color: '#FFFFFF', marginBottom: 8 },
  button: { borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  primary: { height: 56, backgroundColor: '#FFFFFF' },
  primaryText: { fontSize: 17, fontWeight: '700', color: '#3A18B8' },
  pair: { flexDirection: 'row', gap: 12 },
  outlined: { flex: 1, height: 52, borderWidth: 1.5, borderColor: '#8A70E8' },
  outlinedText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  outlinedTextSmall: { fontSize: 14 },
});

export default WelcomeScreen;
