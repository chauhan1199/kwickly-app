import React, { useCallback, useState } from 'react';
import { FlatList, Image, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Heart } from 'lucide-react-native';
import AppBar from '../../components/AppBar';
import FavouriteButton from '../../components/FavouriteButton';
import { Text } from '../../components/ui/Text';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { SkeletonList } from '../../components/ui/Skeleton';
import { useTheme } from '../../context/ThemeContext';
import { customerService } from '../../services/customerService';
import { countOf, getImageUrl } from '../../utils/helpers';
import { getRealRating } from '../../utils/geo';

const FavouriteWorkersScreen = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = createStyles(theme);
  const [workers, setWorkers] = useState(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await customerService.getFavourites();
      const list = res?.data?.data;
      setWorkers(Array.isArray(list) ? list : []);
      setFailed(false);
    } catch (e) {
      setFailed(true);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const renderWorker = ({ item }) => {
    const rating = getRealRating(item.rating);
    const jobs = countOf(item.completedJobs || 0, 'job');
    const services = (item.services || []).filter((s) => s?.isActive !== false).map((s) => s?.category?.name).filter(Boolean);
    // The worker's own page lists the services with their prices, and books this worker
    const open = () => navigation.navigate('WorkerProfile', { worker: item });
    return (
      <TouchableOpacity style={styles.card} onPress={open} activeOpacity={0.85}>
        {item.profileImage ? (
          <Image source={{ uri: getImageUrl(item.profileImage) }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarEmpty]}><Text initial style={styles.avatarText}>{item.name || 'W'}</Text></View>
        )}
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>{item.name || 'Worker'}</Text>
          {services.length ? <Text style={styles.sub} numberOfLines={1}>{services.join(', ')}</Text> : null}
          <Text style={styles.sub}>{rating ? `★ ${rating.toFixed(1)}` : 'New'} · {jobs} done</Text>
        </View>
        <FavouriteButton workerId={item._id} style={styles.heart} onChanged={load} />
        <View style={styles.bookBtn}><Text style={styles.bookText}>Book</Text></View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <AppBar showBack title="Favourite Workers" hideRightIcons />
      {workers === null && !failed ? <SkeletonList /> : (
        <FlatList
          data={workers || []}
          keyExtractor={(item) => String(item._id)}
          renderItem={renderWorker}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListEmptyComponent={(
            <View style={styles.empty}>
              <Heart size={44} color={theme.colors.textDim} />
              <Text style={styles.emptyTitle}>{failed ? 'Could not load' : 'No favourite workers yet'}</Text>
              <Text style={styles.emptySub}>
                {failed ? 'Please check your connection and try again.' : 'Tap the heart on a worker you liked to book the same one again.'}
              </Text>
              {failed ? (
                <TouchableOpacity style={styles.retry} onPress={load}><Text style={styles.bookText}>Retry</Text></TouchableOpacity>
              ) : null}
            </View>
          )}
        />
      )}
    </View>
  );
};

const createStyles = (theme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: 16, paddingBottom: 32, flexGrow: 1 },
  card: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: 18,
    borderWidth: 1, borderColor: theme.colors.border, padding: 12, marginBottom: 12,
  },
  avatar: { width: 52, height: 52, borderRadius: 16 },
  avatarEmpty: { backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  info: { flex: 1, marginLeft: 12 },
  name: { fontSize: 15.5, fontWeight: '800', color: theme.colors.text },
  sub: { fontSize: 12.5, color: theme.colors.textDim, marginTop: 2 },
  heart: { padding: 8 },
  bookBtn: { backgroundColor: theme.colors.primary, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  bookText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.text, marginTop: 12 },
  emptySub: { fontSize: 13.5, color: theme.colors.textDim, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  retry: { backgroundColor: theme.colors.primary, borderRadius: 12, paddingHorizontal: 24, paddingVertical: 11, marginTop: 16 },
});

export default FavouriteWorkersScreen;
