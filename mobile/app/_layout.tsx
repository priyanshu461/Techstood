import '../global.css';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';
import { PermissionsPromptModal } from '@/components/PermissionsPromptModal';
import { hasShownPermissionsPrompt } from '@/lib/permissions';
import { initPwaSupport } from '@/lib/pwa';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export default function RootLayout() {
  const session = useAuthStore((s) => s.session);
  const isLoading = useAuthStore((s) => s.isLoading);
  const setSession = useAuthStore((s) => s.setSession);
  const setProfile = useAuthStore((s) => s.setProfile);
  const setLoading = useAuthStore((s) => s.setLoading);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const refreshUnreadNotifications = useAuthStore(
    (s) => s.refreshUnreadNotifications,
  );

  const [showPermissionsModal, setShowPermissionsModal] = useState(false);

  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    initPwaSupport();
    void hasShownPermissionsPrompt().then((alreadyShown) => {
      if (!alreadyShown) {
        setShowPermissionsModal(true);
      }
    });
  }, []);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      try {
        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession();

        if (!active) return;
        setSession(initialSession);
        if (initialSession?.user) {
          await Promise.all([
            fetchProfile(initialSession.user.id, initialSession.user),
            refreshUnreadNotifications(initialSession.user.id),
          ]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    bootstrap();

    const { data: listener } = supabase.auth.onAuthStateChange(
      async (_event, nextSession) => {
        setSession(nextSession);
        if (nextSession?.user) {
          await Promise.all([
            fetchProfile(nextSession.user.id, nextSession.user),
            refreshUnreadNotifications(nextSession.user.id),
          ]);
        } else {
          setProfile(null);
        }
      },
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [
    fetchProfile,
    refreshUnreadNotifications,
    setLoading,
    setProfile,
    setSession,
  ]);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    if (!session && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (session && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [isLoading, router, segments, session]);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-brand-paper">
        <ActivityIndicator size="large" color="#D9232D" />
      </View>
    );
  }

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <StatusBar style="dark" backgroundColor="#FFFFFF" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="course/[courseId]" />
        <Stack.Screen name="course/player" />
        <Stack.Screen name="course/test/[testId]" />
        <Stack.Screen name="classroom/[sessionId]" />
        <Stack.Screen name="studio/index" />
        <Stack.Screen name="notifications/index" />
        <Stack.Screen name="free-material/index" />
        <Stack.Screen name="edit-profile/index" />
        <Stack.Screen name="settings/index" />
        <Stack.Screen name="legal/index" />
      </Stack>
      <PermissionsPromptModal
        visible={showPermissionsModal}
        onDismiss={() => setShowPermissionsModal(false)}
      />
    </SafeAreaProvider>
  );
}
