import AsyncStorage from '@react-native-async-storage/async-storage';

// The last Supabase user id that signed in on this device. It is the local
// identity that lets the app open offline, without a live session, while every
// local row stays owned by its account.
const LAST_IDENTITY_KEY = 'forja.last_identity.user_id';

// SecureStore for encrypted storage (production), falling back to AsyncStorage
// in Expo Go where SecureStore isn't available — same lazy-require shape as
// lib/supabase.ts so tests can drive either branch.
let SecureStore: typeof import('expo-secure-store') | null = null;
try {
  SecureStore = require('expo-secure-store');
} catch {
  // Running in Expo Go — SecureStore not available, using AsyncStorage
}

const storage = SecureStore
  ? {
      getItem: async (key: string) => SecureStore.getItemAsync(key),
      setItem: async (key: string, value: string) => SecureStore.setItemAsync(key, value),
      removeItem: async (key: string) => SecureStore.deleteItemAsync(key),
    }
  : {
      // Fallback for Expo Go — not encrypted but functional
      getItem: async (key: string) => AsyncStorage.getItem(key),
      setItem: async (key: string, value: string) => AsyncStorage.setItem(key, value),
      removeItem: async (key: string) => AsyncStorage.removeItem(key),
    };

export async function readLastIdentity(): Promise<string | null> {
  try {
    const value = await storage.getItem(LAST_IDENTITY_KEY);
    return value && value.trim().length > 0 ? value : null;
  } catch {
    // A read failure means we have no cache to seed from; the caller still has
    // to get past `loading` and fall through to the session check.
    return null;
  }
}

export async function writeLastIdentity(userId: string): Promise<void> {
  if (!userId) return;
  await storage.setItem(LAST_IDENTITY_KEY, userId);
}

export async function clearLastIdentity(): Promise<void> {
  await storage.removeItem(LAST_IDENTITY_KEY);
}
