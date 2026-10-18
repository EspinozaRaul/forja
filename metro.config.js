// Sentry's serializer stamps every bundle with a debug id, which is what lets the uploaded
// source map be matched to the exact bundle that crashed. Without it the upload falls back
// to matching by release and dist, which is exactly the kind of guess this feature exists to
// remove.
//
// `getSentryExpoConfig` is `expo/metro-config`'s `getDefaultConfig` plus Sentry's bundle
// serializer, its LogBox frame collapsing and a dev-server middleware. The release bundle is
// unchanged apart from the debug id.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

const config = getSentryExpoConfig(__dirname);

module.exports = config;
