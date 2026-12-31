import React from 'react';
import { StyleSheet, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { TouchableOpacity } from '../src/components/ui/Touchable';

const render = (props) => {
  let tree;
  act(() => { tree = renderer.create(<TouchableOpacity {...props}><Text>Pay</Text></TouchableOpacity>); });
  return tree;
};
const hostStyle = (tree) => StyleSheet.flatten(tree.toJSON().props.style);
const pressEvent = { persist: () => {}, dispatchConfig: {}, nativeEvent: {} };

describe('Touchable', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('keeps the given style and adds a resting scale', () => {
    const style = hostStyle(render({ style: { height: 52, borderRadius: 16 }, onPress: () => {} }));
    expect(style).toMatchObject({ height: 52, borderRadius: 16, transform: [{ scale: 1 }] });
  });

  test('a modal backdrop never scales', () => {
    expect(hostStyle(render({ activeOpacity: 1, style: { flex: 1 } })).transform).toBeUndefined();
  });

  test('an existing transform is left alone', () => {
    const transform = [{ rotate: '45deg' }];
    expect(hostStyle(render({ style: { transform } })).transform).toEqual(transform);
  });

  test('press handlers from the screen still run', () => {
    const onPress = jest.fn();
    const onPressIn = jest.fn();
    const onPressOut = jest.fn();
    const tree = render({ onPress, onPressIn, onPressOut });
    const inner = tree.root.findAll((n) => n.type !== TouchableOpacity && n.props.onPress === onPress)[0];
    act(() => {
      inner.props.onPressIn(pressEvent);
      inner.props.onPress(pressEvent);
      inner.props.onPressOut(pressEvent);
      jest.runAllTimers();
    });
    expect([onPressIn, onPress, onPressOut].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });
});
