const {
  withAndroidManifest,
  withGradleProperties,
} = require('@expo/config-plugins');

function setGradleProperty(props, key, value) {
  const existing = props.find((p) => p.type === 'property' && p.key === key);
  if (existing) {
    existing.value = value;
  } else {
    props.push({ type: 'property', key, value });
  }
}

module.exports = function withAndroidNativeLibs(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const app = manifest.application?.[0];
    if (app && app.$) {
      app.$['android:extractNativeLibs'] = 'true';
      app.$['android:usesCleartextTraffic'] = 'true';
    }
    const permissions = manifest['uses-permission'] ?? [];
    const installPerm = 'android.permission.REQUEST_INSTALL_PACKAGES';
    if (!permissions.some((p) => p.$?.['android:name'] === installPerm)) {
      permissions.push({ $: { 'android:name': installPerm } });
      manifest['uses-permission'] = permissions;
    }
    return mod;
  });

  config = withGradleProperties(config, (mod) => {
    setGradleProperty(mod.modResults, 'expo.useLegacyPackaging', 'true');
    setGradleProperty(mod.modResults, 'android.enableMinifyInReleaseBuilds', 'false');
    setGradleProperty(
      mod.modResults,
      'reactNativeArchitectures',
      'armeabi-v7a,arm64-v8a,x86_64'
    );
    return mod;
  });

  return config;
};
