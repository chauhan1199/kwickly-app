import React from 'react';
import { View, Image, StyleSheet, Dimensions, useWindowDimensions } from 'react-native';
import { Text } from './Text';
import { TouchableOpacity } from './Touchable';
import { Star } from 'lucide-react-native';
import { getImageUrl } from '../../utils/helpers';
import { getServicePhoto } from '../../utils/serviceImages';

export const getServiceImage = getServicePhoto;

// Real customer rating for a category, as sent by GET /categories ({ average, count }).
// Returns null when the category has no reviews yet so callers show "New" instead of a number.
export const getServiceRating = (cat) => {
  const r = cat?.rating;
  const average = Number(r?.average) || 0;
  const count = Number(r?.count) || 0;
  if (average <= 0 || count <= 0) return null;
  return { rating: Math.round(average * 10) / 10, reviews: count };
};

export const ServiceCard = ({ cat, index, theme, isLast, onPress, style }) => {
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = style?.width || Math.min(145, Math.max(96, Math.floor((windowWidth - 32 - 24) / 3)));
  const realRating = getServiceRating(cat);
  const [imgError, setImgError] = React.useState(false);
  const resolvedNetworkImg = !imgError && cat.imageUrl ? getImageUrl(cat.imageUrl) : null;
  const localImg = cat.localImage || getServiceImage(cat.name || cat.label);

  return (
    <TouchableOpacity
      style={[
        styles.serviceCard, 
        { 
          width: cardWidth,
          backgroundColor: theme.colors.card, 
          borderColor: theme.colors.border,
          marginRight: isLast ? 0 : 12 
        },
        style
      ]}
      onPress={() => onPress(cat)}
      activeOpacity={0.88}
    >
      <View style={[styles.serviceCardImgBox, { height: cardWidth * 0.95, backgroundColor: theme.colors.card }]}>
        {resolvedNetworkImg ? (
          <Image
            source={{ uri: resolvedNetworkImg }}
            style={styles.serviceCardImg}
            resizeMode="cover"
            onError={() => setImgError(true)}
          />
        ) : localImg ? (
          <Image source={localImg} style={styles.serviceCardImg} resizeMode="cover" />
        ) : (
          <View style={[styles.serviceCardImgFallback, { backgroundColor: theme.colors.surface2 }]} />
        )}
      </View>
      <View style={styles.serviceCardFooter}>
        <Text style={[styles.serviceCardName, { color: theme.colors.text }]} numberOfLines={2}>{cat.label || cat.name}</Text>
        <View style={styles.serviceCardRatingRow}>
          {realRating ? (
            <>
              <Star size={12} color="#F5A623" fill="#F5A623" />
              <Text style={styles.serviceCardRating}> {realRating.rating.toFixed(1)} ({realRating.reviews})</Text>
            </>
          ) : (
            <Text style={styles.serviceCardRating}>New</Text>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  serviceCard: {
    marginBottom: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#f0f0f0',
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  serviceCardImgBox: {
    width: '100%',
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  serviceCardImg: {
    width: '100%',
    height: '100%',
  },
  serviceCardImgFallback: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  serviceCardFooter: {
    padding: 10,
    paddingBottom: 12,
    minHeight: 72,
    flexGrow: 1,
    justifyContent: 'space-between',
  },
  serviceCardName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1a1a2e',
    lineHeight: 17,
    minHeight: 34,
    marginBottom: 4,
  },
  serviceCardRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 16,
  },
  serviceCardRating: {
    fontSize: 11,
    color: '#666',
    fontWeight: '500',
  },
});
