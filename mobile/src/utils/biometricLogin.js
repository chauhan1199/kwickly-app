import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';

/**
 * Sign in with fingerprint or Face ID. The MPIN is kept in the phone's own secure storage, which gives it back only
 * after the fingerprint or face matches, and then it is used as if it had been typed. Typing the MPIN always works too.
 * Adding a new fingerprint to the phone makes the stored MPIN unreadable, so a stranger's finger cannot open it.
 */
const last10 = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);
const accountKey = (phone, role) => `kwickly.login.${String(role || '').toUpperCase()}.${last10(phone)}`;
const askedKey = (phone, role) => `biometricAsked.${accountKey(phone, role)}`;
const PROMPT = { title: 'Sign in to Kwickly', cancel: 'Use MPIN' };

/** 'Face ID', 'Fingerprint' ..., or null when this phone has none set up */
export const biometricName = async () => {
  try {
    const type = await Keychain.getSupportedBiometryType();
    if (!type) return null;
    return { FaceID: 'Face ID', TouchID: 'Touch ID', Face: 'Face unlock' }[type] || 'Fingerprint';
  } catch (_) {
    return null;
  }
};

export const hasBiometricLogin = async (phone, role) => {
  try {
    return await Keychain.hasGenericPassword({ service: accountKey(phone, role) });
  } catch (_) {
    return false;
  }
};

/** Throws when the person cancels (Android asks for the fingerprint here too) or the phone refuses */
export const saveBiometricLogin = async (phone, role, mpin) => {
  const saved = await Keychain.setGenericPassword(last10(phone), mpin, {
    service: accountKey(phone, role),
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
    accessible: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
    authenticationPrompt: { title: 'Turn on for Kwickly', cancel: 'Cancel' },
  });
  if (!saved) throw new Error('Could not turn it on');
};

export const removeBiometricLogin = async (phone, role) => {
  await Keychain.resetGenericPassword({ service: accountKey(phone, role) }).catch(() => {});
  await AsyncStorage.removeItem(askedKey(phone, role)).catch(() => {});
};

/** { mpin } | { cancelled: true } | { failed: true }; never throws, the caller then goes on with the typed MPIN */
export const readBiometricLogin = async (phone, role) => {
  try {
    const found = await Keychain.getGenericPassword({ service: accountKey(phone, role), authenticationPrompt: PROMPT });
    if (found && /^\d{4}$/.test(found.password)) return { mpin: found.password };
    await removeBiometricLogin(phone, role); // nothing usable is stored any more
    return { failed: true };
  } catch (e) {
    // The fingerprints on the phone changed: this stored MPIN can never be read again
    if (e?.code === Keychain.ERROR_CODE.AUTH_INVALIDATED) await removeBiometricLogin(phone, role);
    return e?.code === Keychain.ERROR_CODE.AUTH_CANCELED ? { cancelled: true } : { failed: true };
  }
};

/** The name to offer after an MPIN sign-in, or null: not possible on this phone, already on, or asked before */
export const biometricToOffer = async (phone, role) => {
  const name = await biometricName();
  if (!name || await hasBiometricLogin(phone, role)) return null;
  try {
    if (await AsyncStorage.getItem(askedKey(phone, role))) return null;
    await AsyncStorage.setItem(askedKey(phone, role), '1');
  } catch (_) {
    return null;
  }
  return name;
};
