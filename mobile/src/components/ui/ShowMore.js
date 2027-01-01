import React from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { Text } from './Text';
import { TouchableOpacity } from './Touchable';
import { useTheme } from '../../context/ThemeContext';

/** Loads the next, older part of a long list */
const ShowMore = ({ onPress, loading }) => {
  const { theme } = useTheme();
  return (
    <TouchableOpacity
      style={[styles.btn, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
    >
      {loading ? <ActivityIndicator color={theme.colors.primary} /> : <Text style={[styles.text, { color: theme.colors.primary }]}>Show more</Text>}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  btn: { minHeight: 46, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  text: { fontSize: 14, fontWeight: '800' },
});

export default ShowMore;
