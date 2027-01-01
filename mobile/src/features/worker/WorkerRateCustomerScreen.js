import React, { useState } from 'react';
import { 
  View, 
  StyleSheet, 
  ScrollView,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Keyboard,
  Alert
} from 'react-native';
import { Text } from '../../components/ui/Text';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { TextInput } from '../../components/ui/TextField';
import Button from '../../components/ui/Button';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { ChevronLeft, Star } from 'lucide-react-native';
import { goToDashboard } from '../../utils/workerNavigation';
import { jobService } from '../../services/jobService';

const WorkerRateCustomerScreen = ({ route, navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const [rating, setRating] = useState(5);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // isDispute: opened from "Customer underpaid? Report partial payment"
  const { jobId, customerName, isDispute } = route.params || {};
  const [amountReceived, setAmountReceived] = useState('');
  
  const insets = useSafeAreaInsets();
  const androidHeight = Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0;
  const safeTop = Math.max(insets.top, androidHeight) > 0 ? Math.max(insets.top, androidHeight) : 16;
  const styles = createStyles(theme, isDarkMode, safeTop);

  const handleSubmit = async () => {
    if (!jobId) {
      Alert.alert('Error', 'No job ID found');
      return;
    }
    if (isDispute && !(Number(amountReceived) > 0)) {
      Alert.alert('Amount needed', 'Enter the amount you actually received.');
      return;
    }
    setSubmitting(true);
    try {
      if (isDispute) {
        await jobService.reportPartialPayment(jobId, { amountReceived: Number(amountReceived), reason: note.trim() || undefined });
        Alert.alert('Report Sent', 'Our team will check this payment and contact you.', [
          { text: 'Back to Home', onPress: () => goToDashboard(navigation) }
        ]);
        return;
      }
      await jobService.rateCustomer(jobId, { score: rating, review: note });
      Alert.alert(
        "Rating Submitted",
        "Thank you for your feedback!",
        [
          {
            text: "Back to Home",
            onPress: () => goToDashboard(navigation)
          }
        ]
      );
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || (isDispute ? 'Could not send the report. Please try again.' : 'Failed to submit rating'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} backgroundColor={theme.colors.background} />
      
      <View style={styles.appBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.appBarTitle}>{isDispute ? 'Report Partial Payment' : 'Rate the Customer'}</Text>
        </View>
      </View>

      <KeyboardAvoidingView 
        behavior="padding"
        style={styles.content}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <View style={styles.centerBox}>
            
            <View style={styles.avatar}>
              <Text initial style={styles.avatarText}>{customerName || 'C'}</Text>
            </View>

            <Text style={styles.customerName} numberOfLines={1}>{customerName || 'Customer'}</Text>
            <Text style={styles.subText}>{isDispute ? 'How much money did you receive?' : 'How was the customer?'}</Text>

            {isDispute ? (
              <TextInput
                style={[styles.textInput, { height: 52, minHeight: 52 }]}
                placeholder="Amount received (₹)"
                keyboardType="numeric"
                value={amountReceived}
                onChangeText={(t) => setAmountReceived(t.replace(/[^0-9.]/g, ''))}
              />
            ) : (
            <View style={styles.starsContainer}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity key={star} onPress={() => setRating(star)}>
                  <Star 
                    size={40} 
                    color="#FBBF24" 
                    fill={star <= rating ? "#FBBF24" : "transparent"} 
                    style={styles.starIcon} 
                  />
                </TouchableOpacity>
              ))}
            </View>
            )}

            <TextInput
              style={styles.textInput}
              placeholder="Optional note..."
              translated value={note}
              onChangeText={setNote}
              multiline
              textAlignVertical="top"
            />

            <Button wrapperStyle={{ alignSelf: 'stretch' }} title={submitting ? 'Submitting...' : isDispute ? 'Send Report' : 'Submit Rating'} onPress={handleSubmit} disabled={submitting} />

          </View>
        </TouchableWithoutFeedback>
        </ScrollView>
      </KeyboardAvoidingView>

      

    </View>
  );
};

const createStyles = (theme, isDarkMode, safeTop = 16) => StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  appBar: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: safeTop + 8, paddingBottom: 14,
  },
  backBtn: {
    width: 36, height: 36, justifyContent: 'center', alignItems: 'center',
    borderRadius: 11, backgroundColor: isDarkMode ? theme.colors.surface : '#f1f5f9',
  },
  appBarTitle: { fontSize: 20, fontWeight: '800', color: theme.colors.text },
  content: {
    flex: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 40,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#0ea5e9',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  avatarText: {
    color: 'white',
    fontSize: 32,
    fontWeight: '800',
  },
  customerName: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.text,
  },
  subText: {
    fontSize: 14,
    color: theme.colors.textDim,
    marginTop: 4,
    marginBottom: 30,
  },
  starsContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 40,
  },
  starIcon: {
    marginHorizontal: 4,
  },
  textInput: {
    width: '100%',
    height: 120,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 16,
    padding: 16,
    fontSize: 15,
    color: theme.colors.text,
    marginBottom: 30,
  },
  submitBtn: {
    backgroundColor: theme.colors.primary,
    width: '100%',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  
  
  tabText: { fontSize: 11, fontWeight: '600', color: theme.colors.textDim }
});

export default WorkerRateCustomerScreen;
