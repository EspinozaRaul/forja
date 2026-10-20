#!/usr/bin/env bash
#
# Forja — the local build, with the environment that build actually needs.
#
#   scripts/build-local.sh [profile]      profile defaults to `preview`
#
# Why this wrapper exists. Expo reads `.env*` itself to inline every `EXPO_PUBLIC_*` value into
# the JS bundle, so the app's own configuration works without exporting anything. The Sentry
# Gradle step is a different process: it runs `sentry-cli` and reads `SENTRY_AUTH_TOKEN` from
# the ENVIRONMENT (`node_modules/@sentry/react-native/sentry.gradle`). A token that lives only
# in `.env.local` is invisible there, and the build dies **after** the JS is already bundled:
#
#   Execution failed for task ':app:createBundleReleaseJsAndAssets_SentryUpload_…'
#   error: Auth token is required for this request.
#
# So the files are loaded and exported here, once, instead of depending on someone remembering
# to export them in their shell. The preflight runs first and refuses to build when the values
# are missing, so this script cannot produce an APK that reports nowhere.
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

profile="${1:-preview}"

# Lowest precedence first: `@expo/env` looks last at `.env` and first at
# `.env.production.local`, and a later `set -a` wins for Gradle the same way it does for Expo.
for file in .env .env.production .env.local .env.production.local; do
  [ -f "$file" ] || continue
  set -a
  # shellcheck disable=SC1090
  . "./$file"
  set +a
done

scripts/check-signing.sh "$profile"

exec npx eas-cli@latest build --local --profile "$profile" --platform android
