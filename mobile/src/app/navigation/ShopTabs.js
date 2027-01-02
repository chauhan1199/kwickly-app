import React from 'react';
import { View, StyleSheet, Platform, Dimensions } from 'react-native';
import { Text } from '../../components/ui/Text';
import TabIcon from '../../components/iso/TabIcon';
import { TouchableOpacity } from '../../components/ui/Touchable';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { tabFadeLayout, useStackOptions } from './motion';
import { Home, ShoppingBag, Package, Wallet, User } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';

// Main screens
import ShopDashboardScreen    from '../../features/shop/ShopDashboardScreen';
import ShopOrdersScreen       from '../../features/shop/ShopOrdersScreen';
import ShopProductsScreen     from '../../features/shop/ShopProductsScreen';
import ShopWalletScreen       from '../../features/shop/ShopWalletScreen';
import ShopSettingsScreen     from '../../features/shop/ShopSettingsScreen';

// Sub-screens
import ShopOrderDetailScreen  from '../../features/shop/ShopOrderDetailScreen';
import ShopNotificationsScreen from '../../features/shop/ShopNotificationsScreen';
import ShopDeliveryConfigScreen from '../../features/shop/ShopDeliveryConfigScreen';
import CreateShopScreen       from '../../features/shop/CreateShopScreen';
import HelpSupportScreen      from '../../features/customer/HelpSupportScreen';

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();

/* ──────────────────────────────────────────────
   Per-tab Stack navigators
   Each main tab has its own stack so goBack() works
────────────────────────────────────────────── */
const DashboardStack = () => (
  <Stack.Navigator screenOptions={useStackOptions()}>
    <Stack.Screen name="ShopDashboard"   component={ShopDashboardScreen} />
    <Stack.Screen name="CreateShop"      component={CreateShopScreen} />
    <Stack.Screen name="ShopOrderDetails" component={ShopOrderDetailScreen} />
    <Stack.Screen name="ShopNotifications" component={ShopNotificationsScreen} />
  </Stack.Navigator>
);

const OrdersStack = () => (
  <Stack.Navigator screenOptions={useStackOptions()}>
    <Stack.Screen name="ShopOrders"      component={ShopOrdersScreen} />
    <Stack.Screen name="ShopOrderDetails" component={ShopOrderDetailScreen} />
    <Stack.Screen name="ShopNotifications" component={ShopNotificationsScreen} />
  </Stack.Navigator>
);

const ProductsStack = () => (
  <Stack.Navigator screenOptions={useStackOptions()}>
    <Stack.Screen name="ShopProducts"    component={ShopProductsScreen} />
    <Stack.Screen name="ShopNotifications" component={ShopNotificationsScreen} />
  </Stack.Navigator>
);

const WalletStack = () => (
  <Stack.Navigator screenOptions={useStackOptions()}>
    <Stack.Screen name="ShopWallet"      component={ShopWalletScreen} />
    <Stack.Screen name="ShopNotifications" component={ShopNotificationsScreen} />
  </Stack.Navigator>
);

const SettingsStack = () => (
  <Stack.Navigator screenOptions={useStackOptions()}>
    <Stack.Screen name="ShopSettings"       component={ShopSettingsScreen} />
    <Stack.Screen name="ShopDeliveryConfig"  component={ShopDeliveryConfigScreen} />
    <Stack.Screen name="ShopNotifications"   component={ShopNotificationsScreen} />
    <Stack.Screen name="HelpSupport"         component={HelpSupportScreen} />
    {/* The bell on the shared Help screen opens "Notifications" */}
    <Stack.Screen name="Notifications"       component={ShopNotificationsScreen} />
  </Stack.Navigator>
);

/* ──────────────────────────────────────────────
   Custom Tab Bar
────────────────────────────────────────────── */
const CustomTabBar = ({ state, descriptors, navigation }) => {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  
  const bottomInset = insets.bottom > 0 ? insets.bottom : (Platform.OS === 'android' ? 6 : 8);

  return (
    <View 
      style={[
        styles.tabBar, 
        { 
          backgroundColor: theme.colors.surface, 
          borderTopColor: theme.colors.border,
          paddingBottom: bottomInset,
          height: 58 + bottomInset,
        }
      ]}
    >
      <View style={styles.tabBarInner}>
        {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const label = options.tabBarLabel !== undefined ? options.tabBarLabel : route.name;
        const isFocused = state.index === index;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name);
          }
        };

        let Icon = Home;
        let iso = 'shop';
        if (route.name === 'Orders')   { Icon = ShoppingBag; iso = 'bag'; }
        if (route.name === 'Products') { Icon = Package; iso = 'parcel'; }
        if (route.name === 'Wallet')   { Icon = Wallet; iso = 'wallet'; }
        if (route.name === 'Settings') { Icon = User; iso = 'user'; }

        return (
          <TouchableOpacity
            key={index}
            accessibilityRole="button"
            accessibilityState={isFocused ? { selected: true } : {}}
            onPress={onPress}
            style={[styles.tabItem, isFocused && { backgroundColor: theme.colors.primary + '10' }]}
          >
            <TabIcon focused={isFocused} icon={Icon} iso={iso} color={theme.colors.textDim} />
            <Text 
              style={[
                styles.tabLabel, 
                { 
                  color: isFocused ? theme.colors.primary : theme.colors.textDim,
                  fontWeight: isFocused ? '800' : '600',
                }
              ]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
      </View>
    </View>
  );
};

/* ──────────────────────────────────────────────
   ShopTabs — main bottom tab navigator
────────────────────────────────────────────── */
const ShopTabs = () => (
  <Tab.Navigator
    tabBar={(props) => <CustomTabBar {...props} />}
    screenLayout={tabFadeLayout}
    screenOptions={{ headerShown: false }}
  >
    <Tab.Screen name="Dashboard" component={DashboardStack} />
    <Tab.Screen name="Orders"    component={OrdersStack} />
    <Tab.Screen name="Products"  component={ProductsStack} />
    <Tab.Screen name="Wallet"    component={WalletStack} />
    <Tab.Screen name="Settings"  component={SettingsStack} />
  </Tab.Navigator>
);

const styles = StyleSheet.create({
  tabBar: {
    borderTopWidth: 1,
    alignItems: 'center',
    width: '100%',
  },
  tabBarInner: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: 680,
    alignItems: 'flex-start',
    paddingTop: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    borderRadius: 12,
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    marginTop: 3,
    letterSpacing: 0.1,
  }
});

export default ShopTabs;
