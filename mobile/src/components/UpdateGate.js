import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Alert, Platform, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Modal from './ui/Modal';
import { Text } from './ui/Text';
import { TypedText } from './ui/TypedText';
import { TouchableOpacity } from './ui/Touchable';
import { useTheme } from '../context/ThemeContext';
import { settingsService } from '../services/settingsService';
import { APP_VERSION, isOlder } from '../utils/appVersion';

const LATER_KEY = '@kwickly_update_later';
const ASK_AGAIN_MS = 24 * 60 * 60 * 1000;
const CHECK_AGAIN_MS = 60 * 60 * 1000;

/** What to show for the admin's update settings: null, or { link, message, latest, must } */
export const updateFor = (settings, { current = APP_VERSION, os = Platform.OS } = {}) => {
  const link = os === 'ios' ? settings?.iosLink : settings?.link;
  if (!link) return null; // nowhere to get it from: never block the app
  const must = Boolean(settings.min) && isOlder(current, settings.min);
  if (!must && !(settings.latest && isOlder(current, settings.latest))) return null;
  return { link, message: settings.message || '', latest: settings.latest, must };
};

/** Offers a newer app. "Later" hides it for a day, unless the admin no longer allows this version. */
const UpdateGate = () => {
  const { theme } = useTheme();
  const [update, setUpdate] = useState(null);
  const checkedAt = useRef(0);

  const check = useCallback(async () => {
    if (Date.now() - checkedAt.current < CHECK_AGAIN_MS) return;
    checkedAt.current = Date.now();
    try {
      const res = await settingsService.getPublicSettings();
      const next = updateFor(res?.data?.data?.appUpdate);
      if (next && !next.must) {
        const later = JSON.parse(await AsyncStorage.getItem(LATER_KEY).catch(() => null));
        if (later?.version === next.latest && Date.now() - later.at < ASK_AGAIN_MS) return;
      }
      setUpdate(next);
    } catch (_) {
      checkedAt.current = 0; // no connection: ask again when the app is opened the next time
    }
  }, []);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
    return () => sub?.remove?.();
  }, [check]);

  const later = () => {
    AsyncStorage.setItem(LATER_KEY, JSON.stringify({ version: update.latest, at: Date.now() })).catch(() => {});
    setUpdate(null);
  };
  const open = () => Linking.openURL(update.link).catch(() => Alert.alert('Cannot open the link', 'Please try again, or update Kwickly from where you installed it.'));

  return (
    <Modal visible={Boolean(update)} transparent animationType="fade" onRequestClose={() => { if (!update?.must) later(); }}>
      <View style={styles.overlay}>
        <View style={[styles.box, { backgroundColor: theme.colors.surface }]}>
          <Text style={[styles.title, { color: theme.colors.text }]}>{update?.must ? 'Please update Kwickly' : 'A new version is here'}</Text>
          <Text style={[styles.text, { color: theme.colors.textDim }]}>
            {update?.must ? 'This version no longer works. Update the app to continue.' : 'Update Kwickly to get the latest features and fixes.'}
          </Text>
          {update?.message ? <TypedText style={[styles.text, { color: theme.colors.text }]}>{update.message}</TypedText> : null}
          <TouchableOpacity style={styles.button} onPress={open} accessibilityRole="button">
            <Text style={styles.buttonText}>Update now</Text>
          </TouchableOpacity>
          {update?.must ? null : (
            <TouchableOpacity style={styles.later} onPress={later} accessibilityRole="button">
              <Text style={[styles.laterText, { color: theme.colors.textDim }]}>Later</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
  box: { borderRadius: 22, padding: 22, width: '100%', maxWidth: 420, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '800' },
  text: { fontSize: 15, lineHeight: 22, marginTop: 8 },
  button: { marginTop: 20, minHeight: 50, borderRadius: 14, backgroundColor: '#6C47FF', alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  later: { minHeight: 46, marginTop: 6, alignItems: 'center', justifyContent: 'center' },
  laterText: { fontSize: 15, fontWeight: '600' },
});

export default UpdateGate;
