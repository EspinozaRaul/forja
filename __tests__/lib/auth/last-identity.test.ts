// Force `require('expo-secure-store')` to fail, as it does in Expo Go, so this
// suite exercises the AsyncStorage fallback branch. The SecureStore branch is
// covered in last-identity-secure-store.test.ts.
jest.mock('expo-secure-store', () => {
  throw new Error('SecureStore not available');
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearLastIdentity,
  readLastIdentity,
  writeLastIdentity,
} from '../../../lib/auth/last-identity';
describe('last-identity (AsyncStorage fallback)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  afterEach(async () => {
    await AsyncStorage.clear();
  });

  it('returns null when nothing has been persisted', async () => {
    await expect(readLastIdentity()).resolves.toBeNull();
  });

  it('persists and reads the last signed-in user id', async () => {
    await writeLastIdentity('user-a');
    await expect(readLastIdentity()).resolves.toBe('user-a');
  });

  it('overwrites the previous identity when another user signs in', async () => {
    await writeLastIdentity('user-a');
    await writeLastIdentity('user-b');
    await expect(readLastIdentity()).resolves.toBe('user-b');
  });

  it('clears the stored identity', async () => {
    await writeLastIdentity('user-a');
    await clearLastIdentity();
    await expect(readLastIdentity()).resolves.toBeNull();
  });

  it('treats a storage read failure as no cached identity', async () => {
    const spy = jest
      .spyOn(AsyncStorage, 'getItem')
      .mockRejectedValueOnce(new Error('storage exploded'));
    await expect(readLastIdentity()).resolves.toBeNull();
    spy.mockRestore();
  });
});
