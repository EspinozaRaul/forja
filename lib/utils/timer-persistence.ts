import AsyncStorage from '@react-native-async-storage/async-storage';

const SESSION_TIMER_KEY = 'session_timer_state';
const REST_TIMER_KEY = 'rest_timer_state';

export interface SessionTimerState {
  sessionId: string;
  startTimestamp: number; // Date.now() when timer started
  pausedElapsed: number; // elapsed seconds when paused (0 if running)
  isRunning: boolean;
  lastSeenAt?: number; // Date.now() of the last save/heartbeat while running
}

export const MAX_RESTORE_GAP_MS = 2 * 60 * 60 * 1000;

export interface RestTimerState {
  sessionId: string;
  endTimestamp: number; // Date.now() when countdown ends
  totalDuration: number; // original duration in seconds
  isRunning: boolean;
}

// --- Session Timer ---

export async function saveSessionTimer(state: SessionTimerState): Promise<void> {
  await AsyncStorage.setItem(SESSION_TIMER_KEY, JSON.stringify(state));
}

export async function loadSessionTimer(sessionId: string): Promise<SessionTimerState | null> {
  const raw = await AsyncStorage.getItem(SESSION_TIMER_KEY);
  if (!raw) return null;
  try {
    const state: SessionTimerState = JSON.parse(raw);
    if (state.sessionId !== sessionId) return null;
    return state;
  } catch {
    await AsyncStorage.removeItem(SESSION_TIMER_KEY);
    return null;
  }
}

export async function clearSessionTimer(): Promise<void> {
  await AsyncStorage.removeItem(SESSION_TIMER_KEY);
}

/**
 * Elapsed seconds to restore from a persisted session timer at instant `now`.
 *
 * A running timer keeps whatever was already banked plus time since its last
 * start (including time the app spent killed), capped at MAX_RESTORE_GAP_MS
 * past `lastSeenAt` (or the start for legacy state without a heartbeat).
 * A paused timer keeps only its banked elapsed, so a long wall-clock gap adds
 * nothing. No saved state restores zero.
 */
export function computeRestoredElapsed(
  state: SessionTimerState | null | undefined,
  now: number
): number {
  if (!state) return 0;
  if (!state.isRunning) return state.pausedElapsed;
  const lastSeen = state.lastSeenAt ?? state.startTimestamp;
  const creditedUntil = Math.min(now, lastSeen + MAX_RESTORE_GAP_MS);
  const elapsedSinceStart = Math.max(
    0,
    Math.floor((creditedUntil - state.startTimestamp) / 1000)
  );
  return state.pausedElapsed + elapsedSinceStart;
}

/**
 * Calculate elapsed seconds based on persisted state.
 * If running, computes from startTimestamp. If paused, returns pausedElapsed.
 */
export function calculateSessionElapsed(state: SessionTimerState): number {
  return computeRestoredElapsed(state, Date.now());
}

// --- Rest Timer ---

export async function saveRestTimer(state: RestTimerState): Promise<void> {
  await AsyncStorage.setItem(REST_TIMER_KEY, JSON.stringify(state));
}

export async function loadRestTimer(sessionId: string): Promise<RestTimerState | null> {
  const raw = await AsyncStorage.getItem(REST_TIMER_KEY);
  if (!raw) return null;
  try {
    const state: RestTimerState = JSON.parse(raw);
    if (state.sessionId !== sessionId) return null;
    return state;
  } catch {
    await AsyncStorage.removeItem(REST_TIMER_KEY);
    return null;
  }
}

export async function clearRestTimer(): Promise<void> {
  await AsyncStorage.removeItem(REST_TIMER_KEY);
}

/**
 * Calculate remaining seconds based on persisted state.
 * If running, computes from endTimestamp. If not running, returns 0.
 */
export function calculateRestRemaining(state: RestTimerState): number {
  if (!state.isRunning) return 0;
  const now = Date.now();
  const remaining = Math.ceil((state.endTimestamp - now) / 1000);
  return Math.max(0, remaining);
}
