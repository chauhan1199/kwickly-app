import React, { useEffect, useState } from 'react';
import { 
  Alert, 
  View, 
  StyleSheet, 
  ScrollView, 
  StatusBar,
  Image,
  Platform,
  Switch
} from 'react-native';
import { Text } from '../../components/ui/Text';
import { useLanguage } from '../../i18n';
import { LanguageRow } from '../../components/LanguageSwitch';
import BiometricRow from '../../components/BiometricRow';
import DeleteAccount from '../../components/DeleteAccount';
import { Stagger } from '../../components/ui/Reveal';
import IsoIcon from '../../components/iso/IsoIcon';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { } from 'lucide-react-native';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import AppBar from '../../components/AppBar';
import { getImageUrl } from '../../utils/helpers';
import { jobService } from '../../services/jobService';
import LinearGradient from 'react-native-linear-gradient';

const ProfileScreen = ({ navigation }) => {
  const { theme, isDarkMode, toggleTheme } = useTheme();
  const { user, signOut } = useAuth();
  const [jobCount, setJobCount] = useState(null);

  useEffect(() => {
    let active = true;
    jobService.getMyJobs()
      .then((res) => {
        const list = res?.data?.data;
        if (active && Array.isArray(list)) setJobCount(list.length);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  // Asked first, as in the worker and shop profile
  const confirmSignOut = () => Alert.alert('Log Out', 'Are you sure you want to log out?', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Log Out', style: 'destructive', onPress: signOut },
  ]);

  const memberYears = user?.createdAt ? Math.floor((Date.now() - new Date(user.createdAt).getTime()) / (365 * 24 * 60 * 60 * 1000)) : 0;
  let pmCount = 0;
  if (user?.wallet?.upiId && String(user.wallet.upiId).trim().length > 0) pmCount++;
  if (user?.wallet?.bankDetails?.accountNumber && String(user.wallet.bankDetails.accountNumber).trim().length > 0) pmCount++;
  if (Array.isArray(user?.savedPaymentMethods)) {
    pmCount += user.savedPaymentMethods.length;
  }

  const styles = createStyles(theme, isDarkMode);

  const lang = useLanguage();

  // Generate initials
  const getInitials = (name) => {
    if (!name) return 'C';
    const parts = name.trim().split(' ');
    if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  const menuItems = [
    { id: 8, title: 'My Bookings', sub: 'Service jobs, payments & ratings', icon: 'toolbox', color: '#10B981' },
    { id: 7, title: 'My Orders', sub: 'Shop orders & delivery', icon: 'parcel', color: '#6C47FF' },
    { id: 9, title: 'Favourite Workers', sub: 'Book the same worker again', icon: 'people', color: '#ef4444' },
    { id: 1, title: 'Saved Addresses', sub: `${user?.addresses?.length || 0} saved`, icon: 'location', color: '#ef4444' },
    { id: 2, title: 'Payment Methods', sub: `${pmCount} saved`, icon: 'card', color: '#3b82f6' },
    { id: 3, title: 'Refer & Earn', sub: 'Invite friends, both save on fees', icon: 'gift', color: '#f5b300' },
    { id: 4, title: 'Help & Support', sub: '24/7 available', icon: 'chat', color: '#ec4899' },
    { id: 5, title: 'T&C / Privacy', sub: '', icon: 'doc', color: '#f97316' },
  ];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent={true} />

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
          title="My Profile" 
          subtitle="Account & preferences"
          transparent={true} 
          showLogo={false} 
          showBack={false} 
          showProfile={false} 
          showCart={true} 
          showNotifications={true} 
        />
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Stagger>
        
        {/* Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.avatarContainer}>
            {user?.profileImage ? (
              <Image source={{ uri: getImageUrl(user.profileImage) }} style={styles.avatar} />
            ) : (
              <View style={styles.avatar}>
                <Text initial={lang !== 'en'} style={styles.avatarText}>{lang === 'en' ? getInitials(user?.name) : user?.name || 'U'}</Text>
              </View>
            )}
            <View style={styles.proBadge}>
              <IsoIcon name="crown" size={14} />
            </View>
          </View>
          
          <Text style={styles.name}>{user?.name || 'New Customer'}</Text>
          <Text style={styles.phone}>Customer since {new Date(user?.createdAt || Date.now()).getFullYear()} · {user?.phone || '+91 00000 00000'}</Text>
          
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{jobCount ?? '–'}</Text>
              <Text style={styles.statLabel}>Jobs</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{user?.customerRating?.average ? `${Number(user.customerRating.average).toFixed(1)}★` : 'New'}</Text>
              <Text style={styles.statLabel}>Rating</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{memberYears >= 1 ? `${memberYears}y` : 'New'}</Text>
              <Text style={styles.statLabel}>Member</Text>
            </View>
          </View>
          
          <TouchableOpacity 
            style={styles.editBtn}
            onPress={() => navigation.navigate('EditProfile')}
          >
            <Text style={styles.editBtnText}>Edit Profile</Text>
          </TouchableOpacity>
        </View>

        {/* Menu Items */}
        <View style={styles.menuContainer}>
          {/* Dark Mode Switch */}
          <TouchableOpacity 
            style={styles.menuItem} 
            activeOpacity={0.8}
            onPress={toggleTheme}
          >
            <View style={styles.menuRow}>
              <View style={[styles.menuIconBox, { backgroundColor: isDarkMode ? 'rgba(108, 71, 255, 0.2)' : 'rgba(245, 158, 11, 0.15)' }]}>
                <IsoIcon name={isDarkMode ? 'moon' : 'sun'} size={30} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.menuTitle}>Dark Mode</Text>
                <Text style={styles.menuSub}>{isDarkMode ? 'Dark theme enabled' : 'Light theme enabled'}</Text>
              </View>
              <Switch
                value={isDarkMode}
                onValueChange={toggleTheme}
                trackColor={{ false: '#D1D5DB', true: '#6C47FF' }}
                thumbColor={'#FFFFFF'}
              />
            </View>
          </TouchableOpacity>

          <LanguageRow style={styles.menuItem} />
          <BiometricRow style={styles.menuItem} />

          {menuItems.map((item, index) => (
            <TouchableOpacity 
              key={item.id} 
              style={styles.menuItem}
              onPress={() => {
                if (item.id === 8) {
                  navigation.navigate('MyBookings');
                } else if (item.id === 1) {
                  navigation.navigate('SavedAddresses');
                } else if (item.id === 2) {
                  navigation.navigate('PaymentMethods');
                } else if (item.id === 6) {
                  navigation.navigate('CustomerShopOrders');
                } else if (item.id === 7) {
                  navigation.navigate('OrderHistory');
                } else if (item.id === 9) {
                  navigation.navigate('FavouriteWorkers');
                } else if (item.id === 3) {
                  navigation.navigate('ReferEarn');
                } else if (item.id === 4) {
                  navigation.navigate('HelpSupport');
                } else if (item.id === 5) {
                  navigation.navigate('Privacy');
                }
              }}
            >
              <View style={styles.menuRow}>
                <View style={[styles.menuIconBox, { backgroundColor: item.color + '1A' }]}>
                  <IsoIcon name={item.icon} size={32} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.menuTitle}>{item.title}</Text>
                  {!!item.sub && <Text style={styles.menuSub}>{item.sub}</Text>}
                </View>
                <Text style={styles.menuArrow}>›</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
        
        <TouchableOpacity style={[styles.menuContainer, { marginTop: -8 }]} onPress={confirmSignOut}>
          <View style={styles.menuItem}>
            <View style={styles.menuRow}>
              <View style={[styles.menuIconBox, { backgroundColor: '#ef44441A' }]}>
                <IsoIcon name="door" size={30} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.menuTitle, { color: '#ef4444' }]}>Log Out</Text>
              </View>
              <Text style={styles.menuArrow}>›</Text>
            </View>
          </View>
        </TouchableOpacity>
        <View style={[styles.menuContainer, { marginTop: -8 }]}>
          <DeleteAccount style={styles.menuItem} />
        </View>
        </Stagger>
      </ScrollView>
    </View>
  );
};

const createStyles = (theme, isDarkMode) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 10 : 10,
    paddingBottom: 14,
  },
  appBarTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: theme.colors.text,
  },
  bellBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 18,
    backgroundColor: isDarkMode ? theme.colors.surface : '#f1f5f9',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: 6,
    right: 8,
    width: 8,
    height: 8,
    backgroundColor: theme.colors.primary,
    borderRadius: 4,
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 16,
  },
  profileCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: 16,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#86efac',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 32,
    fontWeight: '800',
    color: '#064e3b',
  },
  proBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#fff',
    borderRadius: 12,
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  name: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.text,
    marginBottom: 4,
  },
  phone: {
    fontSize: 13,
    color: theme.colors.textDim,
    marginBottom: 20,
  },
  statsRow: {
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-around',
    marginBottom: 20,
  },
  statBox: {
    alignItems: 'center',
  },
  statVal: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.primary,
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  editBtn: {
    backgroundColor: isDarkMode ? 'rgba(255,255,255,0.05)' : '#f8fafc',
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  editBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  menuContainer: {
    backgroundColor: theme.colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
    marginBottom: 24,
  },
  menuItem: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  menuIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  menuTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 2,
  },
  menuSub: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  menuArrow: {
    fontSize: 24,
    color: theme.colors.textDim,
  },
  logoutBtn: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  logoutBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ef4444',
  }
});

export default ProfileScreen;
