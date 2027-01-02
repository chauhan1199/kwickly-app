import React, { useCallback, useState } from 'react';
import { 
  View, 
  StyleSheet, 
  ScrollView, 
  StatusBar,
  Share,
  Alert,
  ActivityIndicator
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Clipboard from '@react-native-clipboard/clipboard';
import { Copy } from 'lucide-react-native';
import { Text } from '../../components/ui/Text';
import { TextInput } from '../../components/ui/TextField';
import { customerService } from '../../services/customerService';
import { shareOnWhatsApp } from '../../utils/openLink';
import IsoIcon from '../../components/iso/IsoIcon';
import IsoScene from '../../components/iso/IsoScene';
import { TouchableOpacity } from '../../components/ui/Touchable';
import LinearGradient from 'react-native-linear-gradient';
import AppBar from '../../components/AppBar';
import { useTheme } from '../../context/ThemeContext';
import { tr, trLines } from '../../i18n';

const ReferEarnScreen = ({ navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const styles = createStyles(theme, isDarkMode);

  const [offer, setOffer] = useState(null); // null until loaded; sharing works without it
  const [loading, setLoading] = useState(true);
  const [friendCode, setFriendCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useFocusEffect(useCallback(() => {
    let isOpen = true;
    customerService.getReferral()
      .then((res) => { if (isOpen) setOffer(res.data?.data || null); })
      .catch(() => {})
      .finally(() => { if (isOpen) setLoading(false); });
    return () => { isOpen = false; };
  }, []));

  const isOn = !!offer?.enabled;
  const messageToShare = [
    tr("Hey! Check out Kwickly! It's the best app for booking local services. Let's make life easier! 🚀"),
    isOn ? trLines(`Use my code ${offer.code} when you sign up.\nAfter your first service, we both get Kwickly's fee off on our next ${offer.services} services.`) : null,
    offer?.appLink || null,
  ].filter(Boolean).join('\n');

  const handleCopy = () => {
    Clipboard.setString(offer.code);
    setCopied(true);
  };

  const handleAddCode = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await customerService.addReferralCode(friendCode);
      setOffer(res.data?.data || offer);
      Alert.alert('Code added', 'You will both get the offer after your first paid service.');
    } catch (e) {
      Alert.alert('Code not added', e?.response?.data?.message || e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleShareWhatsApp = () => shareOnWhatsApp(messageToShare);

  const handleShareNative = async () => {
    try {
      await Share.share({
        message: messageToShare,
      });
    } catch (error) {
      Alert.alert('Share', 'Could not share at this time');
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#6C47FF" />
      
      {/* Unified App Bar inside a purple gradient */}
      <LinearGradient
        colors={['#6C47FF', '#8B6FFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ paddingBottom: 30, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden', position: 'relative' }}
      >
        {/* Dynamic background shapes */}
        <View pointerEvents="none" style={{ position: 'absolute', top: -50, right: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.08)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', bottom: -60, left: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.05)' }} />

        <AppBar 
          title="Refer & Earn"
          showBack={true}
          transparent={true} 
          showLogo={false} 
          onBackPress={() => navigation.goBack()}
        />
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        
        <View style={styles.heroBox}>
          <IsoScene name="gift" size={190} pieces="coins" />
          <Text style={styles.heroTitle}>{isOn ? 'You both save!' : 'Share Kwickly'}</Text>
          <Text style={styles.heroSub}>
            {isOn
              ? `When your friend's first service is paid, you both get Kwickly's fee off on your next ${offer.services} services (up to ₹${offer.maxOff} each).`
              : 'Share the Kwickly app with your friends and family to make booking local services easier than ever.'}
          </Text>
        </View>

        {loading ? <ActivityIndicator color={theme.colors.primary} style={{ marginBottom: 24 }} /> : null}

        {offer?.left > 0 ? (
          <View style={styles.leftCard}>
            <IsoIcon name="gift" size={34} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.leftTitle}>Services left with fee off: {offer.left}</Text>
              <Text style={styles.cardText}>The fee comes off by itself when you accept a quote.</Text>
            </View>
          </View>
        ) : null}

        {isOn ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>Your code</Text>
            <View style={styles.codeRow}>
              <Text raw selectable style={styles.code}>{offer.code}</Text>
              <TouchableOpacity style={styles.copyBtn} onPress={handleCopy} accessibilityRole="button">
                <Copy size={16} color={theme.colors.primary} />
                <Text style={styles.copyText}>{copied ? 'Copied' : 'Copy'}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.countRow}>
              <Text style={styles.cardText}>Friends joined: {offer.friendsJoined}</Text>
              <Text style={styles.cardText}>First service done: {offer.friendsDone}</Text>
            </View>
          </View>
        ) : null}

        {offer?.canAddCode ? (
          <View style={styles.card}>
            <Text style={styles.cardText}>Did a friend invite you? Enter their code before your first paid service.</Text>
            <View style={styles.codeRow}>
              <TextInput
                style={styles.codeInput}
                placeholder="Friend's code"
                placeholderTextColor={theme.colors.textDim}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={6}
                value={friendCode}
                onChangeText={(t) => setFriendCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              />
              <TouchableOpacity
                style={[styles.addBtn, friendCode.length !== 6 && { opacity: 0.5 }]}
                onPress={handleAddCode}
                disabled={saving || friendCode.length !== 6}
                accessibilityRole="button"
              >
                {saving ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.addText}>Add</Text>}
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <TouchableOpacity style={[styles.shareBtn, { backgroundColor: '#25D366', borderColor: '#25D366', marginBottom: 16 }]} onPress={handleShareWhatsApp}>
          <Text style={[styles.shareBtnText, { color: '#fff' }]}>Share via WhatsApp</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.shareBtn, { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.primary }]} onPress={handleShareNative}>
          <Text style={[styles.shareBtnText, { color: theme.colors.primary }]}>More Sharing Options</Text>
        </TouchableOpacity>

        <View style={styles.howItWorks}>
          <Text style={styles.sectionTitle}>Why Share Kwickly?</Text>
          
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><IsoIcon name="star" size={22} /></View>
            <Text style={styles.stepText}>Easy access to local services</Text>
          </View>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><IsoIcon name="shield" size={22} /></View>
            <Text style={styles.stepText}>Verified professionals at your doorstep</Text>
          </View>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><IsoIcon name="bolt" size={22} /></View>
            <Text style={styles.stepText}>Fast and reliable bookings</Text>
          </View>
        </View>

      </ScrollView>
    </View>
  );
};

const createStyles = (theme, isDarkMode) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 20 },
  heroBox: { alignItems: 'center', marginTop: 20, marginBottom: 24 },
  card: { backgroundColor: theme.colors.surface, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 16 },
  leftCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.4)', backgroundColor: 'rgba(16, 185, 129, 0.1)', padding: 16, marginBottom: 16 },
  leftTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.text, marginBottom: 2 },
  cardText: { fontSize: 13, color: theme.colors.textDim, lineHeight: 19 },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  code: { fontSize: 28, fontWeight: '800', letterSpacing: 4, color: theme.colors.text },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.primary },
  copyText: { color: theme.colors.primary, fontSize: 14, fontWeight: '700' },
  countRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  codeInput: { flex: 1, height: 46, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 14, fontSize: 16, letterSpacing: 2, color: theme.colors.text, marginRight: 10 },
  addBtn: { height: 46, paddingHorizontal: 22, borderRadius: 12, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  addText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  heroTitle: { fontSize: 24, fontWeight: '800', color: theme.colors.text, marginBottom: 10 },
  heroSub: { fontSize: 14, color: theme.colors.textDim, textAlign: 'center', lineHeight: 20, paddingHorizontal: 20 },
  shareBtn: {
    backgroundColor: theme.colors.primary, borderRadius: 16, paddingVertical: 16, alignItems: 'center', marginBottom: 40
  },
  shareBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  howItWorks: { paddingBottom: 40 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: theme.colors.text, marginBottom: 20 },
  stepRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  stepNum: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.border, justifyContent: 'center', alignItems: 'center', marginRight: 12
  },
  stepNumText: { color: theme.colors.text, fontWeight: '700', fontSize: 13 },
  stepText: { fontSize: 15, color: theme.colors.textDim, flex: 1 },
});

export default ReferEarnScreen;
