import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SERVER_BASE_URL } from '../config/env';
import { translatorHost } from '../i18n/translator';

const TRANSLATOR_PATH = '/translator/';
const PAGE = `${SERVER_BASE_URL}${TRANSLATOR_PATH}app.html`;
const IDLE_MS = 3000; // gives the memory back as soon as there is nothing left to translate
const GIVE_UP_MS = 240000; // the first download on a slow connection takes a while

const close = () => translatorHost.close('stopped');

/** The hidden page that translates typed text; see i18n/translator.js. */
const TranslatorHost = () => {
  const open = useSyncExternalStore(translatorHost.subscribe, translatorHost.isOpen, translatorHost.isOpen);
  const web = useRef(null);
  const last = useRef(0);

  useEffect(() => {
    if (!open) return undefined;
    last.current = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - last.current > (translatorHost.isBusy() ? GIVE_UP_MS : IDLE_MS)) close();
    }, 1000);
    return () => clearInterval(timer);
  }, [open]);

  if (!open) return null;
  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        ref={web}
        source={{ uri: PAGE }}
        originWhitelist={[SERVER_BASE_URL]}
        onShouldStartLoadWithRequest={({ url }) => url === PAGE}
        onMessage={({ nativeEvent }) => {
          last.current = Date.now();
          translatorHost.receive(nativeEvent.data, web.current);
        }}
        onError={close}
        onHttpError={close}
        onRenderProcessGone={translatorHost.crashed}
        onContentProcessDidTerminate={translatorHost.crashed}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
      />
    </View>
  );
};

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, left: 0, bottom: 0, opacity: 0, overflow: 'hidden' },
});

export default TranslatorHost;
