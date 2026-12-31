import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isMachineText, useLanguage } from '../../i18n';
import { Text } from './Text';

/**
 * Something a person typed (a message, job details, a review) in the reader's language. A machine can be wrong, so
 * the words as they were typed are one tap away. `linkFirst` puts that link above a long text.
 */
export const TypedText = ({ children, style, linkStyle, numberOfLines, linkFirst = false }) => {
  useLanguage();
  const [original, setOriginal] = useState(false);
  const [, setDone] = useState(0); // draws again when the translation arrives, so the link appears with it
  const text = String(children ?? '');
  const link = isMachineText(text) ? (
    <Text
      accessibilityRole="button"
      suppressHighlighting
      onPress={() => setOriginal((x) => !x)}
      style={[style, styles.link, linkStyle]}
    >
      {original ? 'See translation' : 'See original'}
    </Text>
  ) : null;
  return (
    <View style={styles.box}>
      {linkFirst ? link : null}
      <Text raw={original} onTranslated={() => setDone((n) => n + 1)} style={style} numberOfLines={numberOfLines}>{text}</Text>
      {linkFirst ? null : link}
    </View>
  );
};

const styles = StyleSheet.create({
  box: { flexShrink: 1 },
  link: { fontSize: 11, lineHeight: 18, fontWeight: '600', fontStyle: 'normal', opacity: 0.75, marginTop: 2, textDecorationLine: 'underline' },
});
