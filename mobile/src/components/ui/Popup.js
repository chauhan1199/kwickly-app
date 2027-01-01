import React, { useEffect, useRef } from 'react';
import { Animated, Keyboard, Modal, Platform, StyleSheet } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';

const FadeIn = ({ children }) => {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [opacity]);
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>{children}</Animated.View>;
};

/**
 * The layer a dialog is drawn on.
 * iOS shows only one <Modal> at a time: a dialog asked for while a sheet is open (or still closing)
 * never appears, and neither does any later one. There it is drawn above everything instead.
 * Android opens every Modal in a window of its own, so a Modal is right (and handles the back button).
 */
const Popup = ({ children, onRequestClose }) => {
  useEffect(() => { Keyboard.dismiss(); }, []);

  if (Platform.OS === 'ios') {
    return <FullWindowOverlay><FadeIn>{children}</FadeIn></FullWindowOverlay>;
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onRequestClose}>
      {children}
    </Modal>
  );
};

export default Popup;
