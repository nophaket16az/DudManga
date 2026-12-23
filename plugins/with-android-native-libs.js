const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
  withMainApplication,
} = require('@expo/config-plugins');

function setGradleProperty(props, key, value) {
  const existing = props.find((p) => p.type === 'property' && p.key === key);
  if (existing) {
    existing.value = value;
  } else {
    props.push({ type: 'property', key, value });
  }
}

const PROGUARD_MARKER = '# DudManga JNI & Expo keep rules';
const PROGUARD_RULES = `
${PROGUARD_MARKER}
-keep class expo.modules.** { *; }
-keep class com.swmansion.rnscreens.** { *; }
-keep class com.th3rdwave.safeareacontext.** { *; }
-keep class com.reactnativecommunity.asyncstorage.** { *; }
`;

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

  // userInterfaceStyle needs expo-system-ui on Android, which this app does not use. Without
  // this, a phone in light mode draws a white bar behind its three navigation buttons.
  config = withMainApplication(config, (mod) => {
    const contents = mod.modResults.contents;
    if (!contents.includes('setDefaultNightMode')) {
      const target = /(override fun onCreate\(\) \{\r?\n\s*super\.onCreate\(\)\r?\n)/;
      if (!target.test(contents)) {
        throw new Error('MainApplication.onCreate not found: cannot force dark mode');
      }
      mod.modResults.contents = contents.replace(
        target,
        `$1    androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_YES)\n`
      );
    }
    return mod;
  });

  // Ensure CMake MD5-hashes long paths on Windows when LongPathsEnabled is disabled.
  config = withAppBuildGradle(config, (mod) => {
    const contents = mod.modResults.contents;
    if (!contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      const target = /(buildConfigField\s+"String",\s+"REACT_NATIVE_RELEASE_LEVEL"[^\n]*\n)/;
      if (target.test(contents)) {
        mod.modResults.contents = contents.replace(
          target,
          `$1        externalNativeBuild {\n            cmake {\n                arguments "-DCMAKE_OBJECT_PATH_MAX=245"\n            }\n        }\n`
        );
      }
    }
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    (mod) => {
      const proguardPath = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro'
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(PROGUARD_MARKER)) {
          fs.writeFileSync(proguardPath, current + PROGUARD_RULES, 'utf8');
        }
      }
      return mod;
    },
  ]);

  return config;
};
