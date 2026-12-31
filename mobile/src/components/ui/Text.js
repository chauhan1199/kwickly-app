import React, { Children, createContext, forwardRef, useContext, useReducer } from 'react';
import { Animated, StyleSheet, Text as RNText } from 'react-native';
import { initialOf, tr, useLanguage } from '../../i18n';

// One font file per weight. The heaviest weights step down one level: Figtree is already strong,
// and a screen where every line is extra bold is hard to read.
const FILES = {
  300: 'Figtree-Regular',
  400: 'Figtree-Regular',
  normal: 'Figtree-Regular',
  500: 'Figtree-Medium',
  600: 'Figtree-SemiBold',
  700: 'Figtree-SemiBold',
  800: 'Figtree-Bold',
  bold: 'Figtree-Bold',
  900: 'Figtree-ExtraBold',
};

/** Large system text still grows the app's text, but not so far that rows and buttons break. */
export const MAX_FONT_SCALE = 1.2;

const INDIC = /[\u0900-\u097F\u0A80-\u0AFF]/;
export const hasIndic = (value) => typeof value === 'string' && INDIC.test(value);

/**
 * The app font for a style, as a style to put after it. The weight is carried by the file name, so
 * fontWeight has to be unset: otherwise iOS picks a different file and Android fakes the bold.
 *
 * Hindi and Gujarati use the phone's own font: Figtree does not have those letters. Their marks need a
 * taller line, and letter spacing would pull joined letters apart.
 */
export const fontFor = (style, { nested = false, indic = false } = {}) => {
  const { fontWeight, fontFamily, fontStyle, fontSize = 14, lineHeight, letterSpacing } = StyleSheet.flatten(style) || {};
  if (indic) {
    return {
      ...(letterSpacing ? { letterSpacing: 0 } : null),
      ...(lineHeight && lineHeight < fontSize * 1.45 ? { lineHeight: Math.ceil(fontSize * 1.45) } : null),
      ...(nested ? { fontFamily: 'System' } : null), // not the parent's Figtree
    };
  }
  if (fontFamily || fontStyle === 'italic') return null; // there is no italic file
  if (nested && fontWeight === undefined) return null; // keep the parent's font
  return { fontFamily: FILES[fontWeight ?? 400] || FILES[400], fontWeight: undefined };
};

const isPlain = (child) => typeof child === 'string' || typeof child === 'number';

// JSX splits "{count} services" into pieces. A sentence can only be translated as a whole, so neighbouring
// pieces are joined first; elements in between (a coloured word) stay where they are.
const translateChildren = (children, onLater) => {
  if (isPlain(children)) return tr(String(children), onLater);
  const out = [];
  let run = null;
  const flush = () => {
    if (run !== null) out.push(tr(run, onLater));
    run = null;
  };
  Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (isPlain(child)) run = (run ?? '') + child;
    else {
      flush();
      out.push(child);
    }
  });
  flush();
  return out.length === 1 ? out[0] : Children.toArray(out);
};

const InsideText = createContext(false);

/**
 * Drop-in Text in the app font and in the chosen language.
 * `raw` shows the text exactly as it is: for codes that have to be typed again. `onTranslated` is called when typed
 * text has been translated. For messages, reviews and job details use TypedText.
 * `initial` shows only the first letter of the name inside, for the round picture of a person.
 */
export const Text = forwardRef(({ style, children, raw = false, initial = false, onTranslated, ...rest }, ref) => {
  const nested = useContext(InsideText);
  const lang = useLanguage();
  const [, redraw] = useReducer((n) => n + 1, 0);
  let shown = children;
  if (initial) shown = initialOf(children);
  else if (!raw && lang !== 'en') shown = translateChildren(children, onTranslated ?? redraw);
  const indic = lang !== 'en' && Children.toArray(shown).some(hasIndic);
  return (
    <RNText ref={ref} maxFontSizeMultiplier={MAX_FONT_SCALE} {...rest} style={[style, fontFor(style, { nested, indic })]}>
      {isPlain(shown) || nested ? shown : <InsideText.Provider value>{shown}</InsideText.Provider>}
    </RNText>
  );
});

Text.displayName = 'Text';

export const AnimatedText = Animated.createAnimatedComponent(Text);
