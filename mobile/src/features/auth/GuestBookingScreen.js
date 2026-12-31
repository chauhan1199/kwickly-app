import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { Text } from '../../components/ui/Text';
import { TouchableOpacity } from '../../components/ui/Touchable';
import Button from '../../components/ui/Button';
import IsoScene from '../../components/iso/IsoScene';
import { useTheme } from '../../context/ThemeContext';
import { setPendingBooking } from '../../utils/pendingBooking';

/** Shown instead of the booking form while signed out. The picked service is kept and opens after signing in. */
const GuestBookingScreen = ({ navigation, route }) => {
  const { theme } = useTheme();
  const styles = createStyles(theme);
  const { category, subcategory } = route.params || {};

  const continueTo = (screen, params) => {
    setPendingBooking(route.params);
    navigation.navigate(screen, params);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
        <ChevronLeft size={20} color={theme.colors.text} />
      </TouchableOpacity>
      <View style={styles.body}>
        <IsoScene name="toolbox" size={190} pieces="cubes" />
        <Text style={styles.service}>{subcategory}</Text>
        {category?.name ? <Text style={styles.category}>{category.name}</Text> : null}
        <Text style={styles.title}>One step left to book</Text>
        <Text style={styles.text}>Create an account with your mobile number. Your service stays selected.</Text>
      </View>
      <View style={styles.actions}>
        <Button title="Create Account" onPress={() => continueTo('RoleSelection')} />
        <TouchableOpacity style={styles.signIn} onPress={() => continueTo('Login')} accessibilityRole="button">
          <Text style={styles.signInText}>
            Already have an account? <Text style={styles.signInLink}>Sign In</Text>
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const createStyles = (theme) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background, paddingHorizontal: 20 },
  back: { marginTop: 10, width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface2 || theme.colors.surface },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  service: { marginTop: 18, fontSize: 17, fontWeight: '800', color: '#6C47FF', textAlign: 'center' },
  category: { marginTop: 2, fontSize: 13, color: theme.colors.textDim, textAlign: 'center' },
  title: { marginTop: 18, fontSize: 21, fontWeight: '800', color: theme.colors.text, textAlign: 'center' },
  text: { marginTop: 6, fontSize: 14, lineHeight: 21, color: theme.colors.textDim, textAlign: 'center', maxWidth: 320 },
  actions: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingBottom: 14 },
  signIn: { alignItems: 'center', paddingVertical: 14 },
  signInText: { fontSize: 13.5, fontWeight: '600', color: theme.colors.textDim },
  signInLink: { color: '#6C47FF', fontWeight: '800' },
});

export default GuestBookingScreen;
