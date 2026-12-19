import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, type AppStateStatus } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import i18n from '../../lib/i18n';
import { Timer } from '../../components/Timer';

const SESSION_TIMER_KEY = 'session_timer_state';

function parsed(raw: string | null) {
  return raw ? JSON.parse(raw) : null;
}

describe('Timer · hardening', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.restoreAllMocks();
    (AsyncStorage.getItem as jest.Mock).mockClear();
    (AsyncStorage.setItem as jest.Mock).mockClear();
    (AsyncStorage.removeItem as jest.Mock).mockClear();
  });

  it('does not reset until the confirmation is accepted; cancel leaves clock and storage intact', async () => {
    const saved = {
      sessionId: 's1',
      startTimestamp: 1000,
      pausedElapsed: 125,
      isRunning: false,
    };
    await AsyncStorage.setItem(SESSION_TIMER_KEY, JSON.stringify(saved));
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await render(<Timer sessionId="s1" />);

    await waitFor(() => expect(screen.getByText('02:05')).toBeTruthy());
    await waitFor(async () => {
      const current = parsed(await AsyncStorage.getItem(SESSION_TIMER_KEY));
      expect(current).toMatchObject({ sessionId: 's1', pausedElapsed: 125, isRunning: false });
    });
    const storedBeforeReset = await AsyncStorage.getItem(SESSION_TIMER_KEY);

    await fireEvent.press(screen.getByText(i18n.t('timer.reset')));

    // Reset must ask first: the clock is still at 02:05 and the dialog is shown.
    expect(screen.getByText('02:05')).toBeTruthy();
    expect(screen.getByText(i18n.t('timer.resetConfirmTitle'))).toBeTruthy();

    await fireEvent.press(screen.getByText(i18n.t('common.cancel')));

    await waitFor(() =>
      expect(screen.queryByText(i18n.t('timer.resetConfirmTitle'))).toBeNull()
    );
    expect(screen.getByText('02:05')).toBeTruthy();
    expect(await AsyncStorage.getItem(SESSION_TIMER_KEY)).toBe(storedBeforeReset);

    await fireEvent.press(screen.getByText(i18n.t('timer.reset')));
    await fireEvent.press(screen.getByText(i18n.t('common.confirm')));

    await waitFor(() => expect(screen.getByText('00:00')).toBeTruthy());
    await waitFor(async () => {
      expect(await AsyncStorage.getItem(SESSION_TIMER_KEY)).toBeNull();
    });
  });

  it('does not persist the zero state before the initial load resolves', async () => {
    let resolveLoad: (value: string | null) => void = () => {};
    const deferred = new Promise<string | null>((resolve) => {
      resolveLoad = resolve;
    });
    (AsyncStorage.getItem as jest.Mock).mockReturnValueOnce(deferred);

    const saved = JSON.stringify({
      sessionId: 's3',
      startTimestamp: 1000,
      pausedElapsed: 125,
      isRunning: false,
    });

    await render(<Timer sessionId="s3" />);
    await act(async () => {});

    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    resolveLoad(saved);

    await waitFor(() => expect(screen.getByText('02:05')).toBeTruthy());
    await waitFor(async () => {
      const current = parsed(await AsyncStorage.getItem(SESSION_TIMER_KEY));
      expect(current).toMatchObject({ sessionId: 's3', pausedElapsed: 125 });
    });
  });

  it('persists a heartbeat when the app leaves the foreground while running', async () => {
    let listener: ((state: AppStateStatus) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      listener = handler as (state: AppStateStatus) => void;
      return { remove: jest.fn() } as ReturnType<typeof AppState.addEventListener>;
    });

    await AsyncStorage.setItem(
      SESSION_TIMER_KEY,
      JSON.stringify({
        sessionId: 'bg',
        startTimestamp: Date.now(),
        pausedElapsed: 0,
        isRunning: false,
      })
    );
    await render(<Timer sessionId="bg" />);
    await waitFor(() => expect(screen.getByText('00:00')).toBeTruthy());

    await fireEvent.press(screen.getByText(i18n.t('timer.start')));
    await waitFor(() => expect(AsyncStorage.setItem).toHaveBeenCalled());
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await act(async () => {
      listener?.('background');
    });

    expect(AsyncStorage.setItem).toHaveBeenCalled();
    const [, raw] = (AsyncStorage.setItem as jest.Mock).mock.calls.at(-1);
    const state = JSON.parse(raw);
    expect(state).toMatchObject({ sessionId: 'bg', isRunning: true });
    expect(typeof state.lastSeenAt).toBe('number');
  });
});
