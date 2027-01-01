import React from 'react';
import { Image, StatusBar, StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import LinearGradient from 'react-native-linear-gradient';
import { useTheme } from '../context/ThemeContext';

/** Colours for text and pills that sit straight on the purple, outside a card. */
export const ON_PURPLE = {
  text: '#FFFFFF',
  dim: '#DDD6FF',
  pill: 'rgba(255, 255, 255, 0.16)',
  pillBorder: 'rgba(255, 255, 255, 0.24)',
};

const LIGHT = ['#6A48F0', '#4A25D6', '#2E1299'];
const DARK = ['#3B22A6', '#261276', '#130A42'];

/** The brand purple behind the opening, sign-up and sign-in screens, with white status bar icons. */
export const AuthBackdrop = () => {
  const { isDarkMode } = useTheme();
  const isFocused = useIsFocused(); // the service list opened from here is light and needs dark icons
  return (
    <>
      <StatusBar
        barStyle={isFocused || isDarkMode ? 'light-content' : 'dark-content'}
        backgroundColor="transparent"
        translucent
      />
      <LinearGradient pointerEvents="none" colors={isDarkMode ? DARK : LIGHT} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
    </>
  );
};

const PEOPLE = {
  plumber: { source: require('../assets/welcome/plumber.png'), ratio: 1058 / 808 },
  beautician: { source: require('../assets/welcome/beautician.png'), ratio: 899 / 900 },
};

/** A Kwickly professional standing behind the card below: put it in a row without bottom space. */
export const AuthPerson = ({ who, width, height }) => {
  const { source, ratio } = PEOPLE[who];
  return (
    <View style={[styles.person, { width, height }]} accessible={false}>
      <Image source={source} style={{ width, height: width * ratio }} fadeDuration={0} />
    </View>
  );
};

const styles = StyleSheet.create({
  person: { alignSelf: 'flex-end', overflow: 'hidden' },
});
