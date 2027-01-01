import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './ui/Text';
import { TouchableOpacity } from './ui/Touchable';
import IsoIcon from './iso/IsoIcon';
import { useTheme } from '../context/ThemeContext';
import { getSafeTopInset } from '../utils/safeInsets';

const SHOW_MS = 5000;

/**
 * A live notification, shown at the top without stopping what the user is doing.
 * It used to be a dialog, which covered the screen and threw away a dialog that was already open.
 */
const NotificationBanner = ({ notice, onHide }) => {
  const { theme, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!notice) return undefined;
    slide.setValue(0);
    Animated.spring(slide, { toValue: 1, friction: 9, tension: 70, useNativeDriver: true }).start();
    const timer = setTimeout(onHide, SHOW_MS);
    return () => clearTimeout(timer);
  }, [notice, onHide, slide]);

  if (!notice) return null;

  const banner = (
    <View pointerEvents="box-none" style={[styles.layer, { top: getSafeTopInset(insets, 12) + 6 }]}>
      <Animated.View
        style={[styles.shadow, {
          opacity: slide,
          transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] }) }],
        }]}
      >
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={onHide}
          accessibilityRole="alert"
          style={[styles.card, {
            backgroundColor: isDarkMode ? '#1C2333' : '#FFFFFF',
            borderColor: isDarkMode ? 'rgba(255,255,255,0.12)' : 'rgba(108,71,255,0.16)',
          }]}
        >
          <IsoIcon name="bell" size={34} />
          <View style={styles.body}>
            <Text style={[styles.title, { color: theme.colors.text }]} numberOfLines={2}>{notice.title}</Text>
            <Text style={[styles.message, { color: isDarkMode ? '#CBD5E1' : '#475569' }]} numberOfLines={4}>{notice.message}</Text>
          </View>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );

  return Platform.OS === 'ios'
    ? <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{banner}</FullWindowOverlay>
    : banner;
};

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 9998, elevation: 30 },
  shadow: {
    width: '100%', maxWidth: 480, borderRadius: 18,
    shadowColor: '#0F172A', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 18,
  },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 18, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 14, elevation: 12,
  },
  body: { flex: 1 },
  title: { fontSize: 14.5, fontWeight: '800' },
  message: { fontSize: 13, lineHeight: 18, marginTop: 2 },
});

export default NotificationBanner;
