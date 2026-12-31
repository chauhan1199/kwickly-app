import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Image, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { Text } from '../../components/ui/Text';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { SearchBar } from '../../components/ui/SearchBar';
import { SkeletonList } from '../../components/ui/Skeleton';
import { useTheme } from '../../context/ThemeContext';
import { jobService } from '../../services/jobService';
import { getImageUrl } from '../../utils/helpers';
import { getCategoryIcon, getCategoryLocalImage } from '../../utils/categoryTheme';
import { matchesSearch } from '../../i18n';

const COLUMNS = 3;

const CategoryCard = ({ category, styles, onPress }) => {
  const [failed, setFailed] = useState(false);
  const remote = getImageUrl(category.imageUrl);
  const image = !failed && remote ? { uri: remote } : getCategoryLocalImage(category.name);
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} accessibilityRole="button">
      {image ? (
        <Image source={image} style={styles.photo} onError={() => setFailed(true)} />
      ) : (
        <View style={[styles.photo, styles.photoEmpty]}>
          <Text style={styles.emoji}>{getCategoryIcon(category.name, category.icon)}</Text>
        </View>
      )}
      <Text style={styles.name} numberOfLines={2}>{category.name}</Text>
    </TouchableOpacity>
  );
};

/** The service list for people without an account. An account is asked for only when they book. */
const ExploreScreen = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = createStyles(theme);
  const [categories, setCategories] = useState([]);
  const [query, setQuery] = useState('');
  const [state, setState] = useState('loading');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const res = await jobService.getCategories();
      setCategories((res.data?.data || []).filter((c) => c?.name));
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    if (!query.trim()) return categories;
    return categories.filter((c) => matchesSearch(c.name, query) || c.subcategories?.some((s) => matchesSearch(s.name, query)));
  }, [categories, query]);

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <ChevronLeft size={20} color={theme.colors.text} />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>Explore services</Text>
        <TouchableOpacity style={styles.signIn} onPress={() => navigation.navigate('Login')} accessibilityRole="button">
          <Text style={styles.signInText}>Sign In</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.search}>
        <SearchBar value={query} onChangeText={setQuery} theme={theme} placeholder="Search services" />
      </View>

      {state === 'loading' ? (
        <SkeletonList />
      ) : (
        <FlatList
          data={shown}
          key={COLUMNS}
          numColumns={COLUMNS}
          keyExtractor={(c) => String(c._id)}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <CategoryCard
              category={item}
              styles={styles}
              onPress={() => navigation.navigate('SubCategories', {
                id: item._id, name: item.name, icon: item.icon, imageUrl: item.imageUrl, subs: item.subcategories || [],
              })}
            />
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                {state === 'error' ? 'Could not load services. Check your internet and try again.' : 'No matching services found'}
              </Text>
              {state === 'error' && (
                <TouchableOpacity style={styles.retry} onPress={load} accessibilityRole="button">
                  <Text style={styles.retryText}>Try Again</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
};

const createStyles = (theme) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  back: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface2 || theme.colors.surface },
  title: { flex: 1, fontSize: 19, fontWeight: '800', color: theme.colors.text },
  signIn: { paddingHorizontal: 14, height: 36, borderRadius: 11, justifyContent: 'center', backgroundColor: 'rgba(108, 71, 255, 0.14)' },
  signInText: { fontSize: 13, fontWeight: '700', color: '#6C47FF' },
  search: { paddingHorizontal: 16, paddingBottom: 12 },
  list: { paddingHorizontal: 16, paddingBottom: 32, gap: 12 },
  row: { gap: 10 },
  card: {
    flex: 1,
    maxWidth: '31.5%',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  photo: { width: 58, height: 58, borderRadius: 18, marginBottom: 8 },
  photoEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(108, 71, 255, 0.12)' },
  emoji: { fontSize: 26 },
  name: { fontSize: 12, fontWeight: '600', textAlign: 'center', color: theme.colors.text },
  empty: { paddingVertical: 48, alignItems: 'center', gap: 16 },
  emptyText: { fontSize: 14, textAlign: 'center', color: theme.colors.textDim },
  retry: { paddingHorizontal: 20, height: 42, borderRadius: 13, justifyContent: 'center', backgroundColor: '#6C47FF' },
  retryText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});

export default ExploreScreen;
