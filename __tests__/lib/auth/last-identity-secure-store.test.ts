jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import {
  clearLastIdentity,
  readLastIdentity,
  writeLastIdentity,
} from '../../../lib/auth/last-identity';

const getItemAsync = SecureStore.getItemAsync as jest.Mock;
const setItemAsync = SecureStore.setItemAsync as jest.Mock;
const deleteItemAsync = SecureStore.deleteItemAsync as jest.Mock;

describe('last-identity (SecureStore)', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    jest.clearAllMocks();
    store = new Map();
    getItemAsync.mockImplementation(async (key: string) => store.get(key) ?? null);
    setItemAsync.mockImplementation(async (key: string, value: string) => {
      store.set(key, value);
    });
    deleteItemAsync.mockImplementation(async (key: string) => {
      store.delete(key);
    });
  });

  it('returns null when nothing has been persisted', async () => {
    await expect(readLastIdentity()).resolves.toBeNull();
    expect(getItemAsync).toHaveBeenCalled();
  });

  it('persists and reads the last signed-in user id', async () => {
    await writeLastIdentity('user-a');
    expect(setItemAsync).toHaveBeenCalledWith(expect.any(String), 'user-a');
    await expect(readLastIdentity()).resolves.toBe('user-a');
  });

  it('clears the stored identity', async () => {
    await writeLastIdentity('user-a');
    await clearLastIdentity();
    expect(deleteItemAsync).toHaveBeenCalledWith(expect.any(String));
    await expect(readLastIdentity()).resolves.toBeNull();
  });
});
