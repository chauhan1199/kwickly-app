import React, { forwardRef, useReducer, useRef, useState } from 'react';
import { StyleSheet, TextInput as RNTextInput } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { tr, useLanguage } from '../../i18n';
import { MAX_FONT_SCALE, fontFor, hasIndic } from './Text';

const ERROR_COLORS = ['#ef4444', '#dc2626'];

/**
 * Drop-in TextInput with the app's defaults: one readable placeholder colour,
 * brand cursor, matching iOS keyboard, and a brand border while focused
 * (only when the input draws its own border and is not showing an error).
 *
 * `translated`: for names, addresses and notes. While nobody types in it, the box shows them in the chosen language;
 * a tap brings back the real text. Only the real text is ever edited, sent or saved.
 */
export const TextInput = forwardRef(({ style, onFocus, onBlur, onChangeText, translated = false, ...rest }, ref) => {
  const { theme, isDarkMode } = useTheme();
  const [focused, setFocused] = useState(false);
  useLanguage(); // the placeholder changes with the language
  const [, redraw] = useReducer((n) => n + 1, 0);
  // an example amount or number stays as it has to be typed
  const placeholder = /[A-Za-z]/.test(rest.placeholder ?? '') ? tr(rest.placeholder) : rest.placeholder;
  const value = translated && !focused && rest.value ? tr(rest.value, redraw) : rest.value;
  const lastShown = useRef(null);
  if (value !== rest.value) lastShown.current = value;
  // A key pressed before the real text is back would add to the translation: that must never be saved
  const change = translated && onChangeText ? (text) => {
    if (value !== rest.value || (lastShown.current && lastShown.current !== rest.value && text.includes(lastShown.current))) redraw();
    else onChangeText(text);
  } : onChangeText;

  const flat = StyleSheet.flatten(style) || {};
  const hasError = ERROR_COLORS.includes(String(flat.borderColor).toLowerCase());
  const showFocus = focused && flat.borderWidth > 0 && !hasError;

  return (
    <RNTextInput
      ref={ref}
      placeholderTextColor={theme.colors.placeholder}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      selectionColor={theme.colors.primary}
      keyboardAppearance={isDarkMode ? 'dark' : 'light'}
      {...rest}
      value={value}
      onChangeText={change}
      placeholder={placeholder}
      onFocus={(e) => { setFocused(true); onFocus?.(e); }}
      onBlur={(e) => { setFocused(false); onBlur?.(e); }}
      style={[style, fontFor(style, { indic: hasIndic(value || placeholder) }), showFocus && { borderColor: theme.colors.primary }]}
    />
  );
});

TextInput.displayName = 'TextInput';
