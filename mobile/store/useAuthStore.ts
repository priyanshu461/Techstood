import { create } from 'zustand';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types';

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

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  profile: null,
  unreadNotifications: 0,
  isLoading: true,
  setSession: (session) => set({ session }),
  setProfile: (profile) => set({ profile }),
  setUnreadNotifications: (unreadNotifications) =>
    set({ unreadNotifications }),
  setLoading: (isLoading) => set({ isLoading }),

  fetchProfile: async (
    userId: string,
    authUser?: User | null,
    commitState = true,
  ) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, avatar_url, role, created_at')
      .eq('id', userId)
      .maybeSingle<Profile>();

    if (!error && data) {
      if (commitState) set({ profile: data });
      return data;
    }

    const user = authUser ?? get().session?.user ?? null;
    if (user) {
      const meta = (user.user_metadata ?? {}) as {
        full_name?: string;
        phone?: string;
      };

      const { data: created } = await supabase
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
        .maybeSingle<Profile>();

      if (created) {
        if (commitState) set({ profile: created });
        return created;
      }

      const fallback: Profile = {
        id: user.id,
        full_name: meta.full_name ?? '',
        email: user.email ?? '',
        phone: user.phone ?? meta.phone ?? null,
        avatar_url: null,
        role: 'student',
        created_at: user.created_at ?? new Date().toISOString(),
      };
      if (commitState) set({ profile: fallback });
      return fallback;
    }

    return null;
  },

  /**
   * Atomically loads the user profile BEFORE committing `session` to state so
   * role-based tabs/dashboards never mount half-hydrated or flash/blank after login.
   */
  syncAuthSession: async (nextSession: Session | null) => {
    if (!nextSession?.user) {
      set({
        session: null,
        profile: null,
        unreadNotifications: 0,
        isLoading: false,
      });
      return;
    }

    const resolvedProfile = await get().fetchProfile(
      nextSession.user.id,
      nextSession.user,
      false,
    );

    set({
      session: nextSession,
      profile: resolvedProfile,
      isLoading: false,
    });

    void get().refreshUnreadNotifications(nextSession.user.id);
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
    await supabase.auth.signOut();
    set({
      session: null,
      profile: null,
      unreadNotifications: 0,
      isLoading: false,
    });
  },

  reset: () =>
    set({
      session: null,
      profile: null,
      unreadNotifications: 0,
      isLoading: false,
    }),
}));
