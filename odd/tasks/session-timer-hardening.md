# session-timer-hardening

**Status**: IMPLEMENTED on `fix/session-timer` (from `main` @ `82de240`) — S1–S4 landed, gate `tsc` 0
and **91 suites / 745 passed**. Pending: merge PR and device check.

**Why it exists.** Owner report (2026-12-17, build 28): *"hay veces que el tiempo se va infinito y ayer
por ejemplo en medio del entrenamiento se reinició el cronómetro del entreno"*.

## Diagnóstico en el código actual

- `lib/utils/timer-persistence.ts` `computeRestoredElapsed` suma **todo** el hueco de reloj desde
  `startTimestamp` cuando el estado guardado dice `isRunning: true`. Si la app muere con el cronómetro
  corriendo y la sesión se reanuda horas después (el bug de sesiones que no se finalizan lo hace
  frecuente), el cronómetro muestra horas de entrenamiento: el «infinito».
- `components/Timer.tsx`:
  - El botón **Reset** no pide confirmación y está al lado de Start/Pause → un toque accidental pone
    el tiempo en 0 y borra el estado guardado.
  - El efecto de persistencia `useEffect(..., [running, sessionId])` corre **en el montaje** con los
    refs en cero y guarda `{ startTimestamp: 0, isRunning: false }` antes de que el
    `loadSessionTimer(sessionId)` async resuelva. Si la lectura llega después de ese guardado, el
    estado restaurado es cero y con `autoStart` el cronómetro arranca de nuevo desde 0.
  - El `loadSessionTimer(...).then(...)` no tiene guarda de cancelación (respuesta tardía tras
    desmontaje o cambio de `sessionId`).

## Specs

- **S1 — Reset pide confirmación.** Tocar Reset abre un `ConfirmDialog` (patrón `useConfirmDialog` +
  `components/ui/ConfirmDialog`); solo «confirmar» reinicia a 0 y limpia la persistencia. Cancelar
  no toca nada (ni el reloj ni el estado guardado).
- **S2 — Tope al hueco de reloj.** El estado guardado lleva `lastSeenAt?: number` (ms), un heartbeat
  que se escribe mientras corre (intervalo grueso, p. ej. 30 s, y además al pasar a segundo plano).
  `computeRestoredElapsed` acredita como máximo `MAX_RESTORE_GAP_MS` (2 h) más allá de `lastSeenAt`;
  sin `lastSeenAt` (estado viejo) se usa `startTimestamp` como referencia. Un hueco dentro del tope
  se acredita completo (los tests actuales siguen pasando, incluido el de 2 h exactas).
- **S3 — No persistir antes de hidratar.** El efecto de persistencia no guarda hasta que la carga
  inicial terminó (`hydrated`), y la carga descarta su resultado si el componente se desmontó o el
  `sessionId` cambió (`cancelled`).
- **S4 — Tests.** Extender `__tests__/lib/utils/timer-restore-elapsed.test.ts` con el tope (hueco
  mayor al máximo → acreditado = máximo; con `lastSeenAt` posterior al inicio, el tope se cuenta
  desde `lastSeenAt`). Test de componente para S1 (cancelar no resetea; confirmar sí) y para S3 si
  es viable con los mocks existentes.

## Tasks

- **T1** — `lib/utils/timer-persistence.ts`: `lastSeenAt?`, `MAX_RESTORE_GAP_MS`, tope en
  `computeRestoredElapsed`.
- **T2** — `components/Timer.tsx`: confirmación de Reset; heartbeat; guard de hidratación y
  cancelación.
- **T3** — i18n de la confirmación (es/en) y conteos de `docs/ui-standard.md` si cambian.
- **T4** — tests.

## Log

### L1 — el reporte (2026-12-17)

> hay veces que el tiempo se va infinito y ayer por ejemplo en medio del entrenamiento se reinició
> el cronómetro del entreno

### L2 — implemented (2026-12-17)

- `lib/utils/timer-persistence.ts`: `lastSeenAt?` on `SessionTimerState`, exported
  `MAX_RESTORE_GAP_MS = 2h`; `computeRestoredElapsed` credits at most the cap past
  `lastSeenAt ?? startTimestamp`. Paused timers unchanged.
- `components/Timer.tsx`: Reset goes through `useConfirmDialog` + `ConfirmDialog` (`common.confirm` /
  `common.cancel`, destructive) and only the confirm runs `performReset` (clears persistence, zeroes
  refs). Heartbeat every 30 s while running plus on leaving `active`; every save carries
  `lastSeenAt` (including the unmount auto-pause). `hydratedSessionId` gates the persist effect until
  `loadSessionTimer` resolved for the current session; the restore effect sets a `cancelled` flag on
  cleanup.
- i18n `timer.resetConfirmTitle/Message` in both catalogs; `docs/ui-standard.md` → 703 keys each.
- Tests: cap cases in `timer-restore-elapsed.test.ts` (red: uncapped 10830/10810), and
  `__tests__/components/timer-hardening.test.tsx` (reds: mount persisted zeros over saved 125; no
  heartbeat on background; reset applied without confirmation).
