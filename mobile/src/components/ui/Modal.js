import React, { useEffect, useState } from 'react';
import { Modal as NativeModal, Platform, StyleSheet, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';

/**
 * Use this instead of react-native's Modal.
 *
 * iOS cannot open a Modal while another one is open or still sliding away: the second one never
 * appears ("Add money" closing and the UPI sheet opening in the same moment, for example).
 * So on iOS a Modal waits until the previous one is gone, and one opened on top of another
 * is drawn in a layer above it. On Android this is just react-native's Modal.
 */
const CLOSING_MS = 600; // the slide-out takes about 0.5 s

let openCount = 0;
let closingUntil = 0;
const closingLeft = () => Math.max(0, closingUntil - Date.now());

/** Wait for this after closing a sheet and before opening a camera, gallery or share screen. */
export const sheetClosed = () => new Promise((resolve) => {
  // One frame first, so that the sheet closed just now has been counted
  setTimeout(() => setTimeout(resolve, Platform.OS === 'ios' ? closingLeft() : 0), 50);
});

const IosModal = ({ visible, children, ...rest }) => {
  const [mode, setMode] = useState(null); // null | 'native' | 'overlay'

  useEffect(() => {
    if (!visible) return undefined;
    let isNative = false;
    const show = () => {
      isNative = openCount === 0;
      if (isNative) openCount += 1;
      setMode(isNative ? 'native' : 'overlay');
    };
    const wait = openCount > 0 ? 0 : closingLeft();
    const timer = wait ? setTimeout(show, wait) : show();
    return () => {
      clearTimeout(timer);
      if (isNative) {
        openCount -= 1;
        closingUntil = Date.now() + CLOSING_MS;
      }
      setMode(null);
    };
  }, [visible]);

  if (visible && mode === 'overlay') {
    return (
      <FullWindowOverlay>
        <View style={StyleSheet.absoluteFill}>{children}</View>
      </FullWindowOverlay>
    );
  }
  return <NativeModal {...rest} visible={Boolean(visible) && mode === 'native'}>{children}</NativeModal>;
};

const Modal = (props) => (Platform.OS === 'ios' ? <IosModal {...props} /> : <NativeModal {...props} />);

export default Modal;
