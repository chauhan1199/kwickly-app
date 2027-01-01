import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { X } from 'lucide-react-native';
import Modal from './ui/Modal';
import { Text } from './ui/Text';
import { TouchableOpacity } from './ui/Touchable';
import { useTheme } from '../context/ThemeContext';
import { getImageUrl } from '../utils/helpers';

/** The worker's before and after photos side by side; a tap shows one large. Nothing when there are none. */
const WorkPhotos = ({ photos, style }) => {
  const { theme } = useTheme();
  const [zoom, setZoom] = useState(null);
  const shown = [['Before', photos?.before], ['After', photos?.after]].filter(([, url]) => url);
  if (!shown.length) return null;

  return (
    <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }, style]}>
      <Text style={[styles.title, { color: theme.colors.text }]}>Work Photos</Text>
      <View style={styles.row}>
        {shown.map(([label, url]) => (
          <TouchableOpacity key={label} style={styles.item} onPress={() => setZoom(url)} activeOpacity={0.85} accessibilityRole="imagebutton" accessibilityLabel={label}>
            <Image source={{ uri: getImageUrl(url) }} style={[styles.photo, { backgroundColor: theme.colors.border }]} resizeMode="cover" />
            <Text style={[styles.label, { color: theme.colors.textDim }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Modal visible={Boolean(zoom)} transparent animationType="fade" onRequestClose={() => setZoom(null)}>
        <View style={styles.overlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setZoom(null)} accessibilityLabel="Close" />
          {zoom ? <Image source={{ uri: getImageUrl(zoom) }} style={styles.large} resizeMode="contain" /> : null}
          <View style={styles.close} pointerEvents="none"><X size={22} color="#FFFFFF" /></View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, marginBottom: 16 },
  title: { fontSize: 15, fontWeight: '800', marginBottom: 10 },
  row: { flexDirection: 'row', gap: 12 },
  item: { flex: 1 },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 14 },
  label: { fontSize: 12.5, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  large: { width: '100%', height: '80%' },
  close: { position: 'absolute', top: 54, right: 22 },
});

export default WorkPhotos;
