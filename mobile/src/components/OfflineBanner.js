import React, { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from './ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';

const OfflineBanner = () => {
  const insets = useSafeAreaInsets();
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    // Fetch the current state once (the listener only fires on changes).
    NetInfo.fetch().then(state => setIsOffline(state.isConnected === false)).catch(() => {});
    const unsubscribe = NetInfo.addEventListener(state => {
      setIsOffline(state.isConnected === false); // null only means "not known yet"
    });
    return () => unsubscribe();
  }, []);

  if (!isOffline) return null;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 6 }]}>
      <Text style={styles.text}>No Internet Connection</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#EF4444',
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
});

export default OfflineBanner;
