import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import type { Profile, UserRole } from '@/types';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  setSession: (session: Session | null) => void;
  setProfile: (profile: Profile | null) => void;
  setLoading: (loading: boolean) => void;
  fetchProfile: (userId: string) => Promise<Profile | null>;
  switchRole: (role: UserRole) => Promise<{ persisted: boolean }>;
  signOut: () => Promise<void>;
  reset: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  profile: null,
  isLoading: true,
  setSession: (session) => set({ session }),
  setProfile: (profile) => set({ profile }),
  setLoading: (isLoading) => set({ isLoading }),

  fetchProfile: async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, avatar_url, role, created_at')
      .eq('id', userId)
      .maybeSingle<Profile>();

    if (!error && data) {
      set({ profile: data });
      return data;
    }
    return null;
  },

  switchRole: async (role: UserRole) => {
    const current = get().profile;
    try {
      const res = await api.post<{ profile: Profile }>('/api/auth/switch-role', {
        role,
      });
      set({ profile: res.profile });
      return { persisted: true };
    } catch {
      // Fallback to local role preview if backend is offline
      if (current) {
        set({ profile: { ...current, role } });
      }
      return { persisted: false };
    }
  },

  signOut: async () => {
    await supabase.auth.signOut();
    set({ session: null, profile: null, isLoading: false });
  },

  reset: () => set({ session: null, profile: null, isLoading: false }),
}));
