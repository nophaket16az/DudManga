const { withGradleProperties } = require('expo/config-plugins');

// With uncompressed libraries, x86_64 devices that translate ARM code look for
// base.apk!/lib/x86_64 and crash on launch when the APK only ships ARM libraries.
// Extract libraries at install time, and include x86_64 in new builds.
const PROPERTIES = {
  'expo.useLegacyPackaging': 'true',
  reactNativeArchitectures: 'armeabi-v7a,arm64-v8a,x86_64',
};

module.exports = function withAndroidNativeLibs(config) {
  return withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(PROPERTIES)) {
      cfg.modResults = cfg.modResults.filter(
        (item) => item.type !== 'property' || item.key !== key
      );
      cfg.modResults.push({ type: 'property', key, value });
    }
    return cfg;
  });
};
