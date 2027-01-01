// Push is set up for Android only. On iOS the Firebase pods would need a GoogleService-Info.plist
// and an Apple push key, so they stay out of the iOS build until those exist.
const androidOnly = { platforms: { ios: null } };

module.exports = {
  dependencies: {
    '@react-native-firebase/app': androidOnly,
    '@react-native-firebase/messaging': androidOnly,
  },
};
