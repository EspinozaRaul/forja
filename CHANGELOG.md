# Changelog

Cambios notables de Forja. Las versiones siguen `versionName` + `versionCode` de `app.json` y de
los APK locales (`build-<epoch>.apk`).

## v1.0.14 — build 28 (candidato, 2026-12-16)

### Features

- **Crash reporting con Sentry** en builds con `EXPO_PUBLIC_SENTRY_DSN`: release leído del paquete
  instalado (`com.espinoza21.fitnesstracker@1.0.14+<code>`), `sendDefaultPii: false`, sin `user`,
  `request`, `extra` ni breadcrumbs de consola. El DSN se inlinea en el bundle y el chequeo del
  artefacto verifica **el host del DSN** (no la cadena `sentry.io`). Verificado en dispositivo:
  FORJA-2, stack legible hasta `app/debug/crash.tsx:21`.
- **Sesión local-first (T7)**: si Supabase no responde o la sesión no se puede resolver, la app abre
  con los datos locales en vez de mandarte al login. La última identidad firmada se guarda en
  SecureStore; el sign-out explícito y el borrado de cuenta la limpian (y el sign-out funciona
  también sin red con `scope: 'local'`).
- **Duplicar rutina** desde el header de la rutina: copia la rutina (descripción, categoría,
  carpeta) y sus ejercicios en orden con los mismos `target_sets`/`target_reps`, con ids, `uuid` y
  timestamps nuevos.
- **Cronómetro de descanso vivo** en la barra de notificaciones (Android): módulo nativo local
  `modules/rest-chronometer` con `setUsesChronometer` + `setChronometerCountDown`; se muestra al
  arrancar el descanso y se oculta al terminar, saltar, cancelar o salir de la sesión.
- **Sistema de movimiento**: `lib/theme/motion.ts` con duraciones (120/160/220/300 ms) y curvas
  (`out`, `inOut`); `ANIMATION_CONFIG` deriva de ahí; `<ReducedMotionConfig mode={System}>` en la
  raíz respeta la preferencia del sistema.

### Arreglos

- La notificación de descanso terminado ya no suena después de cerrar o completar la sesión.
- El DSN de Sentry no se estaba inlinando (`readDsn` hacía acceso dinámico): el SDK quedaba con
  `enabled: false` y no enviaba nada. Ahora `initSentry` pasa el miembro estático.
- `Input` siempre resuelve un nombre accesible (`accessibilityLabel ?? label ?? placeholder ?? t`).
- Plurales en es/en para `daysAgo`, `weeksAgo`, `setCount`, `repCount` y los conteos de ejercicios,
  entrenamientos, sesiones y seleccionados («Hace 1 semana», «1 serie × 1 repetición»); el label
  `sets × reps` dejó de estar hardcodeado en inglés.
- `check-signing.sh` lee la huella del keystore con `keytool -J-Duser.language=en` (el bundle en
  español de JDK 26 abortaba con `MissingFormatArgumentException '%2$s'` y decía «contraseña
  incorrecta»).
- Los 4 casos `check-signing.sh --apk` se saltan con aviso cuando no hay Android SDK build-tools
  (antes: 3 rojos falsos y un verde vacuo).
- `signOut` sin red: limpia la identidad local aunque falle la revocación remota.

### Limpieza y herramientas

- NativeWind eliminado (nunca llegó al bundle: sin `babel.config.js` ni `withNativeWind`); fuera
  `react-native-chart-kit`, `react-native-draggable-flatlist`, `expo-background-fetch`;
  `expo.install.exclude` para `react-native-worklets`.
- `react-native-reanimated@4.5.1` y `react-native-worklets@0.10.2` pinneados exactos.
- CI de GitHub Actions (`.github/workflows/ci.yml`), `npm run typecheck`, `npm run verify`, e
  índice de docs en `docs/README.md`; `docs/reference/opengym-guide.md` con la evaluación y las
  decisiones tomadas.
- Borrado el mapa EN→ES muerto `lib/i18n/exercise-translations.ts` (8 exports, 0 imports); queda
  solo `lib/db/exercise-names-es.ts`.
- Ocho `odd/tasks/` reconciliados con `git log` el 2026-12-14.
