import React, { useRef, useState, useEffect } from 'react';
import {
  FlatList,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from './Text';
import { TouchableOpacity } from './Touchable';
import IsoIcon from '../iso/IsoIcon';
import { useIsFocused } from '@react-navigation/native';
import LinearGradient from 'react-native-linear-gradient';
import { useReduceMotion } from '../../hooks/useReduceMotion';

const GRADIENTS = [
  ['#6C47FF', '#9575FF'],
  ['#FF6B4A', '#FF9F7A'],
  ['#0D9488', '#2DD4BF'],
  ['#2563EB', '#60A5FA'],
];


export const PromoCarousel = ({
  promos = [],
  itemWidth,
  autoPlayInterval = 2000,
  onPress,
  style,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = itemWidth || (windowWidth - 32);
  const flatListRef = useRef(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const currentIndexRef = useRef(0);
  const directionRef = useRef(1);
  // Stands still behind other screens, and when the phone is set to reduce motion
  const isFocused = useIsFocused();
  const reduceMotion = useReduceMotion();
  const autoPlay = isFocused && !reduceMotion;

  // Only real, admin-created promotions — no placeholder code that would fail at checkout
  const displayPromos = Array.isArray(promos) ? promos : [];

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    if (!autoPlay || displayPromos.length <= 1) return;

    const interval = setInterval(() => {
      let nextIndex = currentIndexRef.current + directionRef.current;
      if (nextIndex >= displayPromos.length) {
        directionRef.current = -1;
        nextIndex = Math.max(0, displayPromos.length - 2);
      } else if (nextIndex < 0) {
        directionRef.current = 1;
        nextIndex = Math.min(1, displayPromos.length - 1);
      }

      currentIndexRef.current = nextIndex;
      setCurrentIndex(nextIndex);

      flatListRef.current?.scrollToOffset({
        offset: nextIndex * (cardWidth + 10),
        animated: true,
      });
    }, autoPlayInterval);

    return () => clearInterval(interval);
  }, [displayPromos.length, autoPlayInterval, cardWidth, autoPlay]);

  const handleScroll = (event) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(offsetX / (cardWidth + 10));
    if (index !== currentIndexRef.current && index >= 0 && index < displayPromos.length) {
      currentIndexRef.current = index;
      setCurrentIndex(index);
    }
  };

  const renderItem = ({ item, index }) => {
    const gradientColors = GRADIENTS[index % GRADIENTS.length];
    const icon =
      item.type === 'FREE_DELIVERY' ? 'truck' :
      item.type === 'FLAT_DISCOUNT' ? 'cash' :
      item.type === 'FIRST_ORDER' ? 'gift' : 'coins';

    const discountText =
      item.type === 'PERCENTAGE_DISCOUNT' ? `${item.value}% OFF` :
      item.type === 'FLAT_DISCOUNT' ? `₹${item.value} OFF` :
      item.type === 'FREE_DELIVERY' ? 'FREE DELIVERY' :
      'SPECIAL OFFER';

    return (
      <LinearGradient
        colors={gradientColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.promoBanner, { width: cardWidth }]}
      >
        <View style={styles.promoDiscCircle}>
          <IsoIcon name={icon} size={36} />
        </View>
        <View style={styles.promoContent}>
          <Text style={styles.promoLine1} numberOfLines={1}>
            {item.description || item.title || `Get ${discountText}!`}
          </Text>
          <Text style={styles.promoLine2}>
            Use code: <Text raw style={styles.promoCode}>{item.code}</Text>
          </Text>
        </View>
        <TouchableOpacity
          style={styles.promoBookBtn}
          onPress={() => onPress && onPress(item)}
          activeOpacity={0.85}
        >
          <Text style={styles.promoBookBtnText}>Book Now</Text>
        </TouchableOpacity>
      </LinearGradient>
    );
  };

  if (displayPromos.length === 0) return null;

  return (
    <View style={[styles.container, style]}>
      <FlatList
        ref={flatListRef}
        data={displayPromos}
        renderItem={renderItem}
        keyExtractor={(item, index) => item._id || item.code || index.toString()}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={cardWidth + 10}
        snapToAlignment="start"
        decelerationRate="fast"
        onMomentumScrollEnd={handleScroll}
        ItemSeparatorComponent={() => <View style={{ width: 10 }} />}
      />

      {displayPromos.length > 1 && (
        <View style={styles.dotsRow}>
          {displayPromos.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                currentIndex === i ? styles.activeDot : styles.inactiveDot,
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 4,
  },
  promoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    padding: 14,
    paddingHorizontal: 16,
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 4,
  },
  promoDiscCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.22)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  promoContent: {
    flex: 1,
    paddingLeft: 12,
    paddingRight: 6,
  },
  promoLine1: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
    lineHeight: 18,
  },
  promoLine2: {
    fontSize: 11.5,
    color: 'rgba(255,255,255,0.92)',
    marginTop: 3,
  },
  promoCode: {
    fontWeight: '900',
    color: '#FFE082',
    letterSpacing: 0.5,
  },
  promoBookBtn: {
    backgroundColor: '#fff',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  promoBookBtnText: {
    color: '#6C47FF',
    fontWeight: '800',
    fontSize: 12,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  dot: {
    height: 4,
    borderRadius: 2,
  },
  activeDot: {
    width: 16,
    backgroundColor: '#6C47FF',
  },
  inactiveDot: {
    width: 5,
    backgroundColor: '#D1D5DB',
  },
});

export default PromoCarousel;
