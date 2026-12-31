import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput as Box } from 'react-native';

jest.mock('../src/context/ThemeContext', () => ({
  useTheme: () => ({ theme: { colors: { placeholder: '#999', primary: '#6C47FF' } }, isDarkMode: false }),
}));
jest.mock('../src/i18n', () => ({
  tr: (text) => (text === 'Near Shiv Temple' ? 'शिव मंदिर के पास' : text),
  useLanguage: () => 'hi',
}));

const { TextInput } = require('../src/components/ui/TextField');

test('a box shows the translation, but only the real text is edited and saved', () => {
  const onChangeText = jest.fn();
  let tree;
  act(() => { tree = renderer.create(<TextInput translated value="Near Shiv Temple" onChangeText={onChangeText} />); });
  const box = () => tree.root.findByType(Box).props;
  expect(box().value).toBe('शिव मंदिर के पास');

  // a key that arrives before the real text is back is dropped
  act(() => box().onChangeText('शिव मंदिर के पास a'));
  expect(onChangeText).not.toHaveBeenCalled();

  act(() => box().onFocus({}));
  expect(box().value).toBe('Near Shiv Temple');
  act(() => box().onChangeText('शिव मंदिर के पास a'));
  expect(onChangeText).not.toHaveBeenCalled();
  act(() => box().onChangeText('Near Shiv Temple 2'));
  expect(onChangeText).toHaveBeenCalledWith('Near Shiv Temple 2');

  act(() => box().onBlur({}));
  expect(box().value).toBe('शिव मंदिर के पास');
});

test('an ordinary box is never changed', () => {
  let tree;
  act(() => { tree = renderer.create(<TextInput value="Near Shiv Temple" onChangeText={jest.fn()} />); });
  expect(tree.root.findByType(Box).props.value).toBe('Near Shiv Temple');
});
