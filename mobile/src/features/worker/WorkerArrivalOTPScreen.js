import React, { useState, useRef } from 'react';
import { 
  View, 
  StyleSheet, 
  ScrollView,
  StatusBar,
  KeyboardAvoidingView,
  Platform
} from 'react-native';
import { Text } from '../../components/ui/Text';
import IsoScene from '../../components/iso/IsoScene';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { ChevronLeft } from 'lucide-react-native';
import { TextInput } from '../../components/ui/TextField';
import { useTheme } from '../../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { replaceJobSteps } from '../../utils/workerNavigation';
import { jobService } from '../../services/jobService';
import { getCurrentCoordinates } from '../../utils/currentLocation';

const WorkerArrivalOTPScreen = ({ route, navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const androidHeight = Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0;
  const safeTop = Math.max(insets.top, androidHeight) > 0 ? Math.max(insets.top, androidHeight) : 16;
  const styles = createStyles(theme, isDarkMode, safeTop);
  
  const [otp, setOtp] = useState(['', '', '', '']);
  const inputs = useRef([]);

  const handleOtpChange = (value, index) => {
    const newOtp = [...otp];
    newOtp[index] = value;
    setOtp(newOtp);

    // Auto-focus next input
    if (value && index < 3) {
      inputs.current[index + 1].focus();
    }
  };

  const handleKeyPress = (e, index) => {
    // Handle backspace to focus previous input
    if (e.nativeEvent.key === 'Backspace' && !otp[index] && index > 0) {
      inputs.current[index - 1].focus();
    }
  };

  const { jobId } = route.params || {};
  const [loading, setLoading] = useState(false);

  const handleVerify = async () => {
    const fullOtp = otp.join('');
    if (fullOtp.length !== 4) return;
    
    setLoading(true);
    try {
      const currentCoordinates = await getCurrentCoordinates();
      const res = await jobService.startJob(jobId, { arrivalOtp: fullOtp, currentCoordinates });
      if (res.data.status === 'success') {
        replaceJobSteps(navigation, 'WorkerActiveJob', { jobId, job: res.data.data });
      }
    } catch (e) {
      // Wrong code: empty the boxes, a full box takes no new digit
      if (/otp/i.test(e.response?.data?.message || '')) setOtp(['', '', '', '']);
      alert(e.response?.data?.message || e.message || 'Invalid OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} backgroundColor={theme.colors.background} />
      
      <View style={styles.appBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <ChevronLeft size={22} color={theme.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.appBarTitle}>Arrival OTP</Text>
          <Text style={styles.appBarSub}>Ask customer for the 4-digit code</Text>
        </View>
      </View>

      <KeyboardAvoidingView 
        behavior="padding"
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
        <View style={styles.centerBox}>
          <IsoScene name="lock" size={170} pieces="stars" />
          
          <Text style={styles.mainTitle}>Enter Arrival OTP</Text>
          <Text style={styles.subTitle}>
            The customer has a 4-digit OTP — ask them to share it
          </Text>

          <View style={styles.otpContainer}>
            {otp.map((digit, index) => (
              <TextInput
                key={index}
                ref={el => inputs.current[index] = el}
                style={styles.otpInput}
                keyboardType="number-pad"
                maxLength={1}
                value={digit}
                onChangeText={v => handleOtpChange(v, index)}
                onKeyPress={e => handleKeyPress(e, index)}
              />
            ))}
          </View>

          <TouchableOpacity 
            style={[styles.verifyBtn, otp.join('').length === 4 ? styles.verifyBtnActive : null]}
            disabled={otp.join('').length !== 4 || loading}
            onPress={handleVerify}
          >
            <Text style={styles.verifyBtnText}>
              {loading ? 'Verifying...' : 'Verify & Start Job'}
            </Text>
          </TouchableOpacity>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const createStyles = (theme, isDarkMode, safeTop = 16) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  appBar: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingTop: safeTop + 8, paddingBottom: 14,
  },
  backBtn: {
    width: 36, height: 36, justifyContent: 'center', alignItems: 'center',
    borderRadius: 11, backgroundColor: isDarkMode ? theme.colors.surface : '#f1f5f9',
  },
  appBarTitle: { fontSize: 20, fontWeight: '800', color: theme.colors.text },
  appBarSub: { fontSize: 13, color: theme.colors.textDim },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  iconLarge: {
    fontSize: 70,
    marginBottom: 20,
  },
  mainTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: theme.colors.text,
    marginBottom: 8,
  },
  subTitle: {
    fontSize: 14,
    color: theme.colors.textDim,
    textAlign: 'center',
    marginBottom: 40,
    paddingHorizontal: 20,
  },
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    width: '100%',
    gap: 12,
    marginBottom: 40,
  },
  otpInput: {
    flex: 1,
    maxWidth: 60,
    height: 60,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    fontSize: 24,
    fontWeight: '800',
    color: theme.colors.text,
    textAlign: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  verifyBtn: {
    backgroundColor: theme.colors.primary,
    width: '100%',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
  },
  verifyBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  
  
  tabText: { fontSize: 11, fontWeight: '600', color: theme.colors.textDim }
});

export default WorkerArrivalOTPScreen;
