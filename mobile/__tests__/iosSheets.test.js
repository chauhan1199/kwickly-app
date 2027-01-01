/**
 * iOS opens one native Modal at a time; a second one asked for too early never appears.
 * Sheets must wait for each other, and dialogs must not depend on a native Modal at all.
 */
import React from 'react';
import { Modal as NativeModal, Platform, Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('react-native-screens', () => {
  const { View } = require('react-native');
  return { FullWindowOverlay: ({ children }) => <View testID="overlay">{children}</View> };
});
jest.mock('../src/components/iso/IsoIcon', () => 'IsoIcon');
jest.mock('../src/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false, theme: { colors: {} } }) }));

const Modal = require('../src/components/ui/Modal').default;
const CustomAlert = require('../src/components/ui/CustomAlert').default;

const nativeOpen = (r) => r.root.findAllByType(NativeModal).filter((m) => m.props.visible).length;
const overlays = (r) => r.root.findAll((n) => n.type === 'View' && n.props.testID === 'overlay').length;
const Two = ({ a, b }) => (
  <>
    <Modal visible={a}><Text>A</Text></Modal>
    <Modal visible={b}><Text>B</Text></Modal>
  </>
);

const os = Platform.OS;
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { Platform.OS = os; jest.runOnlyPendingTimers(); jest.useRealTimers(); });

const mount = (el) => { let r; ReactTestRenderer.act(() => { r = ReactTestRenderer.create(el); }); return r; };
const act = (fn) => ReactTestRenderer.act(fn);

it('iOS: the next sheet opens only after the previous one has slid away', () => {
  Platform.OS = 'ios';
  const r = mount(<Two a b={false} />);
  expect(nativeOpen(r)).toBe(1);
  act(() => r.update(<Two a={false} b />));
  expect(nativeOpen(r)).toBe(0);
  act(() => jest.advanceTimersByTime(650));
  expect(nativeOpen(r)).toBe(1);
  act(() => r.unmount());
});

it('iOS: a sheet opened on top of an open one is drawn above it, and the count stays right', () => {
  Platform.OS = 'ios';
  jest.advanceTimersByTime(2000);
  const r = mount(<Two a b={false} />);
  act(() => r.update(<Two a b />));
  expect([nativeOpen(r), overlays(r)]).toEqual([1, 1]);
  act(() => r.update(<Two a={false} b={false} />));
  act(() => jest.advanceTimersByTime(650));
  act(() => r.update(<Two a={false} b />));
  expect([nativeOpen(r), overlays(r)]).toEqual([1, 0]);
  act(() => r.unmount());
});

it('iOS: a dialog does not use a native Modal; Android does', () => {
  Platform.OS = 'ios';
  const ios = mount(<CustomAlert visible title="Hi" />);
  expect([nativeOpen(ios), overlays(ios)]).toEqual([0, 1]);
  act(() => ios.unmount());
  Platform.OS = 'android';
  const android = mount(<CustomAlert visible title="Hi" />);
  expect([nativeOpen(android), overlays(android)]).toEqual([1, 0]);
  act(() => android.unmount());
});

it('Android: sheets open at once, as before', () => {
  Platform.OS = 'android';
  const r = mount(<Two a b />);
  expect(nativeOpen(r)).toBe(2);
  act(() => r.unmount());
});
