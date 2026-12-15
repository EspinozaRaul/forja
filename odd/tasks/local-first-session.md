# local-first-session

**Status**: IMPLEMENTED on `feat/local-first-session` (branched from `main` @ `921ad92`) — T1–T4
landed, gate green (`tsc` 0; `jest` **79 suites / 690 passed, 0 failed** with `ANDROID_HOME`).
Pending: **device check on the network that blocks `supabase.co`** — the only real proof of S1.
This is T7, the decision the roadmap has been carrying since the brother's phone.

**Why it exists.** Forja stores everything in SQLite on the device, and the app still gates that data
behind a Supabase session. When the session cannot be resolved — no network, a network that blocks
`supabase.co`, a failed token refresh — `useAuth` fails closed, `user` becomes `null`, the root
layout redirects to login, and the scope mirror is cleared so every query returns nothing. The data
is there; the app hides it.

## Specs

- **S1 — The app opens without proving the session.** On a device that has signed in before, the app
  must open, read and write local data when the session cannot be resolved, whatever the network
  does. Quoted from the owner (2026-12-15): *"dependiendo de la conexión si es por los datos depende
  del Wi-Fi. A veces cierran la sesión y no abre? Si no es como con una red en específico hay unas
  con las que no abre eso es uno de los problemas que encuentro"*.
- **S2 — A failed or unavailable session must not log the person out.** `getSession()` rejecting, or
  resolving with no session because refresh failed, leaves the cached local identity in place: the
  app stays on the tabs, not on `/auth/login`.
- **S3 — Explicit sign-out still signs out.** Pressing sign out is the only thing that clears the
  cached identity and lands on the login screen. Local rows stay owned by the account, as today.
- **S4 — A fresh install starts at login.** With no cached identity and no session, the app goes to
  `/auth/login` exactly as now.
- **S5 — Ordering is preserved.** The scope mirror (`setCurrentUserId`) is set from the cached
  identity before any query can run; `loading` stays true until that mirror is set, as the comment
  in `useAuth` requires.
- **S6 — Account deletion still wipes.** `deleteAccount` clears the cached identity along with the
  rows, and ends on the login screen.

## Tasks

- **T1** — `lib/auth/last-identity.ts`: persist and read the last signed-in user id (SecureStore,
  AsyncStorage fallback, same shape as `lib/supabase.ts`), with tests. Route: inline.
- **T2** — `lib/hooks/useAuth.ts`: seed the mirror from the cached identity before `getSession()`;
  keep the identity when the session is unavailable; clear it on explicit sign-out and on account
  deletion. Rewrite the "fails closed" test as the new rule (S2). Route: inline/writer.
- **T3** — `app/_layout.tsx`: the gate must let the app through when a local identity exists, even
  with no live session. Route: inline.
- **T4** — Tests for S2, S3, S4, S5. Route: inline.

## Log

### L1 — the request (2026-12-15)

> dependiendo de la conexión si es por los datos depende del Wi-Fi. A veces cierran la sesión y no
> abre? Si no es como con una red en específico hay unas con las que no abre eso es uno de los
> problemas que encuentro

Decision already taken (docs/reference/opengym-guide.md §4): *La app abre, lee y escribe siempre.
La cuenta solo sirve para subir y bajar. Sin red, se muestra un cartel y se sigue entrenando.*

### L2 — implemented, gate green (2026-12-15)

- `lib/auth/last-identity.ts` (new): `readLastIdentity`, `writeLastIdentity`, `clearLastIdentity`;
  SecureStore with the AsyncStorage fallback, lazy `require` like `lib/supabase.ts`; reads fail safe
  to `null`. Two new suites cover both storage branches.
- `lib/hooks/useAuth.ts`: seeds the scope mirror from the cached identity **before** `getSession()`
  and keeps `loading` true until it is set; writes the identity on a real session; on a rejected or
  empty session, or a null `onAuthStateChange`, it keeps the identity, the mirror and the query
  cache; `signOut()` and `deleteAccount()` clear them. Return shape gains `hasLocalIdentity`.
- `app/_layout.tsx`: the gate treats `Boolean(user) || hasLocalIdentity` as signed in; a fresh
  install with no cache still redirects to `/auth/login`; the password-reset exemption is intact.
- `__tests__/lib/hooks/useAuth.test.ts`: the old `fails closed` assertion was rewritten and cases
  were added for S2 (both failure shapes), S3, S4, S5 and S6.
- Gate: `npx tsc --noEmit` exit 0; `ANDROID_HOME=… npx jest` → 79 suites, 690 tests, 0 failed.
- **Not proven yet**: S1 on the device — open the app on the network that blocks `supabase.co` and
  confirm the tabs render with the local rows.
