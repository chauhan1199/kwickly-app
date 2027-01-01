import { Alert } from 'react-native';

// Why the shop could not be switched online or offline, with the way to fix it when there is one
export const showStoreStatusError = (error, navigation) => {
  const message = error?.response?.data?.message || 'Could not change the store status. Please try again.';
  if (error?.response?.status === 402) {
    Alert.alert('Subscription Required', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'View Plans', onPress: () => navigation.navigate('Wallet') },
    ]);
    return;
  }
  Alert.alert('Store Status', message);
};

// The plan line on the wallet, by the same rule as the server's go-online check
export const planText = (subscription, now = new Date()) => {
  if (!subscription) return 'Tap to manage plans';
  const expiry = subscription.expiryDate ? new Date(subscription.expiryDate) : null;
  if (!expiry || expiry <= now || subscription.status === 'EXPIRED') {
    return 'Subscription expired. Tap to activate plan & go online.';
  }
  if (subscription.isTrial) return 'Free trial active · Tap to manage plans';
  const until = expiry.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return `Plan active until ${until} · Tap to manage plans`;
};
