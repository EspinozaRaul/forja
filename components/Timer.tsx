import { View, Text, TouchableOpacity, AppState, type AppStateStatus } from 'react-native';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { colors, spacing, fonts, fontSizes , fontWeights} from '../lib/theme/tokens';
import { TIMER_CONFIG } from '../lib/constants/config';
import {
  saveSessionTimer,
  loadSessionTimer,
  clearSessionTimer,
  computeRestoredElapsed,
} from '../lib/utils/timer-persistence';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useConfirmDialog } from '../lib/hooks/useConfirmDialog';

const HEARTBEAT_INTERVAL_MS = 30_000;

interface TimerProps {
  sessionId?: string;
  onTimeUpdate?: (seconds: number) => void;
  autoStart?: boolean;
}

function formatTime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function Timer({ sessionId, onTimeUpdate, autoStart = false }: TimerProps) {
  const { t } = useTranslation();
  const { dialog, showConfirm } = useConfirmDialog();
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [hydratedSessionId, setHydratedSessionId] = useState<string | null>(null);
  const hydrated = !!sessionId && hydratedSessionId === sessionId;
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimestampRef = useRef<number>(0);
  const pausedElapsedRef = useRef<number>(0);
  const sessionIdRef = useRef(sessionId);
  const runningRef = useRef(running);

  // Keep refs fresh
  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  // Notify parent of elapsed time changes
  useEffect(() => {
    onTimeUpdate?.(elapsed);
  }, [elapsed, onTimeUpdate]);

  // Calculate elapsed from timestamp
  const recalculateElapsed = useCallback(() => {
    if (running && startTimestampRef.current > 0) {
      const now = Date.now();
      const elapsedSinceStart = Math.floor((now - startTimestampRef.current) / 1000);
      setElapsed(pausedElapsedRef.current + elapsedSinceStart);
    }
  }, [running]);

  // AppState listener — recalculate when app comes to foreground and record a
  // heartbeat when it leaves the foreground while running.
  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        recalculateElapsed();
      } else if (runningRef.current && sessionIdRef.current) {
        saveSessionTimer({
          sessionId: sessionIdRef.current,
          startTimestamp: startTimestampRef.current,
          pausedElapsed: pausedElapsedRef.current,
          isRunning: true,
          lastSeenAt: Date.now(),
        });
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [recalculateElapsed]);

  // Restore state on mount
  useEffect(() => {
    let cancelled = false;
    if (!sessionId) return;

    loadSessionTimer(sessionId).then((saved) => {
      if (cancelled) return;
      const now = Date.now();

      if (!saved) {
        // No saved state — start fresh if autoStart
        if (autoStart) {
          startTimestampRef.current = now;
          pausedElapsedRef.current = 0;
          setRunning(true);
          setElapsed(0);
          saveSessionTimer({
            sessionId,
            startTimestamp: now,
            pausedElapsed: 0,
            isRunning: true,
            lastSeenAt: now,
          });
        } else {
          startTimestampRef.current = 0;
          pausedElapsedRef.current = 0;
          setRunning(false);
          setElapsed(0);
        }
        setHydratedSessionId(sessionId);
        return;
      }

      // Absorb everything already elapsed before resetting the running start, so
      // the time between the saved start and this restore is never dropped.
      const restoredElapsed = computeRestoredElapsed(saved, now);

      // If autoStart, resume from the restored state
      if (autoStart) {
        pausedElapsedRef.current = restoredElapsed;
        startTimestampRef.current = now;
        setRunning(true);
        setElapsed(restoredElapsed);
        saveSessionTimer({
          sessionId,
          startTimestamp: now,
          pausedElapsed: restoredElapsed,
          isRunning: true,
          lastSeenAt: now,
        });
      } else {
        startTimestampRef.current = saved.startTimestamp;
        pausedElapsedRef.current = saved.pausedElapsed;
        setRunning(saved.isRunning);
        setElapsed(restoredElapsed);
      }
      setHydratedSessionId(sessionId);
    });

    return () => {
      cancelled = true;
    };
  }, [sessionId, autoStart]);

  // Interval for live updates when running
  useEffect(() => {
    if (running) {
      intervalRef.current = setInterval(() => {
        recalculateElapsed();
      }, TIMER_CONFIG.MAIN_TIMER_TICK);
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [running, recalculateElapsed]);

  // Coarse heartbeat while running so a killed app only credits the time since
  // the last save, capped by MAX_RESTORE_GAP_MS on restore.
  useEffect(() => {
    if (!running || !hydrated || !sessionId) return;

    const heartbeat = setInterval(() => {
      saveSessionTimer({
        sessionId,
        startTimestamp: startTimestampRef.current,
        pausedElapsed: pausedElapsedRef.current,
        isRunning: true,
        lastSeenAt: Date.now(),
      });
    }, HEARTBEAT_INTERVAL_MS);

    return () => clearInterval(heartbeat);
  }, [running, hydrated, sessionId]);

  // Persist state on changes, but never before the saved state has hydrated.
  useEffect(() => {
    if (!hydrated || !sessionId) return;
    if (!running && startTimestampRef.current === 0 && pausedElapsedRef.current === 0) return;
    saveSessionTimer({
      sessionId,
      startTimestamp: startTimestampRef.current,
      pausedElapsed: pausedElapsedRef.current,
      isRunning: running,
      lastSeenAt: Date.now(),
    });
  }, [running, sessionId, hydrated]);

  const handleStart = () => {
    startTimestampRef.current = Date.now();
    pausedElapsedRef.current = elapsed;
    setRunning(true);
  };

  const handleStop = () => {
    pausedElapsedRef.current = elapsed;
    setRunning(false);
  };

  const performReset = () => {
    setRunning(false);
    setElapsed(0);
    startTimestampRef.current = 0;
    pausedElapsedRef.current = 0;
    if (sessionId) clearSessionTimer();
  };

  const handleReset = () => {
    showConfirm(
      t('timer.resetConfirmTitle'),
      t('timer.resetConfirmMessage'),
      performReset,
      {
        confirmLabel: t('common.confirm'),
        cancelLabel: t('common.cancel'),
        destructive: true,
      }
    );
  };

  // Auto-pause on unmount — save paused state
  useEffect(() => {
    return () => {
      if (runningRef.current) {
        const now = Date.now();
        pausedElapsedRef.current = pausedElapsedRef.current +
          Math.floor((now - startTimestampRef.current) / 1000);
        if (sessionIdRef.current) {
          saveSessionTimer({
            sessionId: sessionIdRef.current,
            startTimestamp: startTimestampRef.current,
            pausedElapsed: pausedElapsedRef.current,
            isRunning: false,
            lastSeenAt: now,
          });
        }
      }
    };
  }, []); // intentionally empty — runs once on unmount

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.sm }}>
        <Text style={{ fontSize: fontSizes.xxl, fontFamily: fonts.display, fontWeight: fontWeights.semibold, color: colors.accent.primary, fontVariant: ['tabular-nums'] }}>
          {formatTime(elapsed)}
        </Text>

        <View style={{ flexDirection: 'row', gap: spacing.sm + spacing.xs, alignItems: 'center' }}>
          {!running ? (
            <TouchableOpacity
              onPress={handleStart}
              hitSlop={{ top: spacing.sm, bottom: spacing.sm, left: spacing.sm, right: spacing.sm }}
              accessibilityLabel={t('accessibility.timer.start')}
              accessibilityRole="button"
              accessibilityHint={t('accessibility.timer.startHint')}
            >
              <Text style={{ color: colors.accent.primary, fontFamily: fonts.bodySemiBold, fontWeight: fontWeights.semibold, fontSize: fontSizes.md }}>{t('timer.start')}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={handleStop}
              hitSlop={{ top: spacing.sm, bottom: spacing.sm, left: spacing.sm, right: spacing.sm }}
              accessibilityLabel={t('accessibility.timer.stop')}
              accessibilityRole="button"
              accessibilityHint={t('accessibility.timer.stopHint')}
            >
              <Text style={{ color: colors.text.secondary, fontFamily: fonts.bodySemiBold, fontWeight: fontWeights.semibold, fontSize: fontSizes.md }}>{t('timer.pause')}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={handleReset}
            hitSlop={{ top: spacing.sm, bottom: spacing.sm, left: spacing.sm, right: spacing.sm }}
            accessibilityLabel={t('accessibility.timer.reset')}
            accessibilityRole="button"
            accessibilityHint={t('accessibility.timer.resetHint')}
          >
            <Text style={{ color: colors.text.muted, fontFamily: fonts.bodySemiBold, fontWeight: fontWeights.semibold, fontSize: fontSizes.md }}>{t('timer.reset')}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <ConfirmDialog
        visible={dialog.visible}
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirmLabel}
        cancelLabel={dialog.cancelLabel}
        destructive={dialog.destructive}
        onConfirm={dialog.onConfirm}
        onCancel={dialog.onCancel}
        thirdLabel={dialog.thirdLabel}
        onThird={dialog.onThird}
        thirdDestructive={dialog.thirdDestructive}
      />
    </>
  );
}
