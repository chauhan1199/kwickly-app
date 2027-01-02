import { Platform, PermissionsAndroid } from 'react-native';
import { API_BASE_URL } from '../config/env';

export const getImageUrl = (url) => {
  if (!url) return null;

  if (typeof url !== 'string') return null;

  // Already a full URL
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }

  const serverUrl = API_BASE_URL.replace('/api/v1', '');

  // Relative path starting with /
  if (url.startsWith('/')) {
    return `${serverUrl}${url}`;
  }

  // Relative path without leading / (e.g., "uploads/foo.webp")
  return `${serverUrl}/${url}`;
};

// One line with the whole saved address. "B-204, Sector 62" already names its area: it is not written twice.
export const addressLine = (a) => {
  const street = a?.street || a?.address || '';
  const area = a?.area && !street.includes(a.area) ? a.area : '';
  return [street, area, `${a?.city || ''} ${a?.pincode || ''}`.trim()].filter(Boolean).join(', ');
};

// A camera photo is also kept in the phone's gallery. Android 9 and older would need the storage permission for it,
// which the app does not ask for.
export const SAVE_TO_GALLERY = Platform.OS !== 'android' || Platform.Version > 28;

export const requestCameraPermission = async () => {
  if (Platform.OS === 'android') {
    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.CAMERA,
        {
          title: 'Camera Permission Required',
          message: 'App needs access to your camera to take photos for shop and products.',
          buttonPositive: 'Allow',
          buttonNegative: 'Cancel',
        }
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch (err) {
      return false;
    }
  }
  return true;
};

// 'OUT_FOR_DELIVERY' -> 'Out for delivery', for showing raw API status codes to people
export const formatStatus = (status) => {
  if (!status) return '';
  const s = String(status).replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// Formats job.preferredDate as 'Today', 'Tomorrow', or a short date (e.g. '27 Nov')
export const formatJobDay = (dateInput, now = new Date()) => {
  if (!dateInput) return 'Today';
  const target = new Date(dateInput);
  if (Number.isNaN(target.getTime())) return 'Today';
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(target) - startOfDay(now)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return target.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// '31 Dec 2026' everywhere, instead of the phone's own order (12/31/2026)
export const formatDate = (value) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

// 45 -> '45 min', 1522 -> '25 hr 22 min'
export const formatMinutes = (minutes) => {
  const total = Math.round(Number(minutes) || 0);
  if (total < 60) return `${total} min`;
  const rest = total % 60;
  return `${Math.floor(total / 60)} hr${rest ? ` ${rest} min` : ''}`;
};

const SLOT_NAMES = { urgent: 'Urgent / ASAP', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };

// A booking keeps 'morning' or 'urgent': this is how people read it
export const slotName = (slot) => SLOT_NAMES[String(slot || 'urgent').toLowerCase()] || slot;

// countOf(1, 'item') -> '1 item', countOf(2, 'item') -> '2 items'
export const countOf = (n, word, words = `${word}s`) => `${n} ${Number(n) === 1 ? word : words}`;
