import React, { forwardRef, useCallback, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { MAP_BASE_URL, MAP_DARK_BG } from './mapHtml';

// The credit links on the map open in the browser instead of replacing the map.
const CREDIT_HOSTS = /^https:\/\/(openfreemap\.org|www\.openmaptiles\.org|www\.openstreetmap\.org)(\/|$)/;
const onShouldStartLoadWithRequest = (request) => {
  if (!CREDIT_HOSTS.test(request.url || '')) return true;
  Linking.openURL(request.url).catch(() => {});
  return false;
};

/** WebView set up for the Leaflet pages from mapHtml.js, with a spinner until the page is ready. */
const MapWebView = forwardRef(({ html, dark = false, style, onLoadEnd, ...props }, ref) => {
  const [ready, setReady] = useState(false);
  const handleLoadEnd = useCallback((event) => {
    setReady(true);
    onLoadEnd?.(event);
  }, [onLoadEnd]);

  return (
    <View style={[styles.fill, { backgroundColor: dark ? MAP_DARK_BG : '#e9ecf3' }, style]}>
      <WebView
        ref={ref}
        originWhitelist={['*']}
        source={{ html, baseUrl: MAP_BASE_URL }}
        style={styles.web}
        onLoadEnd={handleLoadEnd}
        onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        {...props}
      />
      {!ready && (
        <View pointerEvents="none" style={styles.loading}>
          <ActivityIndicator color="#6C47FF" />
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1, overflow: 'hidden' },
  web: { flex: 1, backgroundColor: 'transparent' },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});

export default MapWebView;
