#!/usr/bin/env bash
#
# Forja — reading a value out of the env files the way Expo does.
#
# Sourced by `scripts/check-signing.sh` and by `__tests__/scripts/check-signing-env.test.js`,
# which is why this file holds a function and nothing else: sourcing it must have no side
# effects.
#
# Why the resolution is not a single `grep .env`. `@expo/env` gives `.env.local` and the
# `.production` files **higher precedence** than `.env`, and the first file that DEFINES a
# name wins — even when it defines it empty. The order is:
#
#   .env.production.local  >  .env.local  >  .env.production  >  .env
#
# and the shell wins over all of them. So a build whose `.env.local` says
# `EXPO_PUBLIC_SENTRY_DSN=` while `.env` carries a real value ships with crash reporting off,
# and a preflight that read only `.env` would call that build healthy. That is the exact
# silent failure the preflight exists to stop, which is why both read the same way.
#
# Behaviour deliberately mirrors the parts of dotenv's parsing that matter: an optional
# `export ` prefix, leading whitespace, a trailing `#` comment, and the last definition of a
# name winning. A value that cannot be parsed is reported as-is rather than guessed at, and
# the caller decides whether the shape is acceptable.

resolve_env_var() {
  local name="$1" file line value

  if [ -n "${!name:-}" ]; then
    printf '%s' "${!name}"
    return 0
  fi

  for file in .env.production.local .env.local .env.production .env; do
    [ -f "$file" ] || continue
    line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${name}=" "$file" 2>/dev/null | tail -n 1) || true
    [ -n "$line" ] || continue

    value=$(printf '%s' "$line" \
      | tr -d '\r' \
      | sed -e "s/^[[:space:]]*//" \
            -e "s/^export[[:space:]]*//" \
            -e "s/^${name}=//" \
            -e 's/[[:space:]]#.*$//' \
            -e 's/[[:space:]]*$//' \
            -e 's/^"//' -e 's/"$//' \
            -e "s/^'//" -e "s/'$//")

    printf '%s' "$value"
    return 0
  done

  return 0
}

# The shape a Sentry DSN has, without pinning the region.
#
# The first version of this check only accepted `<org>.ingest.sentry.io`, and the project it
# was written for lives on a **regional** host: `<org>.ingest.us.sentry.io`. So every build
# would have warned "this does not look like a Sentry DSN" about a correct value, which is how
# a real warning gets ignored. The two things that actually identify a DSN are the scheme, the
# key/host pair and the project id — not which data centre serves it.
looks_like_sentry_dsn() {
  case "$1" in
    https://*@*.sentry.io/*) return 0 ;;
    *) return 1 ;;
  esac
}
