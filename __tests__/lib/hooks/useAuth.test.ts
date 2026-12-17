// Local-first session rules (S1-S6): a cached identity keeps the app usable
// when the Supabase session cannot be resolved, while explicit sign-out and
// account deletion still clear the identity, the scope mirror and the cache.
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      onAuthStateChange: jest.fn(() => ({
        data: { subscription: { unsubscribe: jest.fn() } },
      })),
      signOut: jest.fn(),
    },
    rpc: jest.fn(),
  },
}));

jest.mock('../../../lib/db/queries', () => ({
  claimLegacyRows: jest.fn(),
  repairRoutineTargetDefaults: jest.fn(),
  deleteUserLocalData: jest.fn(),
}));

jest.mock('../../../lib/db/user-scope', () => ({
  getCurrentUserId: jest.fn(() => null),
  setCurrentUserId: jest.fn(),
}));

jest.mock('../../../lib/auth/last-identity', () => ({
  readLastIdentity: jest.fn(),
  writeLastIdentity: jest.fn(),
  clearLastIdentity: jest.fn(),
}));

import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuth } from '../../../lib/hooks/useAuth';
import { supabase } from '../../../lib/supabase';
import { getCurrentUserId, setCurrentUserId } from '../../../lib/db/user-scope';
import {
  clearLastIdentity,
  readLastIdentity,
  writeLastIdentity,
} from '../../../lib/auth/last-identity';

const getSession = supabase.auth.getSession as jest.Mock;
const onAuthStateChange = supabase.auth.onAuthStateChange as jest.Mock;
const signOut = supabase.auth.signOut as jest.Mock;
const rpc = supabase.rpc as jest.Mock;
const mockGetCurrentUserId = getCurrentUserId as jest.Mock;
const mockSetCurrentUserId = setCurrentUserId as jest.Mock;
const mockReadLastIdentity = readLastIdentity as jest.Mock;
const mockWriteLastIdentity = writeLastIdentity as jest.Mock;
const mockClearLastIdentity = clearLastIdentity as jest.Mock;

function makeWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client }, children);
  };
}

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useAuth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: jest.fn() } },
    });
    mockReadLastIdentity.mockResolvedValue(null);
    mockWriteLastIdentity.mockResolvedValue(undefined);
    mockClearLastIdentity.mockResolvedValue(undefined);
    getSession.mockResolvedValue({ data: { session: null } });
    signOut.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ error: null });
    mockGetCurrentUserId.mockReturnValue(null);
    const { deleteUserLocalData } = require('../../../lib/db/queries');
    deleteUserLocalData.mockResolvedValue([]);
  });

  it('keeps the cached identity and mirror when getSession rejects', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockReadLastIdentity.mockResolvedValue('cached-user');
    getSession.mockRejectedValue(new Error('storage exploded'));
    const client = makeClient();
    const clearCache = jest.spyOn(client, 'clear');

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(errorSpy).toHaveBeenCalled();
    expect(result.current.user).toBeNull();
    expect(result.current.hasLocalIdentity).toBe(true);
    expect(mockSetCurrentUserId).toHaveBeenCalledWith('cached-user');
    expect(mockSetCurrentUserId).not.toHaveBeenCalledWith(null);
    expect(mockClearLastIdentity).not.toHaveBeenCalled();
    expect(mockWriteLastIdentity).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('keeps the cached identity and mirror when getSession resolves with no session', async () => {
    mockReadLastIdentity.mockResolvedValue('cached-user');
    getSession.mockResolvedValue({ data: { session: null } });
    const client = makeClient();
    const clearCache = jest.spyOn(client, 'clear');

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.user).toBeNull();
    expect(result.current.hasLocalIdentity).toBe(true);
    expect(mockSetCurrentUserId).toHaveBeenCalledWith('cached-user');
    expect(mockSetCurrentUserId).not.toHaveBeenCalledWith(null);
    expect(mockClearLastIdentity).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();
  });

  it('goes to the unauthenticated state when there is no cache and no session', async () => {
    mockReadLastIdentity.mockResolvedValue(null);
    getSession.mockResolvedValue({ data: { session: null } });
    const client = makeClient();

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.user).toBeNull();
    expect(result.current.hasLocalIdentity).toBe(false);
    expect(mockSetCurrentUserId).toHaveBeenLastCalledWith(null);
    expect(mockClearLastIdentity).not.toHaveBeenCalled();
  });

  it('seeds the scope mirror from the cache before getSession resolves', async () => {
    mockReadLastIdentity.mockResolvedValue('cached-user');
    let resolveSession!: (value: unknown) => void;
    getSession.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSession = resolve;
        })
    );
    const client = makeClient();

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(getSession).toHaveBeenCalled());
    // Before the session resolves, the mirror is already set and the app is
    // still gated on `loading` so no query can run unscoped.
    expect(mockSetCurrentUserId).toHaveBeenCalledWith('cached-user');
    expect(result.current.loading).toBe(true);
    expect(result.current.hasLocalIdentity).toBe(true);

    await act(async () => {
      resolveSession({ data: { session: null } });
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(mockSetCurrentUserId).not.toHaveBeenCalledWith(null);
  });

  it('clears the cached identity and mirror on explicit signOut', async () => {
    mockReadLastIdentity.mockResolvedValue('cached-user');
    getSession.mockResolvedValue({ data: { session: null } });
    const client = makeClient();

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasLocalIdentity).toBe(true);

    await act(async () => {
      const response = await result.current.signOut();
      expect(response.error).toBeNull();
    });

    expect(mockClearLastIdentity).toHaveBeenCalled();
    expect(mockSetCurrentUserId).toHaveBeenLastCalledWith(null);
    expect(result.current.hasLocalIdentity).toBe(false);
    expect(result.current.user).toBeNull();
  });

  it('clears the local identity when signOut cannot reach Supabase (offline)', async () => {
    mockReadLastIdentity.mockResolvedValue('cached-user');
    getSession.mockResolvedValue({ data: { session: null } });
    signOut.mockResolvedValueOnce({ error: new Error('network down') });
    signOut.mockResolvedValue({ error: null });
    const client = makeClient();

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.hasLocalIdentity).toBe(true);

    let response: { error: unknown } | undefined;
    await act(async () => {
      response = await result.current.signOut();
    });

    // The caller still learns the remote revocation failed...
    expect(response?.error).toBeTruthy();
    // ...but the person's explicit sign-out still signs out locally, and drops
    // the stored Supabase session without the API call so the next launch cannot
    // restore it.
    expect(signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
    expect(mockClearLastIdentity).toHaveBeenCalled();
    expect(mockSetCurrentUserId).toHaveBeenLastCalledWith(null);
    expect(result.current.hasLocalIdentity).toBe(false);
  });

  it('keeps the cached identity when onAuthStateChange reports no session', async () => {
    let authCallback: ((event: string, session: unknown) => void) | null = null;
    onAuthStateChange.mockImplementation((callback: (event: string, session: unknown) => void) => {
      authCallback = callback;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    });
    mockReadLastIdentity.mockResolvedValue('cached-user');
    getSession.mockResolvedValue({ data: { session: null } });
    const client = makeClient();
    const clearCache = jest.spyOn(client, 'clear');

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      authCallback?.('SIGNED_OUT', null);
    });

    expect(result.current.hasLocalIdentity).toBe(true);
    expect(mockSetCurrentUserId).not.toHaveBeenCalledWith(null);
    expect(mockClearLastIdentity).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();
  });

  it('clears the cached identity on account deletion', async () => {
    const { deleteUserLocalData } = require('../../../lib/db/queries');
    mockReadLastIdentity.mockResolvedValue('cached-user');
    getSession.mockResolvedValue({ data: { session: null } });
    mockGetCurrentUserId.mockReturnValue('cached-user');
    deleteUserLocalData.mockResolvedValue([]);
    const client = makeClient();

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      const response = await result.current.deleteAccount();
      expect(response.error).toBeNull();
    });

    expect(rpc).toHaveBeenCalledWith('delete_user_account');
    expect(deleteUserLocalData).toHaveBeenCalledWith('cached-user');
    expect(mockClearLastIdentity).toHaveBeenCalled();
    expect(mockSetCurrentUserId).toHaveBeenLastCalledWith(null);
    expect(result.current.hasLocalIdentity).toBe(false);
  });

  it('sets the scope mirror before unblocking on a restored session', async () => {
    const { claimLegacyRows, repairRoutineTargetDefaults } = require('../../../lib/db/queries');
    getSession.mockResolvedValue({ data: { session: { user: { id: 'user-a' } } } });
    const client = makeClient();

    const { result } = await renderHook(() => useAuth(), { wrapper: makeWrapper(client) });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.user?.id).toBe('user-a');
    expect(result.current.hasLocalIdentity).toBe(true);
    expect(mockSetCurrentUserId).toHaveBeenCalledWith('user-a');
    expect(mockWriteLastIdentity).toHaveBeenCalledWith('user-a');
    expect(claimLegacyRows).toHaveBeenCalled();
    // The per-account repair runs in the same gated block, after the backfill.
    expect(repairRoutineTargetDefaults).toHaveBeenCalled();
  });
});
