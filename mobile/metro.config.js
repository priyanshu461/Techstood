const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
const queryStringPath = path.resolve(
  __dirname,
  'node_modules/query-string/index.js',
);
const livekitMockPath = path.resolve(__dirname, 'lib/livekitMock.ts');

config.resolver = config.resolver || {};
const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'query-string') {
    return {
      filePath: queryStringPath,
      type: 'sourceFile',
    };
  }

  if (
    platform === 'web' &&
    (moduleName === 'livekit-client' ||
      moduleName.startsWith('livekit-client/') ||
      moduleName === '@livekit/react-native' ||
      moduleName.startsWith('@livekit/react-native/') ||
      moduleName === '@livekit/react-native-webrtc' ||
      moduleName.startsWith('@livekit/react-native-webrtc/'))
  ) {
    return {
      filePath: livekitMockPath,
      type: 'sourceFile',
    };
  }

  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = withNativeWind(config, { input: './global.css' });
