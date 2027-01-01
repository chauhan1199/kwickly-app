import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import { Text } from '../../components/ui/Text';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { TextInput } from '../../components/ui/TextField';
import { SafeAreaView } from 'react-native-safe-area-context';
import { launchImageLibrary, launchCamera } from 'react-native-image-picker';
import { requestCameraPermission } from '../../utils/helpers';
import LeafletMapPicker from '../../components/LeafletMapPicker';
import { Store, MapPin } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { shopService } from '../../services/shopService';

// Initial map centre only (Mumbai); never saved as the shop's location.
const MAP_CENTER = { lat: 19.0760, lng: 72.8777 };

export default function CreateShopScreen({ navigation }) {
  const { theme, isDarkMode } = useTheme();
  const c = theme.colors;
  const s = createStyles(theme);

  const [saving, setSaving] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [tempLocation, setTempLocation] = useState(null); // pin chosen in the open map, null until moved

  const [form, setForm] = useState({
    name: '',
    category: 'General',
    address: '',
    description: '',
    logo: null,
  });
  const [location, setLocation] = useState(null); // null until the owner pins the shop on the map
  const [hours, setHours] = useState({ monFri: '9 AM – 10 PM', sat: '9 AM – 10 PM', sun: 'Closed' });
  const [delivery, setDelivery] = useState({ radiusKm: '3', fee: '40', freeAbove: '1000' });

  const pickLogo = () => {
    Alert.alert(
      'Upload Logo',
      'Choose an option to upload shop logo',
      [
        {
          text: 'Take Photo (Camera)',
          onPress: async () => {
            try {
              if (!(await requestCameraPermission())) {
                Alert.alert('Permission Denied', 'Camera permission is required to take photos.');
                return;
              }
              const r = await launchCamera({ mediaType: 'photo', quality: 0.8, includeBase64: true, maxWidth: 1024, maxHeight: 1024 });
              if (!r.didCancel && r.assets?.length) setForm(p => ({ ...p, logo: r.assets[0] }));
            } catch (err) {
              Alert.alert('Error', 'Camera unavailable');
            }
          },
        },
        {
          text: 'Choose from Gallery',
          onPress: async () => {
            try {
              const r = await launchImageLibrary({ mediaType: 'photo', quality: 0.8, includeBase64: true, maxWidth: 1024, maxHeight: 1024 });
              if (!r.didCancel && r.assets?.length) setForm(p => ({ ...p, logo: r.assets[0] }));
            } catch (err) {
              Alert.alert('Error', 'Failed to open gallery');
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ],
      { cancelable: true }
    );
  };

  const handleCreate = async () => {
    if (!form.name.trim()) return Alert.alert('Error', 'Shop name is required');
    if (!form.category.trim()) return Alert.alert('Error', 'Category is required');
    if (!form.address.trim()) return Alert.alert('Error', 'Address is required');
    if (!form.description.trim()) return Alert.alert('Error', 'Description is required');
    if (!location) return Alert.alert('Shop location needed', 'Tap "Choose on Map" and place the pin on your shop (or use the GPS button) so customers nearby can find you.');

    try {
      setSaving(true);
      const payload = {
        name: form.name.trim(),
        category: form.category.trim() || 'General',
        address: form.address.trim(),
        description: form.description.trim(),
        location: { type: 'Point', coordinates: [location.lng, location.lat] },
        businessHours: hours,
        delivery: {
          radiusKm: Number(delivery.radiusKm) || 3,
          fee: delivery.fee.trim() === '' ? 40 : Number(delivery.fee) || 0, // 0 = free delivery
          freeAbove: Number(delivery.freeAbove) || 1000,
        },
      };

      if (form.logo?.base64) {
        payload.logoBase64 = form.logo.base64.startsWith('data:')
          ? form.logo.base64
          : `data:${form.logo.type || 'image/jpeg'};base64,${form.logo.base64}`;
      }

      const res = await shopService.createShop(payload);
      if (res.data?.status === 'success') {
        Alert.alert('Shop Created', 'Your shop has been created successfully!', [
          { text: 'OK', onPress: () => navigation.replace('ShopApp') },
        ]);
      }
    } catch (e) {
      Alert.alert('Error', e?.response?.data?.message || 'Failed to create shop');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
            {/* Header */}
            <View style={{ marginBottom: 24 }}>
              <Text style={{ fontSize: 24, fontWeight: '900', color: c.text }}>Create Your Shop</Text>
              <Text style={{ fontSize: 14, color: c.textDim, marginTop: 4 }}>Set up your shop to start receiving orders</Text>
            </View>

            {/* Logo */}
            <TouchableOpacity style={s.logoBox} onPress={pickLogo}>
              {form.logo ? (
                <Image source={{ uri: form.logo.uri }} style={{ width: 80, height: 80, borderRadius: 20 }} />
              ) : (
                <Store size={32} color="#FFF" />
              )}
            </TouchableOpacity>
            <Text style={{ color: c.primary, fontSize: 12, marginTop: 6, fontWeight: '600', textAlign: 'center', marginBottom: 20 }}>
              Tap to add shop logo
            </Text>

            {/* Shop Name */}
            <Text style={s.label}>Shop Name *</Text>
            <TextInput style={s.input} translated value={form.name} onChangeText={t => setForm(p => ({ ...p, name: t }))} placeholder="e.g. Sharma Grocery Store" />

            {/* Category & Address row */}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Category *</Text>
                <TextInput style={s.input} translated value={form.category} onChangeText={t => setForm(p => ({ ...p, category: t }))} placeholder="e.g. Grocery" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Address *</Text>
                <TextInput style={s.input} translated value={form.address} onChangeText={t => setForm(p => ({ ...p, address: t }))} placeholder="e.g. Sector 5, Noida" />
              </View>
            </View>

            {/* Description */}
            <Text style={s.label}>Description</Text>
            <TextInput style={[s.input, { height: 80, textAlignVertical: 'top', paddingTop: 12 }]} multiline translated value={form.description} onChangeText={t => setForm(p => ({ ...p, description: t }))} placeholder="What does your shop sell?" />

            {/* Location */}
            <Text style={s.label}>GPS Location</Text>
            <TouchableOpacity style={s.outlineBtn} onPress={() => { setTempLocation(location); setShowMap(true); }}>
              <MapPin size={16} color={c.primary} />
              <Text style={[s.outlineBtnText, { marginLeft: 8 }]}>Choose on Map</Text>
            </TouchableOpacity>
            <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4, marginBottom: 4 }}>
              {location ? `Lat: ${location.lat.toFixed(4)}, Lng: ${location.lng.toFixed(4)}` : 'Not set yet: place the pin on your shop'}
            </Text>

            {/* Business Hours */}
            <Text style={[s.label, { marginTop: 16 }]}>Business Hours</Text>
            {[
              { label: 'Mon – Fri', key: 'monFri' },
              { label: 'Saturday', key: 'sat' },
              { label: 'Sunday', key: 'sun' },
            ].map(({ label, key }) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ width: 80, fontSize: 13, fontWeight: '700', color: c.text }}>{label}</Text>
                <TextInput style={[s.input, { flex: 1, height: 40, marginBottom: 0 }]} translated value={hours[key]} onChangeText={t => setHours(p => ({ ...p, [key]: t }))} placeholder="e.g. 9 AM – 9 PM" />
              </View>
            ))}

            {/* Delivery */}
            <Text style={[s.label, { marginTop: 16 }]}>Delivery Settings</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Radius (km)</Text>
                <TextInput style={s.input} keyboardType="numeric" value={delivery.radiusKm} onChangeText={t => setDelivery(p => ({ ...p, radiusKm: t }))} placeholder="3" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Fee (₹)</Text>
                <TextInput style={s.input} keyboardType="numeric" value={delivery.fee} onChangeText={t => setDelivery(p => ({ ...p, fee: t }))} placeholder="40" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Free Above (₹)</Text>
                <TextInput style={s.input} keyboardType="numeric" value={delivery.freeAbove} onChangeText={t => setDelivery(p => ({ ...p, freeAbove: t }))} placeholder="1000" />
              </View>
            </View>

            {/* Create Button */}
            <TouchableOpacity style={[s.primaryBtn, { marginTop: 24 }]} onPress={handleCreate} disabled={saving}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.primaryBtnText}>Create Shop</Text>}
            </TouchableOpacity>

            <View style={{ height: 8 }} />
          </ScrollView>
        </KeyboardAvoidingView>

        {/* Map Picker */}
        {showMap && (
          <View style={StyleSheet.absoluteFill}>
            <SafeAreaView style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.8)' }}>
                <TouchableOpacity onPress={() => setShowMap(false)}>
                  <Text style={{ color: c.primary, fontSize: 16 }}>Cancel</Text>
                </TouchableOpacity>
                <Text style={{ flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '700', color: '#FFF' }}>Select Location</Text>
                <TouchableOpacity onPress={() => {
                  if (!tempLocation) {
                    Alert.alert('Place the pin', 'Move the map so the pin sits on your shop, search for it, or tap the GPS button.');
                    return;
                  }
                  setLocation(tempLocation);
                  setShowMap(false);
                }}>
                  <Text style={{ color: c.primary, fontSize: 16, fontWeight: 'bold' }}>Done</Text>
                </TouchableOpacity>
              </View>
              <LeafletMapPicker
                style={{ flex: 1 }}
                latitude={(tempLocation || MAP_CENTER).lat}
                longitude={(tempLocation || MAP_CENTER).lng}
                onLocationSelect={(coords, lng) => {
                  const sLat = typeof coords === 'object' ? (coords.lat ?? coords.latitude) : coords;
                  const sLng = typeof coords === 'object' ? (coords.lng ?? coords.longitude) : lng;
                  const numLat = Number(sLat);
                  const numLng = Number(sLng);
                  if (!isNaN(numLat) && !isNaN(numLng)) {
                    setTempLocation({ lat: numLat, lng: numLng });
                  }
                }}
              />
            </SafeAreaView>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

const createStyles = (theme) => StyleSheet.create({
  logoBox: { width: 80, height: 80, borderRadius: 20, backgroundColor: '#4ADE80', justifyContent: 'center', alignItems: 'center', alignSelf: 'center', overflow: 'hidden' },
  label: { fontSize: 13, fontWeight: '600', color: theme.colors.textDim, marginBottom: 6, marginTop: 12 },
  input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: 14, paddingHorizontal: 16, height: 50, fontSize: 15, color: theme.colors.text, backgroundColor: theme.colors.surface, marginBottom: 2 },
  outlineBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  outlineBtnText: { color: theme.colors.text, fontSize: 13, fontWeight: '700' },
  primaryBtn: { backgroundColor: theme.colors.primary, paddingVertical: 16, borderRadius: 16, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
