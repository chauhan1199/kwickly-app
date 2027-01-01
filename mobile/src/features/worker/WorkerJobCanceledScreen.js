import React from 'react';
import { 
  ScrollView, 
  View, 
  StyleSheet, 
  StatusBar,
  Platform
} from 'react-native';
import { Text } from '../../components/ui/Text';
import { goToDashboard } from '../../utils/workerNavigation';
import IsoScene from '../../components/iso/IsoScene';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';

const WorkerJobCanceledScreen = ({ route, navigation }) => {
  const { theme, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const androidHeight = Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0;
  const safeTop = Math.max(insets.top, androidHeight) > 0 ? Math.max(insets.top, androidHeight) : 16;
  const styles = createStyles(theme, isDarkMode, safeTop);

  const { cancellationReason } = route.params || {};

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} backgroundColor={theme.colors.background} />
      
      <View style={styles.appBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.appBarTitle}>Job Canceled</Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        
        {/* Graphic */}
        <View style={styles.graphicBox}>
          <IsoScene name="cancelled" size={180} pieces="cubes" />
          <Text style={styles.congratsText}>Job Canceled</Text>
          <Text style={styles.congratsSub}>The customer has canceled this request.</Text>
        </View>

        <View style={styles.infoBox}>
          <Text style={styles.infoLabel}>Reason:</Text>
          <Text style={styles.infoText}>{cancellationReason || 'No reason provided.'}</Text>
        </View>

        {/* Actions */}
        <View style={styles.actionsContainer}>
          <TouchableOpacity 
            style={styles.doneBtn} 
            onPress={() => goToDashboard(navigation)}
          >
            <Text style={styles.doneBtnText}>Back to Home</Text>
          </TouchableOpacity>
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>

      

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
  scrollContent: { paddingHorizontal: 20, paddingTop: 40 },
  graphicBox: {
    alignItems: 'center',
    marginBottom: 40,
  },
  graphicEmoji: {
    fontSize: 80,
    marginBottom: 20,
  },
  congratsText: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.text,
    marginBottom: 8,
  },
  congratsSub: {
    fontSize: 13,
    color: theme.colors.textDim,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  infoBox: {
    backgroundColor: theme.colors.surface,
    padding: 20,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 40,
  },
  infoLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textDim,
    marginBottom: 8,
  },
  infoText: {
    fontSize: 16,
    color: theme.colors.text,
    fontWeight: '500',
  },
  actionsContainer: {
    gap: 16,
  },
  doneBtn: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
  },
  doneBtnText: {
    color: theme.colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  
  
  tabText: { fontSize: 11, fontWeight: '600', color: theme.colors.textDim }
});

export default WorkerJobCanceledScreen;
