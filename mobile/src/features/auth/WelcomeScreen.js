import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  View,
  StyleSheet,
  useWindowDimensions,
  StatusBar,
  Image,
  ScrollView,
} from 'react-native';
import { Text } from '../../components/ui/Text';
import { Reveal } from '../../components/ui/Reveal';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import IsoIcon from '../../components/iso/IsoIcon';
import { TouchableOpacity } from '../../components/ui/Touchable';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { KwicklyIcon } from '../../components/ui/KwicklyBrand';
import { getSafeBottomInset, getSafeTopInset } from '../../utils/safeInsets';
import settingsService from '../../services/settingsService';

const LEFT_CHIPS = [
  { key: 'plumbing', label: 'Plumbing', icon: require('../../assets/images/icon_plumbing.png') },
  { key: 'car', label: 'Car Repair', icon: require('../../assets/images/icon_car.png') },
];

const RIGHT_CHIPS = [
  { key: 'electrician', label: 'Electrician', icon: require('../../assets/images/icon_electrician.png') },
  { key: 'cleaning', label: 'Cleaning', icon: require('../../assets/images/icon_cleaning.png') },
];

// Compact count for display: 1234 -> "1.2K". Exact figures only, never rounded up with a "+".
const formatCount = (n) => {
  if (n >= 1000000) return `${(Math.floor(n / 100000) / 10).toString()}M`;
  if (n >= 1000) return `${(Math.floor(n / 100) / 10).toString()}K`;
  return String(n);
};

// A small number does not build trust, so customers are shown from here on
const MIN_CUSTOMERS_SHOWN = 100;

// Builds the stat cards from real platform numbers; a card is left out when its value is not known yet.
export const buildWelcomeStats = (stats) => {
  if (!stats) return [];
  const items = [];
  const categories = Number(stats.categories) || 0;
  const customers = Number(stats.customers) || 0;
  const avg = Number(stats.averageRating) || 0;
  const ratingCount = Number(stats.ratingCount) || 0;
  if (categories > 0) {
    items.push({ iso: 'parcel', value: formatCount(categories), label: categories === 1 ? 'Category' : 'Categories', bg: '#F5F3FF', border: '#DDD6FE', text: '#6C47FF' });
  }
  if (customers >= MIN_CUSTOMERS_SHOWN) {
    items.push({ iso: 'people', value: formatCount(customers), label: customers === 1 ? 'Customer' : 'Customers', bg: '#ECFDF5', border: '#A7F3D0', text: '#059669' });
  }
  if (avg > 0 && ratingCount > 0) {
    items.push({ iso: 'star', value: `${avg.toFixed(1)}★`, label: `${formatCount(ratingCount)} ${ratingCount === 1 ? 'Rating' : 'Ratings'}`, bg: '#FEF3C7', border: '#FDE68A', text: '#D97706' });
  }
  return items;
};

const WelcomeScreen = ({ navigation }) => {
  const { isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const contentWidth = Math.min(windowWidth, 480);
  // Responsive hero height: smaller on small screens to fit all content
  const isSmallScreen = windowHeight < 700;
  const heroH = isSmallScreen
    ? Math.min(Math.max(windowHeight * 0.28, 160), 190)
    : Math.min(Math.max(windowHeight * 0.31, 230), 290);
  const chipH = (heroH - 10) / 2;
  const chipW = Math.min(Math.max(contentWidth * 0.19, 64), 76);

  const safeTopPadding = getSafeTopInset(insets, 14);
  const safeBottomInset = getSafeBottomInset(insets, 8);

  const float = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const step = (toValue) => Animated.timing(float, { toValue, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => loop.stop();
  }, [float]);
  const floatY = float.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });

  const [stats, setStats] = useState([]);
  useEffect(() => {
    let alive = true;
    settingsService.getPublicStats()
      .then((res) => { if (alive) setStats(buildWelcomeStats(res?.data?.data)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  return (
    <View style={[styles.root, { backgroundColor: isDarkMode ? '#0B0F19' : '#F8F9FD' }]}>
      <StatusBar
        barStyle={isDarkMode ? 'light-content' : 'dark-content'}
        backgroundColor="transparent"
        translucent
      />

      {/* Base Ambient Gradient */}
      <LinearGradient
        colors={
          isDarkMode
            ? ['#0B0F19', '#111827', '#0B0F19']
            : ['#FFFFFF', '#F6F8FC', '#EEF2FF', '#FFFFFF']
        }
        locations={[0, 0.3, 0.7, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Ambient Corner Orbs */}
      <View pointerEvents="none" style={styles.bgOrbTopLeft}>
        <LinearGradient colors={['#8B5CF6', '#6C47FF']} style={StyleSheet.absoluteFill} />
      </View>
      <View pointerEvents="none" style={styles.bgOrbBottomRight}>
        <LinearGradient colors={['#3B82F6', '#6C47FF']} style={StyleSheet.absoluteFill} />
      </View>

      {/* Responsive Viewport ScrollView Container */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.mainContent,
          {
            paddingTop: safeTopPadding,
            paddingBottom: safeBottomInset + (isSmallScreen ? 12 : 20),
          },
        ]}
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
      >
        <LanguageSwitch compact style={styles.language} />

        {/* TOP BRAND LOGO ROW */}
        <Reveal order={0} style={styles.logoRow}>
          <KwicklyIcon size={48} />
          <Text style={[styles.wordmark, { color: isDarkMode ? '#FFFFFF' : '#0F172A' }]}>
            Kwick<Text style={{ color: '#6C47FF' }}>ly</Text>
          </Text>
        </Reveal>

        {/* HEADLINE (Reference 3) */}
        <Reveal order={1} style={styles.headBlock}>
          <Text style={[styles.hl, { color: isDarkMode ? '#F8FAFC' : '#0F172A' }]}>
            Local Services & Products
          </Text>
          <Text style={[styles.hlSub, { color: isDarkMode ? '#F8FAFC' : '#0F172A' }]}>
            <Text style={{ color: '#6C47FF' }}>Anytime.</Text> Near You.
          </Text>
          <Text style={[styles.hlDesc, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Home services, daily needs and more — all in one place.
          </Text>
        </Reveal>

        {/* 3-COLUMN HERO SECTION (Matches Reference 3) */}
        <Reveal order={2} style={[styles.heroRow, { height: heroH, width: '100%' }]}>
          {/* Left Column: 3 Chips */}
          <View style={styles.chipsCol}>
            {LEFT_CHIPS.map((chip) => (
              <View
                key={chip.key}
                style={[
                  styles.chipCard,
                  {
                    height: chipH,
                    width: chipW,
                    backgroundColor: isDarkMode ? '#131B2E' : '#FFFFFF',
                    borderColor: isDarkMode ? '#1E293B' : '#E2E8F0',
                  },
                ]}
              >
                <Image
                  source={chip.icon}
                  style={styles.chipIconImg}
                  resizeMode="contain"
                />
                <Text
                  style={[
                    styles.chipText,
                    { color: isDarkMode ? '#F1F5F9' : '#0F172A' },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {chip.label}
                </Text>
              </View>
            ))}
          </View>

          {/* Center Column: 3D Delivery Rider Card */}
          <View style={[styles.heroCenterCard, { backgroundColor: isDarkMode ? '#111726' : '#FFFFFF', borderColor: isDarkMode ? '#1E293B' : '#E2E8F0' }]}>
            <Animated.Image
              source={
                isDarkMode
                  ? require('../../assets/images/hero_welcome_dark.png')
                  : require('../../assets/images/hero_welcome.png')
              }
              style={[styles.heroCenterImg, { transform: [{ translateY: floatY }] }]}
              resizeMode="contain"
            />
          </View>

          {/* Right Column: 3 Chips */}
          <View style={styles.chipsCol}>
            {RIGHT_CHIPS.map((chip) => (
              <View
                key={chip.key}
                style={[
                  styles.chipCard,
                  {
                    height: chipH,
                    width: chipW,
                    backgroundColor: isDarkMode ? '#131B2E' : '#FFFFFF',
                    borderColor: isDarkMode ? '#1E293B' : '#E2E8F0',
                  },
                ]}
              >
                <Image
                  source={chip.icon}
                  style={styles.chipIconImg}
                  resizeMode="contain"
                />
                <Text
                  style={[
                    styles.chipText,
                    { color: isDarkMode ? '#F1F5F9' : '#0F172A' },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {chip.label}
                </Text>
              </View>
            ))}
          </View>
        </Reveal>

        {/* STATS SUMMARY CARDS — real platform numbers only, hidden until loaded */}
        {stats.length > 0 && (
        <Reveal order={0} style={styles.statsRow}>
          {stats.map((s) => (
            <View
              key={s.label}
              style={[
                styles.statPill,
                { backgroundColor: isDarkMode ? '#131B2E' : s.bg, borderColor: isDarkMode ? '#1E293B' : s.border },
              ]}
            >
              <IsoIcon name={s.iso} size={22} />
              <Text style={[styles.statText, { color: isDarkMode ? '#F8FAFC' : '#0F172A' }]}>{s.value} {s.label}</Text>
            </View>
          ))}
        </Reveal>
        )}

        {/* PRIMARY CTA & SIGN IN LINK */}
        <Reveal order={4} style={styles.ctaBlock}>
          <TouchableOpacity
            style={styles.btnShadow}
            onPress={() => navigation.navigate('Explore')}
            activeOpacity={0.88}
          >
            <LinearGradient
              colors={['#7C3AED', '#6C47FF']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.btnGradient}
            >
              <Text style={styles.btnTxt}>Explore services</Text>
            </LinearGradient>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.secondaryBtn, { borderColor: isDarkMode ? '#334155' : '#DDD6FE', backgroundColor: isDarkMode ? '#131B2E' : '#FFFFFF' }]}
            onPress={() => navigation.navigate('RoleSelection')}
            activeOpacity={0.8}
          >
            <Text style={styles.secondaryTxt}>Create Account</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.signInBtn}
            onPress={() => navigation.navigate('Login')}
            activeOpacity={0.7}
          >
            <Text style={[styles.signInPrompt, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
              Already have an account?{' '}
              <Text style={styles.signInHighlight}>Sign In</Text>
            </Text>
          </TouchableOpacity>
        </Reveal>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  bgOrbTopLeft: {
    position: 'absolute',
    top: -60,
    left: -60,
    width: 250,
    height: 250,
    borderRadius: 125,
    opacity: 0.15,
    overflow: 'hidden',
  },
  bgOrbBottomRight: {
    position: 'absolute',
    bottom: 90,
    right: -80,
    width: 280,
    height: 280,
    borderRadius: 140,
    opacity: 0.13,
    overflow: 'hidden',
  },
  mainContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'space-evenly',
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 0,
    marginBottom: 2,
  },
  wordmark: {
    fontSize: 29,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  headBlock: {
    alignItems: 'center',
    marginBottom: 2,
  },
  hl: {
    fontSize: 20,
    fontWeight: '900',
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  hlSub: {
    fontSize: 18,
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 1,
    letterSpacing: -0.3,
  },
  hlDesc: {
    fontSize: 11.5,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 2,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginVertical: 2,
  },
  chipsCol: {
    width: 76,
    height: '100%',
    flexDirection: 'column',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  chipCard: {
    width: 76,
    borderRadius: 12,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
    paddingHorizontal: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  chipIconImg: {
    borderRadius: 10,
    width: '100%',
    height: 44,
    marginBottom: 4,
  },
  chipText: {
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  heroCenterCard: {
    flex: 1,
    height: '100%',
    marginHorizontal: 8,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    overflow: 'hidden',
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 4,
  },
  heroCenterImg: {
    width: '100%',
    height: '100%',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: 2,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  statText: { fontSize: 12.5, fontWeight: '700' },
  language: { alignSelf: 'flex-end' },
  secondaryBtn: {
    width: '100%',
    height: 46,
    marginTop: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryTxt: { fontSize: 15, fontWeight: '700', color: '#6C47FF' },
  ctaBlock: {
    width: '100%',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 4,
    marginBottom: 4,
  },
  btnShadow: {
    width: '100%',
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 12,
    elevation: 5,
  },
  btnGradient: {
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTxt: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  signInBtn: {
    marginTop: 6,
    paddingVertical: 3,
  },
  signInPrompt: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  signInHighlight: {
    color: '#6C47FF',
    fontWeight: '800',
  },
});

export default WelcomeScreen;
