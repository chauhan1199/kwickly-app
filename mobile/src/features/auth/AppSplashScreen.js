import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StatusBar, StyleSheet, View } from 'react-native';
import { KwicklyIcon } from '../../components/ui/KwicklyBrand';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

const SETTLE = Easing.bezier(0.16, 1, 0.3, 1);

/** Logo and name on a plain colour for a moment, then the first screen fades in. */
const AppSplashScreen = ({ navigation }) => {
  const { isDarkMode } = useTheme();
  const { userToken, isLoading } = useAuth();
  const logo = useRef(new Animated.Value(0)).current;
  const name = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const entrance = Animated.parallel([
      Animated.timing(logo, { toValue: 1, duration: 600, easing: SETTLE, useNativeDriver: true }),
      Animated.timing(name, { toValue: 1, delay: 180, duration: 500, easing: SETTLE, useNativeDriver: true }),
    ]);
    entrance.start();
    return () => entrance.stop();
  }, [logo, name]);

  useEffect(() => {
    const timer = setTimeout(() => {
      // With a session the RootNavigator opens the right home screen by itself
      if (isLoading || !userToken) navigation.replace('Welcome');
    }, 1400);
    return () => clearTimeout(timer);
  }, [isLoading, userToken, navigation]);

  const background = isDarkMode ? '#0B0F19' : '#FFFFFF';
  return (
    <View style={[styles.root, { backgroundColor: background }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
      <Animated.View
        style={{ opacity: logo, transform: [{ scale: logo.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }] }}
      >
        <KwicklyIcon size={112} />
      </Animated.View>
      <Animated.View
        style={{ opacity: name, transform: [{ translateY: name.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}
      >
        <Text style={[styles.name, { color: isDarkMode ? '#FFFFFF' : '#15171F' }]}>Kwickly</Text>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  name: { fontSize: 44, fontWeight: '900', letterSpacing: -1.4 },
});

export default AppSplashScreen;
