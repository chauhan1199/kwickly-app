import { Alert, Linking } from 'react-native';

const open = (url, title, message) => Linking.openURL(url).catch(() => Alert.alert(title, message));

/** Opens the phone's dialer; a tablet or a phone without calling shows the number instead. */
export const callNumber = (phone) => open(`tel:${phone}`, 'Cannot make a call', `This device cannot place calls. Number: ${phone}`);

export const writeEmail = (address) => open(`mailto:${address}`, 'No email app', `Write to us at ${address}`);

export const openDirections = (lat, lng) => open(
  `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
  'Cannot open the map',
  'No app on this device could open the directions.'
);
