import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, View } from 'react-native';
import { Fingerprint } from 'lucide-react-native';
import Modal from './ui/Modal';
import { Text } from './ui/Text';
import { TextInput } from './ui/TextField';
import { TouchableOpacity } from './ui/Touchable';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/authService';
import { biometricName, hasBiometricLogin, removeBiometricLogin, saveBiometricLogin } from '../utils/biometricLogin';

/** Turns fingerprint / Face ID sign-in on or off. Not shown on a phone without it. The MPIN keeps working either way. */
const BiometricRow = ({ style }) => {
  const { theme } = useTheme();
  const { user, userRole } = useAuth();
  const [name, setName] = useState(null);
  const [on, setOn] = useState(false);
  const [asking, setAsking] = useState(false);
  const [mpin, setMpin] = useState('');
  const [busy, setBusy] = useState(false);
  const phone = user?.phone;
  const role = user?.role || userRole;

  useEffect(() => {
    let active = true;
    Promise.all([biometricName(), hasBiometricLogin(phone, role)]).then(([found, saved]) => {
      if (!active) return;
      setName(found);
      setOn(Boolean(saved));
    });
    return () => { active = false; };
  }, [phone, role]);

  if (!name || !phone) return null;

  const change = async (next) => {
    if (next) {
      setMpin('');
      setAsking(true);
      return;
    }
    setOn(false);
    await removeBiometricLogin(phone, role);
  };

  const turnOn = async () => {
    if (busy || mpin.length !== 4) return;
    setBusy(true);
    try {
      await authService.loginWithMpin(phone, role, mpin); // only the right MPIN may be stored
    } catch (e) {
      setBusy(false);
      setMpin('');
      Alert.alert('Could not turn it on', e?.response?.data?.message || 'Please check your connection and try again.');
      return;
    }
    try {
      await saveBiometricLogin(phone, role, mpin);
      setOn(true);
    } catch (_) {
      Alert.alert('Not turned on', 'You can keep signing in with your MPIN.');
    } finally {
      setBusy(false);
      setAsking(false);
      setMpin('');
    }
  };

  return (
    <View style={[styles.row, style]}>
      <View style={styles.iconBox}><Fingerprint size={22} color="#6C47FF" /></View>
      <View style={styles.text}>
        <Text style={[styles.title, { color: theme.colors.text }]}>{name}</Text>
        <Text style={[styles.sub, { color: theme.colors.textDim }]}>Sign in without typing your MPIN</Text>
      </View>
      <Switch
        value={on}
        onValueChange={change}
        trackColor={{ false: '#E2E8F0', true: '#6C47FF' }}
        thumbColor="#FFFFFF"
        accessibilityLabel={name}
      />
      <Modal visible={asking} transparent animationType="fade" onRequestClose={() => setAsking(false)}>
        <View style={styles.overlay}>
          <View style={[styles.box, { backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.boxTitle, { color: theme.colors.text }]}>Enter your MPIN</Text>
            <Text style={[styles.sub, { color: theme.colors.textDim }]}>It is kept safely on this phone. You can always use your MPIN too.</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.text }]}
              value={mpin}
              onChangeText={(t) => setMpin(t.replace(/\D/g, '').slice(0, 4))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              autoFocus
            />
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, { borderColor: theme.colors.border, borderWidth: 1 }]} onPress={() => setAsking(false)} disabled={busy}>
                <Text style={[styles.btnText, { color: theme.colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnMain, mpin.length !== 4 && styles.off]} onPress={turnOn} disabled={busy || mpin.length !== 4}>
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={[styles.btnText, styles.white]}>Turn on</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  iconBox: { width: 42, height: 42, borderRadius: 13, backgroundColor: 'rgba(108, 71, 255, 0.12)', alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, marginLeft: 14, marginRight: 10 },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 24, paddingTop: '38%' },
  box: { borderRadius: 22, padding: 20, width: '100%', maxWidth: 420, alignSelf: 'center' },
  boxTitle: { fontSize: 17, fontWeight: '800' },
  input: { borderWidth: 1.5, borderRadius: 14, height: 54, marginTop: 16, fontSize: 22, fontWeight: '800', textAlign: 'center', letterSpacing: 10 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { flex: 1, minHeight: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  btnMain: { backgroundColor: '#6C47FF' },
  btnText: { fontSize: 14.5, fontWeight: '800' },
  white: { color: '#FFFFFF' },
  off: { opacity: 0.45 },
});

export default BiometricRow;
