import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Keyboard,
  Alert,
  Animated,
  Pressable,
  ScrollView,
  Dimensions,
  useWindowDimensions,
} from 'react-native';
import { Text } from '../../components/ui/Text';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { TextInput } from '../../components/ui/TextField';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import {
  Lock,
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
  MessageSquare,
  User,
  Store,
  Wrench,
  Edit3,
  AlertCircle,
  CheckCircle2,
  Zap,
  X,
  Sparkles,
  KeyRound,
  Fingerprint,
} from 'lucide-react-native';
import { authService } from '../../services/authService';
import { getApiErrorMessage } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import CustomAlert from '../../components/ui/CustomAlert';
import LinearGradient from 'react-native-linear-gradient';
import { AuthBackdrop, AuthPerson, ON_PURPLE } from '../../components/AuthBackdrop';
import { useKeyboardBottomInset } from '../../hooks/useKeyboardBottomInset';
import { getSafeBottomInset, getSafeTopInset } from '../../utils/safeInsets';
import settingsService from '../../services/settingsService';
import { biometricName, biometricToOffer, hasBiometricLogin, readBiometricLogin, removeBiometricLogin, saveBiometricLogin } from '../../utils/biometricLogin';

const PURPLE = '#6C47FF';
const PURPLE_LIGHT = '#F5F3FF';

const ROLE_META = {
  CUSTOMER: { label: 'Customer', icon: User, color: PURPLE, bg: PURPLE_LIGHT },
  WORKER: { label: 'Worker', icon: Wrench, color: '#10B981', bg: '#D1FAE5' },
  SHOP: { label: 'Shop Owner', icon: Store, color: '#F59E0B', bg: '#FEF3C7' },
};

const LoginScreen = ({ navigation, route }) => {
  const { role: initialRole = null, prefillPhone = '' } = route.params || {};
  const { isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const screenHeight = Dimensions.get('screen').height;
  const { keyboardVisible, keyboardHeight, bottomInset } = useKeyboardBottomInset(30);
  const isCompactScreen = windowHeight < 640;
  const isRegularScreen = windowHeight >= 640 && windowHeight < 760;
  const isTallScreen = windowHeight >= 760 || screenHeight >= 800;
  const isSmallScreen = isCompactScreen;
  const shouldCenter = !keyboardVisible;
  const { signIn } = useAuth();

  const [step, setStep] = useState('PHONE');
  const [phone, setPhone] = useState(prefillPhone);
  const [selectedRole, setSelectedRole] = useState(initialRole || 'CUSTOMER');
  const [detectedName, setDetectedName] = useState('');
  const [availableAccounts, setAvailableAccounts] = useState([]);

  const [mpin, setMpin] = useState('');
  const [showMpin, setShowMpin] = useState(false);
  const [mpinError, setMpinError] = useState('');
  const [biometric, setBiometric] = useState(null); // 'Fingerprint' / 'Face ID' when it is on for this account

  const [resetOtp, setResetOtp] = useState('');
  const [newMpin, setNewMpin] = useState('');
  const [confirmNewMpin, setConfirmNewMpin] = useState('');
  const [showNewMpin, setShowNewMpin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [focusedInput, setFocusedInput] = useState(null);

  const phoneInputRef = useRef(null);
  const mpinInputRef = useRef(null);
  const scrollRef = useRef(null);
  const isCheckingRef = useRef(false);
  const shakeAnim = useRef(new Animated.Value(0)).current;

  // Social proof from real platform data only (average job rating + number of ratings)
  const [socialProof, setSocialProof] = useState(null);
  useEffect(() => {
    let alive = true;
    settingsService.getPublicStats()
      .then((res) => {
        const d = res?.data?.data;
        const avg = Number(d?.averageRating) || 0;
        const count = Number(d?.ratingCount) || 0;
        if (alive && avg > 0 && count > 0) setSocialProof({ avg, count });
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (prefillPhone && prefillPhone.length === 10) handleCheckNumber(prefillPhone);
  }, []); // eslint-disable-line

  useEffect(() => {
    if (step === 'MPIN') {
      setMpin('');
      setMpinError('');
      setBiometric(null);
      let active = true;
      const timers = [];
      (async () => {
        const name = (await hasBiometricLogin(phone, selectedRole)) ? await biometricName() : null;
        if (!active) return;
        setBiometric(name);
        if (name) {
          signInWithBiometric();
        } else {
          [150, 380].forEach((ms) => timers.push(setTimeout(() => mpinInputRef.current?.focus(), ms)));
        }
      })();
      return () => {
        active = false;
        timers.forEach(clearTimeout);
      };
    }
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const triggerShake = () => {
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 10, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -10, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 8, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 45, useNativeDriver: true }),
    ]).start();
  };

  const [alertConfig, setAlertConfig] = useState({ visible: false, title: '', message: '', type: 'error', onConfirm: null });
  const showAlert = (title, message, type = 'error', onConfirm = null) => {
    setAlertConfig({ visible: true, title, message, type, onConfirm });
  };
  const closeAlert = () => setAlertConfig(p => ({ ...p, visible: false, onConfirm: null }));
  const dismissAlert = () => {
    const cb = alertConfig.onConfirm;
    setAlertConfig(p => ({ ...p, visible: false, onConfirm: null }));
    if (cb) cb();
  };

  // Step 1: Check phone number
  const handleCheckNumber = async (numberToCheck) => {
    const targetPhone = (numberToCheck || phone || '').replace(/\D/g, '');
    if (!targetPhone || targetPhone.length !== 10) {
      showAlert('Invalid Number', 'Please enter a valid 10-digit mobile number.');
      return;
    }
    if (isCheckingRef.current) return;
    isCheckingRef.current = true;
    setLoading(true);
    try {
      const response = await authService.checkStatus(targetPhone);
      const data = response?.data?.data || response?.data || {};

      if (!data.exists) {
        showAlert(
          'Account Not Found',
          `No account found for +91 ${targetPhone}. Would you like to create one?`,
          'info',
          () => navigation.navigate('RoleSelection', { prefillPhone: targetPhone })
        );
        return;
      }

      const accounts = Array.isArray(data.accounts) && data.accounts.length > 0
        ? data.accounts
        : [{ role: data.role || 'CUSTOMER', name: data.name || 'User', hasMpin: data.hasMpin ?? true }];

      setAvailableAccounts(accounts);

      if (accounts.length > 1) {
        setStep('SELECT_ROLE');
      } else {
        const acc = accounts[0];
        setSelectedRole(acc.role);
        setDetectedName(acc.name);
        if (acc.hasMpin) {
          setStep('MPIN');
        } else {
          await handleAutoSendOtp(targetPhone, acc.role);
        }
      }
    } catch (error) {
      showAlert('Sign In Failed', getApiErrorMessage(error, 'Could not verify your number. Please try again.'));
    } finally {
      setLoading(false);
      isCheckingRef.current = false;
    }
  };

  const handlePhoneChange = (text) => {
    let digits = (text || '').replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    else if (digits.length > 10 && digits.startsWith('0')) digits = digits.slice(1);
    digits = digits.slice(0, 10);
    setPhone(digits);
    if (digits.length === 10) {
      Keyboard.dismiss();
      handleCheckNumber(digits);
    }
  };

  const handleAutoSendOtp = async (phoneNumber, targetRole) => {
    setLoading(true);
    try {
      await authService.sendOtp(phoneNumber, targetRole);
      navigation.navigate('OTPVerify', { phone: phoneNumber, role: targetRole });
    } catch (error) {
      showAlert('Error', getApiErrorMessage(error, 'Failed to send OTP. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSelectAccount = (acc) => {
    if (loading) return;
    setSelectedRole(acc.role);
    setDetectedName(acc.name);
    if (acc.hasMpin) {
      setStep('MPIN');
    } else {
      handleAutoSendOtp(phone, acc.role);
    }
  };

  // The MPIN boxes stay on the screen: cancelled or not recognised means typing it as before
  const signInWithBiometric = async () => {
    if (loading) return;
    setMpinError('');
    const found = await readBiometricLogin(phone, selectedRole);
    if (found.mpin) {
      handleMpinSubmit(found.mpin, true);
      return;
    }
    if (found.failed) {
      setMpinError('That did not work. Please enter your MPIN.');
      if (!(await hasBiometricLogin(phone, selectedRole))) setBiometric(null);
    }
    setTimeout(() => mpinInputRef.current?.focus(), 150);
  };

  // Asked once after an MPIN sign-in; later it can be turned on in the profile
  const offerBiometric = async (pin) => {
    const name = await biometricToOffer(phone, selectedRole);
    if (!name) return;
    Alert.alert('Faster sign-in', `Use ${name} to sign in next time? Your MPIN keeps working too.`, [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Turn on',
        onPress: () => saveBiometricLogin(phone, selectedRole, pin)
          .catch(() => Alert.alert('Not turned on', 'You can keep signing in with your MPIN.')),
      },
    ]);
  };

  const handleMpinSubmit = async (explicitPin, fromBiometric = false) => {
    const pinToUse = explicitPin || mpin;
    if (!pinToUse || pinToUse.length !== 4) return;
    setLoading(true);
    setMpinError('');
    try {
      const response = await authService.loginWithMpin(phone, selectedRole, pinToUse);
      const data = response?.data?.data || response?.data || {};
      const { token, user } = data;
      if (!token) throw new Error('Authentication failed. No token received.');
      await signIn(token, selectedRole, user);
      if (!fromBiometric) offerBiometric(pinToUse);
    } catch (error) {
      triggerShake();
      setMpin('');
      const status = error.response?.status || error.originalError?.response?.status || error.code;
      const msg = getApiErrorMessage(error?.originalError || error, error.message || '');
      if (status === 429 && msg) {
        // Locked after too many tries: say so, or the right MPIN also looks wrong
        setMpinError(msg);
      } else if (fromBiometric && (status === 401 || status === 'UNAUTHORIZED')) {
        // The MPIN was changed after it was stored: never send the old one again
        await removeBiometricLogin(phone, selectedRole);
        setBiometric(null);
        setMpinError('Your MPIN has changed. Please enter the new one.');
      } else if (status === 401 || status === 'UNAUTHORIZED' || msg.toLowerCase().includes('mpin') || msg.toLowerCase().includes('password') || msg.toLowerCase().includes('invalid')) {
        setMpinError('Incorrect MPIN. Please try again.');
      } else if (msg && !msg.toLowerCase().includes('undefined')) {
        setMpinError(msg);
      } else {
        setMpinError('Sign in failed. Please try again.');
      }
      setTimeout(() => mpinInputRef.current?.focus(), 150);
    } finally {
      setLoading(false);
    }
  };

  const handleMpinChange = (text) => {
    const clean = text.replace(/\D/g, '').slice(0, 4);
    setMpin(clean);
    setMpinError('');
    if (clean.length === 4) {
      Keyboard.dismiss();
      handleMpinSubmit(clean);
    }
  };

  const handleForgotMpin = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await authService.forgotPassword(phone, selectedRole);
      setStep('RESET_MPIN');
      setResetOtp('');
      setNewMpin('');
      setConfirmNewMpin('');
      showAlert('OTP Sent', `A verification code was sent to +91 ${phone} to reset your MPIN.`, 'info');
    } catch (error) {
      showAlert('Error', getApiErrorMessage(error, 'Failed to send reset code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResetMpin = async () => {
    if (resetOtp.length !== 4) { showAlert('Invalid OTP', 'Please enter the 4-digit OTP.'); return; }
    if (newMpin.length !== 4) { showAlert('Invalid MPIN', 'New MPIN must be 4 digits.'); return; }
    if (newMpin !== confirmNewMpin) { showAlert('Mismatch', 'New MPIN and confirm MPIN do not match.'); return; }
    setLoading(true);
    try {
      const resetRes = await authService.resetPasswordWithOtp(phone, resetOtp, newMpin, selectedRole);
      const resData = resetRes?.data?.data || resetRes?.data || {};
      if (resData.token) {
        await signIn(resData.token, selectedRole, resData.user || {});
        return;
      }
      const loginRes = await authService.login(phone, newMpin, selectedRole);
      const loginData = loginRes?.data?.data || loginRes?.data || {};
      if (loginData.token) {
        await signIn(loginData.token, selectedRole, loginData.user || {});
      } else {
        setStep('MPIN');
      }
    } catch (error) {
      showAlert('Reset Failed', getApiErrorMessage(error, 'Failed to reset MPIN. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleDirectOtpLogin = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await authService.sendOtp(phone, selectedRole);
      navigation.navigate('OTPVerify', { phone, role: selectedRole });
    } catch (err) {
      showAlert('Error', getApiErrorMessage(err, 'Failed to send OTP.'));
    } finally {
      setLoading(false);
    }
  };

  const safeTopPadding = getSafeTopInset(insets, isSmallScreen ? 8 : 14);
  const safeBottomInset = getSafeBottomInset(insets, isSmallScreen ? 4 : 8);

  const cardBg = isDarkMode ? '#131B2E' : '#FFFFFF';
  const cardBorder = isDarkMode ? '#1E293B' : '#EDF0F7';
  const textMain = isDarkMode ? '#F8FAFC' : '#0F172A';
  const textSub = isDarkMode ? '#94A3B8' : '#64748B';
  const inputBg = isDarkMode ? '#0B1120' : '#F8FAFC';
  const inputBorder = isDarkMode ? '#1E293B' : '#E2E8F0';

  const currentRoleMeta = ROLE_META[selectedRole] || ROLE_META.CUSTOMER;
  const RoleIcon = currentRoleMeta.icon;

  const isResetMatched = newMpin.length === 4 && confirmNewMpin.length === 4 && newMpin === confirmNewMpin;
  const isResetMismatched = confirmNewMpin.length === 4 && newMpin.length === 4 && newMpin !== confirmNewMpin;

  // Background Layout Wrapper (HomeScreen aesthetic)
  const renderBackground = () => (
    <>
      <AuthBackdrop />
    </>
  );

  const alertEl = (
    <CustomAlert
      visible={alertConfig.visible}
      title={alertConfig.title}
      message={alertConfig.message}
      type={alertConfig.type}
      showCancel={Boolean(alertConfig.onConfirm)}
      onConfirm={dismissAlert}
      onCancel={closeAlert}
      onRequestClose={closeAlert}
    />
  );

  // Trust Badges Bar (Directly below Card, clean centered pill)
  const renderTrustBar = () => (
    <View
      style={[
        styles.trustBarCard,
        {
          backgroundColor: isDarkMode ? 'rgba(19, 27, 46, 0.85)' : 'rgba(255, 255, 255, 0.92)',
          borderColor: cardBorder,
          justifyContent: 'center',
          alignItems: 'center',
          flexDirection: 'row',
          gap: 8,
          paddingVertical: isSmallScreen ? 6 : 9,
          marginTop: 0,
        },
      ]}
    >
      <ShieldCheck size={isSmallScreen ? 14 : 16} color="#10B981" />
      <Text style={[styles.trustTitle, { color: textMain, fontSize: isSmallScreen ? 11 : 12, fontWeight: '700' }]}>
        Secure login
      </Text>
    </View>
  );

  const renderBottomSection = (type = 'PHONE') => (
    <View style={[
      styles.trustCardContainer,
      {
        backgroundColor: isDarkMode ? 'rgba(19, 27, 46, 0.85)' : 'rgba(255, 255, 255, 0.95)',
        borderColor: cardBorder,
        marginTop: isCompactScreen ? 8 : (isTallScreen ? 16 : 12),
      },
    ]}>
      {/* Security & Verification Header Row */}
      <View style={styles.trustHeaderRow}>
        <View style={[styles.trustIconWrap, { backgroundColor: isDarkMode ? '#133929' : '#ECFDF5' }]}>
          <ShieldCheck size={isCompactScreen ? 15 : 17} color="#10B981" />
        </View>
        <View style={styles.trustHeaderContent}>
          <Text style={[styles.trustHeaderTitle, { color: textMain, fontSize: isCompactScreen ? 11.5 : 12.5 }]}>
            {type === 'MPIN' ? 'Protected by your MPIN' : 'Secure OTP login'}
          </Text>
          <Text style={[styles.trustHeaderSub, { color: textSub, fontSize: isCompactScreen ? 10 : 10.5 }]}>
            {type === 'MPIN' ? 'Never share your MPIN with anyone' : 'Never share your OTP with anyone'}
          </Text>
        </View>
      </View>

      {/* 3 Pillar Features Grid */}
      {type === 'PHONE' ? (
        <View style={[styles.perksRow, isCompactScreen && { marginTop: 6, marginBottom: 6 }]}>
          <View style={[styles.perkChip, { flex: 1, backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : '#F8FAFC', borderColor: cardBorder }]}>
            <Text style={[styles.perkText, { color: textMain, fontSize: isCompactScreen ? 10 : 10.5 }]} numberOfLines={2}>Home Services</Text>
          </View>
          <View style={[styles.perkChip, { flex: 1, backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : '#F8FAFC', borderColor: cardBorder }]}>
            <Text style={[styles.perkText, { color: textMain, fontSize: isCompactScreen ? 10 : 10.5 }]} numberOfLines={2}>Local Shops</Text>
          </View>
          <View style={[styles.perkChip, { flex: 1, backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : '#F8FAFC', borderColor: cardBorder }]}>
            <Text style={[styles.perkText, { color: textMain, fontSize: isCompactScreen ? 10 : 10.5 }]} numberOfLines={2}>Live Tracking</Text>
          </View>
        </View>
      ) : (
        <View style={[styles.perksRow, isCompactScreen && { marginTop: 6, marginBottom: 6 }]}>
          <View style={[styles.perkChip, { flex: 1, backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : '#F8FAFC', borderColor: cardBorder }]}>
            <Text style={[styles.perkText, { color: textMain, fontSize: isCompactScreen ? 10 : 10.5 }]} numberOfLines={2}>MPIN login</Text>
          </View>
          <View style={[styles.perkChip, { flex: 1, backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : '#F8FAFC', borderColor: cardBorder }]}>
            <Text style={[styles.perkText, { color: textMain, fontSize: isCompactScreen ? 10 : 10.5 }]} numberOfLines={2}>Quick sign in</Text>
          </View>
          <View style={[styles.perkChip, { flex: 1, backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : '#F8FAFC', borderColor: cardBorder }]}>
            <Text style={[styles.perkText, { color: textMain, fontSize: isCompactScreen ? 10 : 10.5 }]} numberOfLines={2}>OTP reset</Text>
          </View>
        </View>
      )}

      {/* Social Proof — real average rating, hidden until there are ratings */}
      {socialProof ? (
        <View style={[styles.socialProofRow, isCompactScreen && { marginTop: 2 }]}>
          <Text style={[styles.socialProofStars, isCompactScreen && { fontSize: 10.5 }]}>
            {'★'.repeat(Math.round(socialProof.avg))}{'☆'.repeat(5 - Math.round(socialProof.avg))}
          </Text>
          <Text style={[styles.socialProofText, { color: textSub, fontSize: isCompactScreen ? 10 : 11 }]} numberOfLines={1} ellipsizeMode="tail">
            {windowWidth < 350
              ? `${socialProof.avg.toFixed(1)} from ${socialProof.count} ${socialProof.count === 1 ? 'rating' : 'ratings'}`
              : `Rated ${socialProof.avg.toFixed(1)} by customers · ${socialProof.count} ${socialProof.count === 1 ? 'rating' : 'ratings'}`}
          </Text>
        </View>
      ) : null}
    </View>
  );



  // ══════════════════════════════════════════
  // STEP 1: PHONE
  // ══════════════════════════════════════════
  if (step === 'PHONE') {
    return (
      <View style={[styles.root, { backgroundColor: isDarkMode ? '#0B0F19' : '#F8F9FD' }]}>
        {renderBackground()}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.scrollContent,
              {
                paddingTop: isCompactScreen ? safeTopPadding : Math.max(safeTopPadding, 16),
                paddingBottom: keyboardVisible ? (keyboardHeight || bottomInset) : safeBottomInset + 12,
                justifyContent: shouldCenter ? 'center' : 'flex-start',
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
            overScrollMode="never"
            scrollEnabled={true}
          >
            <View style={styles.topSection}>
              {/* Header Layout Row: Headline Left, 3D Hero Right */}
              <View style={styles.headerLayoutRow}>
                <View style={styles.headerTextCol}>
                  <Text style={[styles.heroHeadline, { fontSize: isCompactScreen ? 22 : (isTallScreen ? 30 : 24), lineHeight: isCompactScreen ? 26 : (isTallScreen ? 35 : 29) }]}>
                    Glad to{'\n'}See You{'\n'}
                    Again!
                  </Text>
                  <Text style={[styles.heroSub, { fontSize: isCompactScreen ? 11.5 : 13 }]}>
                    Log in to continue your services, anytime & near you.
                  </Text>
                </View>
                <AuthPerson who="plumber" width={isCompactScreen ? 104 : (isTallScreen ? 158 : 134)} height={isCompactScreen ? 90 : (isTallScreen ? 150 : 124)} />
              </View>

              {/* Floating Form Card */}
              <View style={[
                styles.card,
                { backgroundColor: cardBg, borderColor: cardBorder },
                isCompactScreen && { paddingVertical: 14, paddingHorizontal: 14 },
                !isCompactScreen && { paddingVertical: isTallScreen ? 22 : 18, paddingHorizontal: 18 },
              ]}>
                <Text style={[styles.cardTitle, { color: textMain, fontSize: isCompactScreen ? 16 : 18 }]}>Welcome Back!</Text>
                <Text style={[styles.cardSub, { color: textSub, fontSize: isCompactScreen ? 11 : 11.5, marginBottom: isCompactScreen ? 6 : 10 }]}>Enter your 10-digit mobile number to sign in</Text>

                <TouchableOpacity
                  activeOpacity={1}
                  onPress={() => phoneInputRef.current?.focus()}
                  style={[
                    styles.inputContainer,
                    isCompactScreen && { height: 44 },
                    !isCompactScreen && { height: isTallScreen ? 54 : 50 },
                    {
                      backgroundColor: inputBg,
                      borderColor: phone.length === 10 ? '#10B981' : focusedInput === 'phone' ? PURPLE : inputBorder,
                    },
                    focusedInput === 'phone' && styles.inputFocusGlow,
                  ]}
                >
                  <View pointerEvents="none" style={styles.prefixWrapper}>
                    <Text style={[styles.flagText, isCompactScreen && { fontSize: 13 }]}>🇮🇳</Text>
                    <Text style={[styles.prefixNumber, { color: textMain, fontSize: isCompactScreen ? 13.5 : 14.5 }]}>+91</Text>
                    <View style={[styles.prefixDivider, { backgroundColor: inputBorder }]} />
                  </View>
                  <TextInput
                    ref={phoneInputRef}
                    style={[styles.inputText, { color: textMain, fontSize: isCompactScreen ? 13.5 : 15 }]}
                    placeholder="10-digit number"
                    keyboardType="phone-pad"
                    maxLength={15}
                    editable={!loading}
                    value={phone}
                    onChangeText={handlePhoneChange}
                    onFocus={() => {
                      setFocusedInput('phone');
                    }}
                    onBlur={() => setFocusedInput(null)}
                    returnKeyType="done"
                    onSubmitEditing={() => { if (phone.length === 10) handleCheckNumber(phone); }}
                  />
                  {phone.length === 10 ? (
                    <CheckCircle2 size={18} color="#10B981" />
                  ) : phone.length > 0 ? (
                    <TouchableOpacity onPress={() => setPhone('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <X size={16} color={textSub} />
                    </TouchableOpacity>
                  ) : null}
                </TouchableOpacity>

                {/* Auto Detect Hint */}
                <View style={[styles.autoDetectRow, { marginTop: isCompactScreen ? 6 : 10 }]}>
                  <Zap size={isCompactScreen ? 12 : 14} color={PURPLE} />
                  <Text style={[styles.autoDetectText, { color: textSub, fontSize: isCompactScreen ? 11 : 12 }]} numberOfLines={1}>We'll automatically find your account</Text>
                </View>

                {/* Continue Button */}
                <TouchableOpacity
                  style={[styles.btnShadow, { opacity: (phone.length === 10 && !loading) ? 1 : 0.45, marginTop: isCompactScreen ? 10 : 18 }]}
                  onPress={() => handleCheckNumber()}
                  disabled={phone.length !== 10 || loading}
                  activeOpacity={0.88}
                >
                  <LinearGradient
                    colors={[PURPLE, '#582BE8']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.ctaBtn, isCompactScreen && { height: 44 }, !isCompactScreen && { height: isTallScreen ? 54 : 50 }]}
                  >
                    {loading ? (
                      <ActivityIndicator size="small" color="#FFF" />
                    ) : (
                      <>
                        <Text style={[styles.ctaText, isSmallScreen && { fontSize: 14.5 }]}>Continue</Text>
                        <ArrowRight size={isSmallScreen ? 16 : 18} color="#FFF" style={{ marginLeft: 8 }} />
                      </>
                    )}
                  </LinearGradient>
                </TouchableOpacity>

                {/* Divider with Create Account */}
                <View style={[styles.orDividerRow, { marginTop: isSmallScreen ? 10 : 16 }]}>
                  <View style={[styles.orLine, { backgroundColor: inputBorder }]} />
                  <TouchableOpacity
                    onPress={() => navigation.navigate('RoleSelection', { prefillPhone: phone })}
                    activeOpacity={0.75}
                    style={styles.orContent}
                  >
                    <Text style={[styles.footerText, { color: textSub, fontSize: isSmallScreen ? 12 : 13 }]}>
                      New here? <Text style={[styles.footerLink, { color: PURPLE }]}>Create Account</Text>
                    </Text>
                  </TouchableOpacity>
                  <View style={[styles.orLine, { backgroundColor: inputBorder }]} />
                </View>
              </View>

              {/* Bottom Section - cleanly grouped under card */}
              {renderBottomSection('PHONE')}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
        {alertEl}
      </View>
    );
  }

  // ══════════════════════════════════════════
  // STEP 2: SELECT_ROLE (Multi Profile)
  // ══════════════════════════════════════════
  if (step === 'SELECT_ROLE') {
    return (
      <View style={[styles.root, { backgroundColor: isDarkMode ? '#0B0F19' : '#F8F9FD' }]}>
        {renderBackground()}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.scrollContent,
              {
                paddingTop: isCompactScreen ? safeTopPadding : Math.max(safeTopPadding, 16),
                paddingBottom: keyboardVisible ? (keyboardHeight || bottomInset) : safeBottomInset + 12,
                justifyContent: shouldCenter ? 'center' : 'flex-start',
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
            overScrollMode="never"
            scrollEnabled={true}
          >
            <View style={styles.topSection}>
              <View style={[styles.headerBlock, isSmallScreen && { marginBottom: 6 }]}>
                <View style={[styles.pillBadge, { backgroundColor: ON_PURPLE.pill, borderColor: ON_PURPLE.pillBorder }, isSmallScreen && { paddingVertical: 2, paddingHorizontal: 8, marginBottom: 4 }]}>
                  <User size={12} color={ON_PURPLE.text} />
                  <Text style={[styles.pillText, { fontSize: isSmallScreen ? 10.5 : 11.5 }]}>
                    Multiple Profiles Found
                  </Text>
                </View>

                <Text style={[styles.title, { fontSize: isSmallScreen ? 21 : 26 }]}>
                  Select Profile
                </Text>
                <Text style={[styles.subtitle, { fontSize: isSmallScreen ? 11.5 : 13 }]}>
                  Accounts linked with +91 {phone}
                </Text>
              </View>

              <View style={[
                styles.card,
                { backgroundColor: cardBg, borderColor: cardBorder },
                isSmallScreen && { paddingVertical: 10, paddingHorizontal: 12 },
              ]}>
                <View>
                  {availableAccounts.map((acc, idx) => {
                    const meta = ROLE_META[acc.role] || ROLE_META.CUSTOMER;
                    const Icon = meta.icon;
                    return (
                      <TouchableOpacity
                        key={idx}
                        style={[styles.accountCard, { backgroundColor: inputBg, borderColor: inputBorder }, isSmallScreen && { padding: 10, marginBottom: 6 }]}
                        onPress={() => handleSelectAccount(acc)}
                        activeOpacity={0.8}
                      >
                        <View style={[styles.accountIconWrap, { backgroundColor: meta.bg }, isSmallScreen && { width: 36, height: 36 }]}>
                          <Icon size={isSmallScreen ? 17 : 20} color={meta.color} />
                        </View>
                        <View style={{ flex: 1, marginLeft: isSmallScreen ? 8 : 12 }}>
                          <Text style={[styles.accountRole, { color: textMain, fontSize: isSmallScreen ? 13 : 15 }]} numberOfLines={1}>{meta.label}</Text>
                          <Text style={[styles.accountName, { color: textSub, fontSize: isSmallScreen ? 11 : 12.5 }]} numberOfLines={1}>{acc.name || 'Registered Profile'}</Text>
                        </View>
                        <ArrowRight size={16} color={textSub} />
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TouchableOpacity style={{ alignItems: 'center', marginTop: isSmallScreen ? 10 : 16 }} onPress={() => setStep('PHONE')}>
                  <Text style={[styles.footerLink, { color: PURPLE, fontSize: isSmallScreen ? 12 : 13 }]}>Use a different number</Text>
                </TouchableOpacity>
              </View>

              {/* Bottom Section - cleanly grouped under card */}
              {renderBottomSection('SELECT_ROLE')}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
        {alertEl}
      </View>
    );
  }

  // ══════════════════════════════════════════
  // STEP 3: MPIN
  // ══════════════════════════════════════════
  if (step === 'MPIN') {
    return (
      <View style={[styles.root, { backgroundColor: isDarkMode ? '#0B0F19' : '#F8F9FD' }]}>
        {renderBackground()}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.scrollContent,
              {
                paddingTop: isCompactScreen ? safeTopPadding : Math.max(safeTopPadding, 16),
                paddingBottom: keyboardVisible ? (keyboardHeight || bottomInset) : safeBottomInset + 12,
                justifyContent: shouldCenter ? 'center' : 'flex-start',
              },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
            overScrollMode="never"
            scrollEnabled={true}
          >
            <View style={styles.topSection}>
              {/* Header Layout Row: Headline Left, 3D Hero Right */}
              <View style={styles.headerLayoutRow}>
                <View style={styles.headerTextCol}>
                  <Text style={[styles.heroHeadline, { fontSize: isCompactScreen ? 22 : (isTallScreen ? 30 : 24), lineHeight: isCompactScreen ? 26 : (isTallScreen ? 35 : 29) }]}>
                    Welcome{'\n'}
                    Back!
                  </Text>
                  <Text style={[styles.heroSub, { fontSize: isCompactScreen ? 11 : 12, lineHeight: isCompactScreen ? 14 : 16, marginTop: 2 }]}>
                    Enter your 4-digit MPIN to access your account
                  </Text>
                  <View style={[styles.safeShieldPill, { paddingVertical: 2, paddingHorizontal: 6, marginTop: 3 }]}>
                    <ShieldCheck size={12} color={ON_PURPLE.text} />
                    <Text style={[styles.safeShieldText, { fontSize: isCompactScreen ? 10 : 10.5 }]}>Your data is safe with us</Text>
                  </View>
                </View>
                <AuthPerson who="plumber" width={isCompactScreen ? 104 : (isTallScreen ? 158 : 134)} height={isCompactScreen ? 90 : (isTallScreen ? 150 : 124)} />
              </View>

              {/* Floating Form Card */}
              <View style={[
                styles.card,
                { backgroundColor: cardBg, borderColor: cardBorder, paddingHorizontal: isCompactScreen ? 14 : (isTallScreen ? 20 : 18), paddingVertical: isCompactScreen ? 12 : (isTallScreen ? 22 : 16) },
              ]}>
                <View>
                  {/* User Profile Pill */}
                  <View style={[styles.userProfileBox, { backgroundColor: isDarkMode ? '#1E2540' : '#F5F3FF', paddingVertical: isSmallScreen ? 4 : (isTallScreen ? 10 : 6), paddingHorizontal: isSmallScreen ? 8 : (isTallScreen ? 12 : 10), marginBottom: isSmallScreen ? 6 : (isTallScreen ? 12 : 8) }]}>
                    <View style={[styles.avatarCircle, { width: isSmallScreen ? 26 : 30, height: isSmallScreen ? 26 : 30, borderRadius: 13 }]}>
                      <User size={isSmallScreen ? 13 : 15} color={PURPLE} />
                    </View>
                    <View style={{ flex: 1, marginLeft: 8, minWidth: 0, justifyContent: 'center' }}>
                      <Text style={[styles.profileRoleText, { fontSize: isSmallScreen ? 11 : 12, color: textMain }]} numberOfLines={1}>{selectedRole.toUpperCase()}</Text>
                      <Text style={[styles.profilePhoneText, { fontSize: isSmallScreen ? 10 : 11, color: textSub }]} numberOfLines={1}>+91 {phone}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.changeBtn, { backgroundColor: isDarkMode ? '#111827' : '#FFFFFF', paddingVertical: isSmallScreen ? 2 : 3, paddingHorizontal: isSmallScreen ? 6 : 8 }]}
                      onPress={() => setStep('PHONE')}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.changeBtnText, { fontSize: isSmallScreen ? 10 : 11, color: PURPLE }]}>Change</Text>
                    </TouchableOpacity>
                  </View>

                  {/* PIN Header Row */}
                  <View style={[styles.pinHeaderRow, { marginBottom: isSmallScreen ? 6 : (isTallScreen ? 12 : 8) }]}>
                    <Text style={[styles.pinHeaderTitle, { fontSize: isSmallScreen ? 12 : 13, color: textMain }]}>Enter 4-Digit MPIN</Text>
                    <TouchableOpacity onPress={handleForgotMpin} activeOpacity={0.75}>
                      <Text style={[styles.forgotMpinText, { fontSize: isSmallScreen ? 11 : 12, color: PURPLE }]}>Forgot MPIN?</Text>
                    </TouchableOpacity>
                  </View>

                  {/* PIN Boxes Container with Touchable Overlay */}
                  <View style={[styles.pinContainer, { marginBottom: isSmallScreen ? 6 : (isTallScreen ? 16 : 14) }]}>
                    <Animated.View
                      style={[
                        styles.pinRow,
                        {
                          transform: [{ translateX: shakeAnim }],
                        },
                      ]}
                    >
                      {[0, 1, 2, 3].map((i) => {
                        const filled = mpin.length > i;
                        const current = mpin.length === i && focusedInput === 'mpin';
                        return (
                          <View
                            key={i}
                            style={[
                              styles.pinBox,
                              {
                                width: isSmallScreen ? 46 : (isTallScreen ? 56 : 50),
                                height: isSmallScreen ? 46 : (isTallScreen ? 56 : 50),
                                borderRadius: 12,
                                backgroundColor: inputBg,
                                borderColor: inputBorder,
                              },
                              current && styles.pinBoxActiveGlow,
                              filled && { borderColor: PURPLE },
                              mpinError && { borderColor: '#EF4444' },
                            ]}
                          >
                            {filled ? (
                              showMpin ? (
                                <Text style={[styles.pinDigit, { fontSize: isSmallScreen ? 16 : 18, color: textMain }]}>{mpin[i]}</Text>
                              ) : (
                                <View style={[styles.pinDot, { width: 10, height: 10, borderRadius: 5, backgroundColor: PURPLE }]} />
                              )
                            ) : (
                              <View style={[styles.pinEmptyDot, { width: 6, height: 6, borderRadius: 3, backgroundColor: isDarkMode ? '#2D3454' : '#CBD5E1' }]} />
                            )}
                          </View>
                        );
                      })}
                    </Animated.View>

                    {/* Real Touchable Input Overlay covering entire PIN area */}
                    <TextInput
                      ref={mpinInputRef}
                      style={styles.realMpinOverlay}
                      keyboardType="number-pad"
                      maxLength={4}
                      value={mpin}
                      onChangeText={handleMpinChange}
                      onFocus={() => {
                        setFocusedInput('mpin');
                        setMpinError('');
                      }}
                      onBlur={() => setFocusedInput(null)}
                      caretHidden
                    />
                  </View>

                  {/* Error Banner */}
                  {mpinError ? (
                    <View style={[styles.errorBox, { backgroundColor: isDarkMode ? '#3B1219' : '#FEF2F2', borderColor: '#FCA5A5' }]}>
                      <AlertCircle size={14} color="#EF4444" style={{ marginRight: 6 }} />
                      <Text style={styles.errorText}>{mpinError}</Text>
                    </View>
                  ) : null}

                  {/* Show/Hide PIN toggle button */}
                  <TouchableOpacity
                    style={[styles.eyePill, { backgroundColor: isDarkMode ? '#1E2540' : '#F5F3FF', paddingVertical: isSmallScreen ? 3 : 6, paddingHorizontal: isSmallScreen ? 8 : 12, marginTop: 2 }]}
                    onPress={() => setShowMpin(!showMpin)}
                    activeOpacity={0.7}
                  >
                    {showMpin ? <EyeOff size={12} color={PURPLE} /> : <Eye size={12} color={PURPLE} />}
                    <Text style={[styles.eyePillText, { color: PURPLE, fontSize: isSmallScreen ? 11 : 12 }]}>{showMpin ? 'Hide MPIN' : 'Show MPIN'}</Text>
                  </TouchableOpacity>
                </View>

                <View>
                  {/* Sign In CTA Button */}
                  <TouchableOpacity
                    style={[styles.btnShadow, { opacity: (mpin.length === 4 && !loading) ? 1 : 0.45, marginTop: isSmallScreen ? 8 : (isTallScreen ? 16 : 12) }]}
                    onPress={() => handleMpinSubmit(mpin)}
                    disabled={mpin.length !== 4 || loading}
                    activeOpacity={0.88}
                  >
                    <LinearGradient
                      colors={[PURPLE, '#582BE8']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.ctaBtn, { height: isSmallScreen ? 42 : (isTallScreen ? 52 : 46) }]}
                    >
                      {loading ? (
                        <ActivityIndicator size="small" color="#FFF" />
                      ) : (
                        <>
                          <Text style={[styles.ctaText, { fontSize: isSmallScreen ? 14 : 15 }]}>Sign In with MPIN</Text>
                          <ArrowRight size={isSmallScreen ? 15 : 16} color="#FFF" style={{ marginLeft: 6 }} />
                        </>
                      )}
                    </LinearGradient>
                  </TouchableOpacity>

                  {biometric ? (
                    <TouchableOpacity
                      style={[styles.otpOutlineBtn, { height: isSmallScreen ? 38 : (isTallScreen ? 46 : 40), marginTop: 10, borderColor: PURPLE, backgroundColor: isDarkMode ? '#1E2540' : '#FFFFFF' }]}
                      onPress={signInWithBiometric}
                      disabled={loading}
                      activeOpacity={0.8}
                    >
                      <Fingerprint size={16} color={PURPLE} style={{ marginRight: 6 }} />
                      <Text style={[styles.otpOutlineText, { fontSize: isSmallScreen ? 11.5 : 12, color: PURPLE, fontWeight: '800' }]}>{`Sign in with ${biometric}`}</Text>
                    </TouchableOpacity>
                  ) : null}

                  {/* OR Divider */}
                  <View style={[styles.orRow, { marginVertical: isSmallScreen ? 4 : (isTallScreen ? 10 : 6) }]}>
                    <View style={[styles.orLine, { backgroundColor: inputBorder }]} />
                    <Text style={[styles.orText, { fontSize: isSmallScreen ? 10.5 : 11, color: textSub }]}>OR</Text>
                    <View style={[styles.orLine, { backgroundColor: inputBorder }]} />
                  </View>

                  {/* Sign in with OTP instead button */}
                  <TouchableOpacity
                    style={[styles.otpOutlineBtn, { height: isSmallScreen ? 38 : (isTallScreen ? 46 : 40), borderColor: inputBorder, backgroundColor: isDarkMode ? '#1E2540' : '#FFFFFF' }]}
                    onPress={handleDirectOtpLogin}
                    activeOpacity={0.8}
                  >
                    <MessageSquare size={13} color={PURPLE} style={{ marginRight: 6 }} />
                    <Text style={[styles.otpOutlineText, { fontSize: isSmallScreen ? 11.5 : 12, color: textSub }]}>
                      Sign in with <Text style={{ color: PURPLE, fontWeight: '800' }}>OTP instead</Text>
                    </Text>
                  </TouchableOpacity>

                  {/* Switch mobile number */}
                  <TouchableOpacity
                    style={{ alignItems: 'center', marginTop: isSmallScreen ? 4 : (isTallScreen ? 10 : 6) }}
                    onPress={() => setStep('PHONE')}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.footerLink, { fontSize: isSmallScreen ? 11.5 : 12, color: PURPLE }]}>Switch mobile number</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Bottom Section - cleanly grouped under card */}
              {renderBottomSection('MPIN')}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
        {alertEl}
      </View>
    );
  }

  // ══════════════════════════════════════════
  // STEP 4: RESET_MPIN
  // ══════════════════════════════════════════
  return (
    <View style={[styles.root, { backgroundColor: isDarkMode ? '#0B0F19' : '#F8F9FD' }]}>
      {renderBackground()}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: isCompactScreen ? safeTopPadding : Math.max(safeTopPadding, 16),
              paddingBottom: keyboardVisible ? (keyboardHeight || bottomInset) : safeBottomInset + 12,
              justifyContent: shouldCenter ? 'center' : 'flex-start',
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
          scrollEnabled={true}
        >
          <View style={styles.topSection}>
            <View style={[styles.headerBlock, isSmallScreen && { marginBottom: 4 }]}>
              <View style={[styles.pillBadge, { backgroundColor: ON_PURPLE.pill, borderColor: ON_PURPLE.pillBorder }, isSmallScreen && { marginBottom: 3, paddingVertical: 2, paddingHorizontal: 8 }]}>
                <KeyRound size={12} color={ON_PURPLE.text} />
                <Text style={[styles.pillText, { fontSize: isSmallScreen ? 10.5 : 11.5 }]}>
                  MPIN Recovery
                </Text>
              </View>

              <Text style={[styles.title, { fontSize: isSmallScreen ? 21 : 26 }]}>
                Reset MPIN
              </Text>
              <Text style={[styles.subtitle, { fontSize: isSmallScreen ? 11.5 : 13 }]}>
                Enter OTP sent to +91 {phone}
              </Text>
            </View>

            <View style={[
              styles.card,
              { backgroundColor: cardBg, borderColor: cardBorder },
              isSmallScreen && { paddingVertical: 10, paddingHorizontal: 14 },
              isTallScreen && { paddingVertical: 22, paddingHorizontal: 20 },
            ]}>
              <View>
                {/* OTP Input */}
                <Text style={[styles.fieldLabel, { color: textSub, fontSize: isSmallScreen ? 10 : 10.5, marginBottom: isSmallScreen ? 3 : 8 }]}>VERIFICATION OTP</Text>
                <View style={[styles.inputContainer, { height: isSmallScreen ? 42 : (isTallScreen ? 52 : 48), marginBottom: isSmallScreen ? 6 : 14 }, { backgroundColor: inputBg, borderColor: focusedInput === 'resetOtp' ? PURPLE : inputBorder }]}>
                  <MessageSquare size={16} color={focusedInput === 'resetOtp' ? PURPLE : textSub} style={{ marginRight: 10 }} />
                  <TextInput
                    style={[styles.inputText, { color: textMain, letterSpacing: resetOtp.length > 0 ? 8 : 0, fontWeight: '800', fontSize: isSmallScreen ? 13.5 : 15 }]}
                    placeholder="4-digit OTP"
                    keyboardType="phone-pad"
                    maxLength={4}
                    value={resetOtp}
                    onChangeText={(t) => setResetOtp(t.replace(/\D/g, '').slice(0, 4))}
                    onFocus={() => setFocusedInput('resetOtp')}
                    onBlur={() => setFocusedInput(null)}
                  />
                </View>

                {/* New MPIN */}
                <Text style={[styles.fieldLabel, { color: textSub, fontSize: isSmallScreen ? 10 : 10.5, marginBottom: isSmallScreen ? 3 : 8 }]}>NEW 4-DIGIT MPIN</Text>
                <View style={[styles.inputContainer, { height: isSmallScreen ? 42 : (isTallScreen ? 52 : 48), marginBottom: isSmallScreen ? 6 : 14 }, { backgroundColor: inputBg, borderColor: focusedInput === 'newMpin' ? PURPLE : inputBorder }]}>
                  <Lock size={16} color={focusedInput === 'newMpin' ? PURPLE : textSub} style={{ marginRight: 10 }} />
                  <TextInput
                    style={[styles.inputText, { color: textMain, letterSpacing: newMpin.length > 0 ? 8 : 0, fontWeight: '800', fontSize: isSmallScreen ? 13.5 : 15 }]}
                    placeholder="New MPIN"
                    keyboardType="number-pad"
                    maxLength={4}
                    secureTextEntry={!showNewMpin}
                    value={newMpin}
                    onChangeText={(t) => setNewMpin(t.replace(/\D/g, '').slice(0, 4))}
                    onFocus={() => setFocusedInput('newMpin')}
                    onBlur={() => setFocusedInput(null)}
                  />
                  <TouchableOpacity onPress={() => setShowNewMpin(!showNewMpin)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    {showNewMpin ? <EyeOff size={16} color={textSub} /> : <Eye size={16} color={textSub} />}
                  </TouchableOpacity>
                </View>

                {/* Confirm New MPIN */}
                <Text style={[styles.fieldLabel, { color: textSub, fontSize: isSmallScreen ? 10 : 10.5, marginBottom: isSmallScreen ? 3 : 8 }]}>CONFIRM NEW MPIN</Text>
                <View style={[styles.inputContainer, { height: isSmallScreen ? 42 : (isTallScreen ? 52 : 48), marginBottom: isSmallScreen ? 6 : 14 }, { backgroundColor: inputBg, borderColor: isResetMismatched ? '#EF4444' : isResetMatched ? '#10B981' : focusedInput === 'confirmMpin' ? PURPLE : inputBorder }]}>
                  <ShieldCheck size={16} color={isResetMismatched ? '#EF4444' : isResetMatched ? '#10B981' : focusedInput === 'confirmMpin' ? PURPLE : textSub} style={{ marginRight: 10 }} />
                  <TextInput
                    style={[styles.inputText, { color: textMain, letterSpacing: confirmNewMpin.length > 0 ? 8 : 0, fontWeight: '800', fontSize: isSmallScreen ? 13.5 : 15 }]}
                    placeholder="Re-enter MPIN"
                    keyboardType="number-pad"
                    maxLength={4}
                    secureTextEntry={!showNewMpin}
                    value={confirmNewMpin}
                    onChangeText={(t) => setConfirmNewMpin(t.replace(/\D/g, '').slice(0, 4))}
                    onFocus={() => setFocusedInput('confirmMpin')}
                    onBlur={() => setFocusedInput(null)}
                  />
                </View>
              </View>

              <View>
                {/* Reset CTA */}
                <TouchableOpacity
                  style={[styles.btnShadow, { opacity: (resetOtp.length === 4 && isResetMatched && !loading) ? 1 : 0.45, marginTop: isSmallScreen ? 8 : (isTallScreen ? 16 : 12) }]}
                  onPress={handleResetMpin}
                  disabled={resetOtp.length !== 4 || !isResetMatched || loading}
                  activeOpacity={0.88}
                >
                  <LinearGradient
                    colors={[PURPLE, '#582BE8']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.ctaBtn, { height: isSmallScreen ? 42 : (isTallScreen ? 52 : 48) }]}
                  >
                    {loading ? (
                      <ActivityIndicator size="small" color="#FFF" />
                    ) : (
                      <Text style={[styles.ctaText, { fontSize: isSmallScreen ? 14 : 16 }]}>Reset MPIN & Sign In</Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ alignItems: 'center', marginTop: isSmallScreen ? 6 : (isTallScreen ? 16 : 12) }}
                  onPress={() => setStep('MPIN')}
                >
                  <Text style={[styles.footerLink, { color: PURPLE, fontSize: isSmallScreen ? 11.5 : 13 }]}>Back to MPIN sign in</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Bottom Section - cleanly grouped under card */}
            {renderBottomSection('RESET_MPIN')}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {alertEl}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  scrollContent: {
    paddingHorizontal: 16,
    flexGrow: 1,
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
  },
  topLogoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 2,
    marginBottom: 8,
  },
  topWordmark: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  headerLayoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  headerTextCol: {
    flex: 1,
    paddingRight: 8,
    paddingBottom: 14,
  },
  heroHeadline: {
    fontSize: 25,
    fontWeight: '900',
    letterSpacing: -0.4,
    lineHeight: 30,
    color: ON_PURPLE.text,
  },
  heroSub: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 5,
    lineHeight: 17,
    color: ON_PURPLE.dim,
  },
  safeShieldPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: ON_PURPLE.pill,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 6,
    gap: 5,
    alignSelf: 'flex-start',
  },
  safeShieldText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: ON_PURPLE.text,
  },
  headerBlock: {
    alignItems: 'center',
    marginBottom: 10,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 6,
  },
  wordmark: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  pillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 6,
  },
  pillText: {
    color: ON_PURPLE.text,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  title: {
    color: ON_PURPLE.text,
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  subtitle: {
    color: ON_PURPLE.dim,
    fontSize: 11.5,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 2,
  },
  profilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 6,
    gap: 5,
  },
  profilePillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  card: {
    borderRadius: 22,
    borderWidth: 1.5,
    paddingHorizontal: 18,
    paddingVertical: 18,
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.4,
    marginBottom: 2,
  },
  cardSub: {
    fontSize: 11.5,
    fontWeight: '500',
    marginBottom: 10,
  },
  cardHeading: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  cardSubheading: {
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 20,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  inputContainer: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  inputFocusGlow: {
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 2,
  },
  inputText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 0,
  },
  prefixWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 6,
  },
  flagText: {
    fontSize: 15,
    marginRight: 3,
  },
  prefixNumber: {
    fontSize: 14.5,
    fontWeight: '700',
    marginRight: 6,
  },
  prefixDivider: {
    width: 1,
    height: 20,
    marginRight: 4,
  },
  autoDetectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
  },
  autoDetectText: {
    fontSize: 12,
    fontWeight: '500',
  },
  orDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },
  orLine: {
    flex: 1,
    height: 1,
  },
  orContent: {
    paddingHorizontal: 10,
  },
  userProfileBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 16,
    marginBottom: 16,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E0E7FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileRoleText: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  profilePhoneText: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 1,
  },
  changeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  changeBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  pinHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  pinHeaderTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  forgotMpinText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  btnShadow: {
    width: '100%',
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  ctaBtn: {
    height: 52,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 14,
  },
  orText: {
    paddingHorizontal: 10,
    fontSize: 12,
    fontWeight: '700',
  },
  otpOutlineBtn: {
    height: 48,
    borderRadius: 16,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpOutlineText: {
    fontSize: 13,
    fontWeight: '600',
  },
  footerRow: {
    alignItems: 'center',
    marginTop: 16,
  },
  footerText: {
    fontSize: 13,
    fontWeight: '600',
  },
  footerLink: {
    fontWeight: '800',
  },
  topSection: {
    width: '100%',
  },
  trustCardContainer: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1.5,
    paddingVertical: 12,
    paddingHorizontal: 14,
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  trustHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  trustHeaderContent: {
    flex: 1,
    marginLeft: 8,
  },
  trustHeaderTitle: {
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  trustHeaderSub: {
    fontWeight: '500',
    marginTop: 1,
  },
  bottomSection: {
    width: '100%',
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 4,
  },
  trustBarCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 0,
    marginBottom: 6,
  },
  perksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 6,
    marginBottom: 8,
    width: '100%',
  },
  perkChip: {
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perkText: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
  socialProofRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 6,
    marginBottom: 4,
  },
  socialProofStars: {
    color: '#F59E0B',
    fontSize: 12,
    letterSpacing: 2,
  },
  socialProofText: {
    fontSize: 11,
    fontWeight: '600',
  },
  securityHighlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    marginBottom: 4,
  },
  securityHighlightText: {
    fontSize: 11,
    fontWeight: '600',
  },
  trustBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  trustItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  trustTextCol: {
    flexShrink: 1,
  },
  trustIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trustTitle: {
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 13,
  },
  trustSub: {
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 11,
  },
  trustDivider: {
    width: 1,
    height: 18,
    backgroundColor: 'rgba(150, 150, 150, 0.25)',
    marginHorizontal: 3,
  },

  trustFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 20,
  },
  trustText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    marginBottom: 10,
  },
  accountIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountRole: {
    fontSize: 15,
    fontWeight: '800',
  },
  accountName: {
    fontSize: 12.5,
    marginTop: 2,
  },
  pinContainer: {
    position: 'relative',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  realMpinOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    opacity: 0.01,
    backgroundColor: 'transparent',
    color: 'transparent',
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    width: 1,
    height: 1,
  },
  pinRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  pinBox: {
    width: 58,
    height: 58,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBoxActiveGlow: {
    borderColor: PURPLE,
    shadowColor: '#6C47FF',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  pinDigit: {
    fontSize: 22,
    fontWeight: '900',
  },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  pinEmptyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pinControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  eyePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  eyePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 8,
    marginBottom: 8,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
  },
  otpLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    paddingVertical: 4,
  },
  // footerWrap and bottomFooterImg defined above
});

export default LoginScreen;
