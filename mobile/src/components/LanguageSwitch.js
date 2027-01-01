import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Languages } from 'lucide-react-native';
import { Text } from './ui/Text';
import { TouchableOpacity } from './ui/Touchable';
import { useTheme } from '../context/ThemeContext';
import { LANGUAGES, setLanguage, useLanguage } from '../i18n';

/** English / हिन्दी / ગુજરાતી side by side: one tap changes the whole app. `compact` shows short names, `onPurple` suits the purple opening screen. */
export const LanguageSwitch = ({ compact = false, onPurple = false, style }) => {
  const { theme, isDarkMode } = useTheme();
  const lang = useLanguage();
  const labelColor = (chosen) => {
    if (onPurple) return chosen ? '#3A18B8' : '#FFFFFF';
    return chosen ? '#FFFFFF' : theme.colors.textDim;
  };
  return (
    <View
      accessibilityRole="radiogroup"
      style={[
        styles.track,
        { backgroundColor: isDarkMode ? '#0F172A' : '#F1F5F9', borderColor: theme.colors.border },
        onPurple && styles.trackOnPurple,
        style,
      ]}
    >
      {LANGUAGES.map(({ id, name, short }) => {
        const chosen = id === lang;
        return (
          <TouchableOpacity
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ selected: chosen }}
            accessibilityLabel={name}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => setLanguage(id)}
            style={[styles.option, compact ? styles.optionCompact : styles.optionWide, onPurple && styles.optionOnPurple, chosen && styles.optionChosen, chosen && onPurple && styles.optionChosenOnPurple]}
          >
            <Text raw numberOfLines={1} style={[styles.label, { color: labelColor(chosen) }]}>
              {compact ? short : name}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

/** The language setting for the profile and settings lists. */
export const LanguageRow = ({ style }) => {
  const { theme } = useTheme();
  return (
    <View style={[styles.row, style]}>
      <View style={styles.rowHead}>
        <View style={styles.iconBox}>
          <Languages size={22} color="#6C47FF" />
        </View>
        <View style={styles.rowText}>
          <Text style={[styles.title, { color: theme.colors.text }]}>Language</Text>
          <Text style={[styles.sub, { color: theme.colors.textDim }]}>Choose the language of the app</Text>
        </View>
      </View>
      <LanguageSwitch />
    </View>
  );
};

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 12, borderWidth: 1, padding: 3, gap: 3 },
  option: { borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  optionWide: { flex: 1, height: 36, paddingHorizontal: 4 },
  optionCompact: { height: 28, minWidth: 34, paddingHorizontal: 8 },
  optionChosen: { backgroundColor: '#6C47FF' },
  trackOnPurple: { backgroundColor: 'rgba(255, 255, 255, 0.18)', borderWidth: 0, borderRadius: 20 },
  optionOnPurple: { height: 36, minWidth: 40, borderRadius: 17 },
  optionChosenOnPurple: { backgroundColor: '#FFFFFF' },
  label: { fontSize: 13, fontWeight: '700' },
  row: { gap: 12 },
  rowHead: { flexDirection: 'row', alignItems: 'center' },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(108, 71, 255, 0.14)',
  },
  rowText: { flex: 1, marginLeft: 14 },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
});
