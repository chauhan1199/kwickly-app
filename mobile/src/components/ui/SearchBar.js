import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, StyleSheet } from 'react-native';
import { AnimatedText, Text } from './Text';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { TouchableOpacity } from './Touchable';
import { TextInput } from './TextField';
import { useReduceMotion } from '../../hooks/useReduceMotion';

const PURPLE = '#6C47FF';
const HINT_MS = 2600;

// "Search for “Plumber”" with the quoted word rolling to the next one.
const RollingHint = ({ hints, color, strongColor }) => {
  const [index, setIndex] = useState(0);
  const y = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (hints.length < 2 || reduceMotion) return undefined;
    const roll = (toValue, easing) => Animated.timing(y, { toValue, duration: 220, easing, useNativeDriver: true });
    const timer = setInterval(() => {
      roll(-1, Easing.in(Easing.quad)).start(({ finished }) => {
        if (!finished) return;
        setIndex((i) => i + 1);
        y.setValue(1);
        roll(0, Easing.out(Easing.quad)).start();
      });
    }, HINT_MS);
    return () => {
      clearInterval(timer);
      y.stopAnimation();
      y.setValue(0);
    };
  }, [hints.length, reduceMotion, y]);

  return (
    <View
      style={[styles.hint, { pointerEvents: 'none' }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={[styles.hintText, { color }]}>Search for </Text>
      <AnimatedText
        numberOfLines={1}
        style={[
          styles.hintText,
          styles.hintWord,
          {
            color: strongColor,
            opacity: y.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
            transform: [{ translateY: y.interpolate({ inputRange: [-1, 1], outputRange: [-14, 14] }) }],
          },
        ]}
      >
        “{hints[index % hints.length]}”
      </AnimatedText>
    </View>
  );
};

export const SearchBar = ({ 
  value, 
  onChangeText, 
  onFilterPress, 
  theme,
  style,
  hints,
  placeholder = "Search for a service"
}) => {
  const [focused, setFocused] = useState(false);
  const colors = theme?.colors || {};
  const placeholderColor = colors.placeholder || '#718096';
  const showHints = !value && !focused && hints?.length > 0;

  return (
    <View
      style={[
        styles.searchBar,
        { backgroundColor: colors.card || '#fff', borderColor: focused ? (colors.primary || PURPLE) : (colors.border || '#E2E8F0') },
        style,
      ]}
    >
      <Search size={19} strokeWidth={2.4} color={colors.primary || PURPLE} style={styles.searchIcon} />
      <View style={styles.field}>
        {showHints ? (
          <RollingHint hints={hints} color={placeholderColor} strongColor={colors.textMuted || '#64748B'} />
        ) : null}
        <TextInput
          style={[styles.input, { color: colors.text || '#1E293B' }]}
          placeholder={showHints ? '' : placeholder}
          accessibilityLabel={placeholder}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoCorrect={false}
          returnKeyType="search"
        />
      </View>
      {value && value.length > 0 ? (
        <TouchableOpacity 
          style={[styles.clearBtn, { backgroundColor: colors.surface2 || '#F1F5F9' }]} 
          onPress={() => onChangeText('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <X size={16} color={colors.textMuted || '#64748B'} />
        </TouchableOpacity>
      ) : onFilterPress ? (
        <TouchableOpacity
          style={[styles.filterBtn, { backgroundColor: colors.primary || PURPLE }]}
          onPress={onFilterPress}
          accessibilityRole="button"
          accessibilityLabel="Filters"
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <SlidersHorizontal size={16} color="#fff" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  searchBar: {
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 8,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 4,
  },
  searchIcon: {
    marginRight: 10,
    flexShrink: 0,
  },
  field: {
    flex: 1,
    justifyContent: 'center',
  },
  input: {
    fontSize: 15,
    fontWeight: '500',
    paddingVertical: 10,
    paddingHorizontal: 0,
  },
  hint: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  hintText: {
    fontSize: 15,
    fontWeight: '500',
  },
  hintWord: {
    flexShrink: 1,
    fontWeight: '600',
  },
  filterBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
    marginLeft: 6,
  },
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
});
