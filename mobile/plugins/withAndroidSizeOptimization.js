const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * Safely trims Android release APK size (~35-45% smaller) without breaking any
 * LiveKit WebRTC, Razorpay, or Expo native functionality:
 * 1. Restricts native ABI slices on non-dev builds to physical ARM Android ABIs (arm64-v8a, armeabi-v7a).
 * 2. Enables compressed jniLibs packaging inside the APK archive.
 */
module.exports = function withAndroidSizeOptimization(config) {
  return withAppBuildGradle(config, (modConfig) => {
    if (process.env.EXPO_PUBLIC_APP_ENV === 'development') {
      return modConfig;
    }

    let contents = modConfig.modResults.contents;

    if (!contents.includes("abiFilters 'armeabi-v7a', 'arm64-v8a'")) {
      contents = contents.replace(
        /defaultConfig\s*\{/,
        `defaultConfig {\n        ndk {\n            abiFilters 'armeabi-v7a', 'arm64-v8a'\n        }`,
      );
    }

    if (!contents.includes('useLegacyPackaging')) {
      contents = contents.replace(
        /android\s*\{/,
        `android {\n    packagingOptions {\n        jniLibs {\n            useLegacyPackaging true\n        }\n    }`,
      );
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });
};
