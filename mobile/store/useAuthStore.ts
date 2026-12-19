import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types';

const PROFILE_CACHE_KEY = 'techstood_cached_profile_v1';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  unreadNotifications: number;
  isLoading: boolean;
  setSession: (session: Session | null) => void;
  setProfile: (profile: Profile | null) => void;
  setUnreadNotifications: (count: number) => void;
  setLoading: (loading: boolean) => void;
  fetchProfile: (
    userId: string,
    authUser?: User | null,
    commitState?: boolean,
  ) => Promise<Profile | null>;
  syncAuthSession: (nextSession: Session | null) => Promise<void>;
  refreshUnreadNotifications: (userId: string) => Promise<void>;
  signOut: () => Promise<void>;
  reset: () => void;
}

let activeAuthEpoch = 0;

const buildFallbackProfile = (user: User): Profile => {
  const meta = (user.user_metadata ?? {}) as {
    full_name?: string;
    phone?: string;
  };
  return {
    id: user.id,
    full_name: meta.full_name ?? '',
    email: user.email ?? '',
    phone: user.phone ?? meta.phone ?? null,
    avatar_url: null,
    role: 'student',
    created_at: user.created_at ?? new Date().toISOString(),
  };
};

const readCachedProfileForUser = async (
  userId: string,
): Promise<Profile | null> => {
  try {
    const raw = await AsyncStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Profile;
    return parsed?.id === userId ? parsed : null;
  } catch {
    return null;
  }
};

const writeCachedProfile = (profile: Profile | null): void => {
  if (!profile) {
    void AsyncStorage.removeItem(PROFILE_CACHE_KEY).catch(() => undefined);
    return;
  }
  void AsyncStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(profile)).catch(
    () => undefined,
  );
};

const withTimeout = <T,>(promise: PromiseLike<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  profile: null,
  unreadNotifications: 0,
  isLoading: true,
  setSession: (session) => set({ session }),
  setProfile: (profile) => {
    writeCachedProfile(profile);
    set({ profile });
  },
  setUnreadNotifications: (unreadNotifications) =>
    set({ unreadNotifications }),
  setLoading: (isLoading) => set({ isLoading }),

  fetchProfile: async (
    userId: string,
    authUser?: User | null,
    commitState = true,
  ) => {
    try {
      const { data, error } = await withTimeout(
        supabase
          .from('profiles')
          .select('id, full_name, email, phone, avatar_url, role, created_at')
          .eq('id', userId)
          .maybeSingle<Profile>(),
        7000,
      );

      if (!error && data) {
        writeCachedProfile(data);
        if (commitState) set({ profile: data });
        return data;
      }
    } catch {
      // Timed out or network hiccup — fall through to cache/fallback
    }

    const cached = await readCachedProfileForUser(userId);
    if (cached) {
      if (commitState) set({ profile: cached });
      return cached;
    }

    const user = authUser ?? get().session?.user ?? null;
    if (user) {
      try {
        const meta = (user.user_metadata ?? {}) as {
          full_name?: string;
          phone?: string;
        };

        const { data: created } = await withTimeout(
          supabase
            .from('profiles')
            .upsert(
              {
                id: user.id,
                full_name: meta.full_name ?? '',
                email: user.email ?? '',
                phone: user.phone ?? meta.phone ?? null,
                role: 'student',
              },
              { onConflict: 'id' },
            )
            .select('id, full_name, email, phone, avatar_url, role, created_at')
            .maybeSingle<Profile>(),
          6000,
        );

        if (created) {
          writeCachedProfile(created);
          if (commitState) set({ profile: created });
          return created;
        }
      } catch {
        // Fall through to safe local fallback profile
      }

      const fallback = buildFallbackProfile(user);
      if (commitState) set({ profile: fallback });
      return fallback;
    }

    return null;
  },

  /**
   * Atomically loads the user profile (using cached profile immediately when available
   * to prevent blank screens) and prevents GoTrue auth-lock deadlocks.
   */
  syncAuthSession: async (nextSession: Session | null) => {
    const myEpoch = ++activeAuthEpoch;

    if (!nextSession?.user) {
      writeCachedProfile(null);
      set({
        session: null,
        profile: null,
        unreadNotifications: 0,
        isLoading: false,
      });
      return;
    }

    const userId = nextSession.user.id;
    const currentProfile = get().profile;
    const cachedProfile =
      currentProfile?.id === userId
        ? currentProfile
        : await readCachedProfileForUser(userId);

    if (myEpoch !== activeAuthEpoch) return;

    // Immediately hydrate with matching cached profile so navigation never stalls on blank
    if (cachedProfile) {
      set({
        session: nextSession,
        profile: cachedProfile,
        isLoading: false,
      });
    }

    const freshProfile = await get().fetchProfile(
      userId,
      nextSession.user,
      false,
    );

    if (myEpoch !== activeAuthEpoch) return;

    set({
      session: nextSession,
      profile: freshProfile ?? cachedProfile ?? buildFallbackProfile(nextSession.user),
      isLoading: false,
    });

    void get().refreshUnreadNotifications(userId);
  },

  refreshUnreadNotifications: async (userId: string) => {
    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false);

      if (!error && typeof count === 'number') {
        set({ unreadNotifications: count });
      }
    } catch {
      // ignore if notifications migration has not run yet
    }
  },

  signOut: async () => {
    activeAuthEpoch += 1;
    writeCachedProfile(null);
    try {
      await supabase.auth.signOut();
    } finally {
      set({
        session: null,
        profile: null,
        unreadNotifications: 0,
        isLoading: false,
      });
    }
  },

  reset: () => {
    activeAuthEpoch += 1;
    writeCachedProfile(null);
    set({
      session: null,
      profile: null,
      unreadNotifications: 0,
      isLoading: false,
    });
  },
}));
