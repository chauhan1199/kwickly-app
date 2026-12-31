import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { receiptPage } from '../utils/receiptPage';

const GIVE_UP_MS = 15000;
let show = null; // set while the host is on the screen

/** The translated receipt as a PDF (base64). Rejects when this phone cannot draw it. */
export const drawReceiptPdf = (receipt) => new Promise((resolve, reject) => {
  if (show) show({ html: receiptPage(receipt), resolve, reject });
  else reject(new Error('Receipt page is not ready'));
});

/** Hidden page that draws receipts in Hindi and Gujarati; see utils/receiptPage.js. */
const ReceiptPdfHost = () => {
  const [work, setWork] = useState(null);

  useEffect(() => {
    show = (next) => setWork((now) => {
      now?.reject(new Error('Another receipt was opened'));
      return next;
    });
    return () => { show = null; };
  }, []);

  useEffect(() => {
    if (!work) return undefined;
    const timer = setTimeout(() => {
      work.reject(new Error('Receipt took too long'));
      setWork(null);
    }, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [work]);

  if (!work) return null;
  const done = (data) => {
    if (data.pdfBase64) work.resolve(data.pdfBase64);
    else work.reject(new Error(data.error || 'Receipt could not be drawn'));
    setWork(null);
  };
  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        source={{ html: work.html }}
        originWhitelist={['about:blank']}
        onMessage={({ nativeEvent }) => {
          try { done(JSON.parse(nativeEvent.data)); } catch { done({}); }
        }}
        onError={() => done({})}
        onRenderProcessGone={() => done({})}
        javaScriptEnabled
      />
    </View>
  );
};

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, left: 0, bottom: 0, opacity: 0, overflow: 'hidden' },
});

export default ReceiptPdfHost;
