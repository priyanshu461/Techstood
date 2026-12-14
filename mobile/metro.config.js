const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);
const livekitMockPath = path.resolve(__dirname, 'lib/livekitMock.ts');
const queryStringPath = path.resolve(
  __dirname,
  'node_modules/query-string/index.js',
);

const BLOCKED_LIVEKIT_MODULES = new Set([
  'livekit-client',
  '@livekit/react-native',
  '@livekit/react-native-webrtc',
]);

config.resolver = config.resolver || {};
const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    BLOCKED_LIVEKIT_MODULES.has(moduleName) ||
    moduleName.startsWith('livekit-client/') ||
    moduleName.startsWith('@livekit/react-native/') ||
    moduleName.startsWith('@livekit/react-native-webrtc/')
  ) {
    return {
      filePath: livekitMockPath,
      type: 'sourceFile',
    };
  }

  if (moduleName === 'query-string') {
    return {
      filePath: queryStringPath,
      type: 'sourceFile',
    };
  }

  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = withNativeWind(config, { input: './global.css' });
