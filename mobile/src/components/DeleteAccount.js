import React, { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { Trash2 } from 'lucide-react-native';
import Modal from './ui/Modal';
import { Text } from './ui/Text';
import { TextInput } from './ui/TextField';
import { TouchableOpacity } from './ui/Touchable';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/authService';
import { removeBiometricLogin } from '../utils/biometricLogin';

/** "Delete Account" row: explains what is lost and asks for the MPIN before the account is closed */
const DeleteAccount = ({ style }) => {
  const { theme } = useTheme();
  const { user, userRole, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [mpin, setMpin] = useState('');
  const [busy, setBusy] = useState(false);

  const show = () => { setMpin(''); setOpen(true); };

  const remove = async () => {
    if (busy || mpin.length !== 4) return;
    setBusy(true);
    try {
      await authService.deleteAccount(mpin);
    } catch (e) {
      setBusy(false);
      setMpin('');
      const wrongMpin = e?.response?.status === 401;
      Alert.alert('Account not deleted', wrongMpin ? 'Incorrect MPIN. Please try again.' : e?.response?.data?.message || 'Please check your connection and try again.');
      return;
    }
    await removeBiometricLogin(user?.phone, user?.role || userRole);
    setOpen(false);
    await signOut();
    Alert.alert('Account deleted', 'Your account has been deleted.');
  };

  return (
    <>
      <TouchableOpacity style={[styles.row, style]} onPress={show} accessibilityRole="button">
        <View style={styles.iconBox}><Trash2 size={20} color="#EF4444" /></View>
        <View style={styles.text}>
          <Text style={[styles.title, styles.red]}>Delete Account</Text>
          <Text style={[styles.sub, { color: theme.colors.textDim }]}>Close your Kwickly account for good</Text>
        </View>
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <View style={[styles.box, { backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.boxTitle, { color: theme.colors.text }]}>Delete your account?</Text>
            <Text style={[styles.warn, { color: theme.colors.textDim }]}>
              You will not be able to sign in with this number again. Money left in your wallet will be lost, so withdraw or use it first.
            </Text>
            <Text style={[styles.label, { color: theme.colors.text }]}>Enter your MPIN to confirm</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.colors.border, color: theme.colors.text }]}
              value={mpin}
              onChangeText={(t) => setMpin(t.replace(/\D/g, '').slice(0, 4))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
            />
            <View style={styles.actions}>
              <TouchableOpacity style={[styles.btn, { borderColor: theme.colors.border, borderWidth: 1 }]} onPress={() => setOpen(false)} disabled={busy}>
                <Text style={[styles.btnText, { color: theme.colors.text }]}>Keep account</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnRed, mpin.length !== 4 && styles.off]} onPress={remove} disabled={busy || mpin.length !== 4}>
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={[styles.btnText, styles.white]}>Delete</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  iconBox: { width: 42, height: 42, borderRadius: 13, backgroundColor: 'rgba(239, 68, 68, 0.1)', alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, marginLeft: 14 },
  title: { fontSize: 15, fontWeight: '700' },
  red: { color: '#EF4444' },
  sub: { fontSize: 12.5, marginTop: 2 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 24, paddingTop: '30%' },
  box: { borderRadius: 22, padding: 20, width: '100%', maxWidth: 420, alignSelf: 'center' },
  boxTitle: { fontSize: 18, fontWeight: '800' },
  warn: { fontSize: 13.5, lineHeight: 19, marginTop: 8 },
  label: { fontSize: 13.5, fontWeight: '700', marginTop: 16 },
  input: { borderWidth: 1.5, borderRadius: 14, height: 54, marginTop: 8, fontSize: 22, fontWeight: '800', textAlign: 'center', letterSpacing: 10 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { flex: 1, minHeight: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  btnRed: { backgroundColor: '#EF4444' },
  btnText: { fontSize: 14.5, fontWeight: '800' },
  white: { color: '#FFFFFF' },
  off: { opacity: 0.45 },
});

export default DeleteAccount;
