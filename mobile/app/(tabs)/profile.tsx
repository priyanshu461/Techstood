import React, { useCallback, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Bell,
  CalendarCheck,
  ChevronRight,
  HelpCircle,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export default function ProfileScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const unreadNotifications = useAuthStore((s) => s.unreadNotifications);
  const refreshUnreadNotifications = useAuthStore(
    (s) => s.refreshUnreadNotifications,
  );
  const signOut = useAuthStore((s) => s.signOut);

  const [attendanceSummary, setAttendanceSummary] = useState({
    sessionsAttended: 0,
    totalMinutes: 0,
  });

  useFocusEffect(
    useCallback(() => {
      if (!profile?.id) return;

      refreshUnreadNotifications(profile.id);

      supabase
        .from('session_attendance')
        .select('duration_seconds')
        .eq('user_id', profile.id)
        .then(({ data }) => {
          const rows = (data as Array<{ duration_seconds: number }>) ?? [];
          const totalSecs = rows.reduce(
            (sum, row) => sum + Number(row.duration_seconds ?? 0),
            0,
          );
          setAttendanceSummary({
            sessionsAttended: rows.length,
            totalMinutes: Math.round(totalSecs / 60),
          });
        });
    }, [profile?.id, refreshUnreadNotifications]),
  );

  const initials = (profile?.full_name || profile?.email || 'U')
    .slice(0, 2)
    .toUpperCase();

  const roleLabel =
    profile?.role === 'admin'
      ? 'Super Admin'
      : profile?.role === 'teacher'
        ? 'Faculty / Teacher'
        : 'Student';

  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      <View className="border-b border-brand-border bg-white px-4 py-3.5">
        <Text className="text-xl font-extrabold text-brand-ink">Account</Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      >
        {/* User Identity Card */}
        <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
          <View className="flex-row items-center gap-3.5">
            <View className="h-14 w-14 items-center justify-center rounded-2xl bg-brand-crimson">
              <Text className="text-lg font-extrabold text-white">
                {initials}
              </Text>
            </View>
            <View className="flex-1">
              <Text className="text-lg font-extrabold text-brand-ink">
                {profile?.full_name || 'TechStood Learner'}
              </Text>
              <View className="mt-1 self-start rounded-full bg-red-50 px-2.5 py-0.5">
                <Text className="text-[11px] font-extrabold uppercase text-brand-crimson">
                  {roleLabel}
                </Text>
              </View>
            </View>
          </View>

          <View className="mt-4 gap-2 border-t border-slate-100 pt-3">
            <View className="flex-row items-center gap-2">
              <Mail color="#64748B" size={14} />
              <Text className="text-xs font-medium text-brand-muted">
                {profile?.email ?? '—'}
              </Text>
            </View>
            {profile?.phone ? (
              <View className="flex-row items-center gap-2">
                <Phone color="#64748B" size={14} />
                <Text className="text-xs font-medium text-brand-muted">
                  {profile.phone}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Attendance Summary */}
        <View className="mt-4 flex-row gap-3">
          <View className="flex-1 rounded-2xl border border-brand-border bg-white p-4">
            <View className="flex-row items-center gap-1.5">
              <CalendarCheck color="#059669" size={15} />
              <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                Classes Attended
              </Text>
            </View>
            <Text className="mt-1.5 text-2xl font-extrabold text-brand-ink">
              {attendanceSummary.sessionsAttended}
            </Text>
          </View>
          <View className="flex-1 rounded-2xl border border-brand-border bg-white p-4">
            <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
              Live Watch Time
            </Text>
            <Text className="mt-1.5 text-2xl font-extrabold text-brand-indigo">
              {attendanceSummary.totalMinutes} mins
            </Text>
          </View>
        </View>

        {/* Account Menu */}
        <View className="mt-4 overflow-hidden rounded-3xl border border-brand-border bg-white shadow-sm">
          <Pressable
            onPress={() => router.push('/notifications' as Href)}
            className="flex-row items-center justify-between border-b border-slate-100 p-4"
          >
            <View className="flex-row items-center gap-3">
              <View className="h-9 w-9 items-center justify-center rounded-xl bg-red-50">
                <Bell color="#D9232D" size={18} />
              </View>
              <View>
                <Text className="text-sm font-extrabold text-brand-ink">
                  Notifications
                </Text>
                <Text className="text-[11px] text-brand-muted">
                  Live class alerts, batch updates & notes
                </Text>
              </View>
            </View>
            <View className="flex-row items-center gap-2">
              {unreadNotifications > 0 ? (
                <View className="rounded-full bg-brand-crimson px-2 py-0.5">
                  <Text className="text-[10px] font-extrabold text-white">
                    {unreadNotifications}
                  </Text>
                </View>
              ) : null}
              <ChevronRight color="#94A3B8" size={18} />
            </View>
          </Pressable>

          <Pressable
            onPress={() =>
              Alert.alert(
                'TechStood Support',
                'For batch access, payment help, or faculty onboarding, contact support@techstood.in.',
              )
            }
            className="flex-row items-center justify-between p-4"
          >
            <View className="flex-row items-center gap-3">
              <View className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100">
                <HelpCircle color="#1E293B" size={18} />
              </View>
              <View>
                <Text className="text-sm font-extrabold text-brand-ink">
                  Help & Support
                </Text>
                <Text className="text-[11px] text-brand-muted">
                  Batch queries, payments & technical help
                </Text>
              </View>
            </View>
            <ChevronRight color="#94A3B8" size={18} />
          </Pressable>
        </View>

        {/* Security & Sign Out */}
        <View className="mt-4 rounded-3xl border border-brand-border bg-white p-4 shadow-sm">
          <View className="mb-3 flex-row items-center gap-2">
            <ShieldCheck color="#059669" size={16} />
            <Text className="text-xs font-semibold text-brand-muted">
              Anti-piracy watermark & screen capture guard active on media
              screens.
            </Text>
          </View>
          <Pressable
            onPress={signOut}
            className="flex-row items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-3.5"
          >
            <LogOut color="#D9232D" size={16} />
            <Text className="text-xs font-extrabold uppercase tracking-wider text-brand-crimson">
              Sign Out
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
