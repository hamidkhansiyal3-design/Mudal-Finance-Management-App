const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// zustand's ESM build uses `import.meta`, which breaks the web bundle.
// Resolving packages through "main" instead of "exports" avoids it.
config.resolver.unstable_enablePackageExports = false;

module.exports = config;
