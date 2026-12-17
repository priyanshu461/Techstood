import React, { useCallback, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import {
  Bell,
  CalendarCheck,
  ChevronRight,
  Download,
  Gift,
  Globe,
  LogOut,
  Mail,
  Phone,
  Settings,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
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
    <ResponsiveShell
      title="Account & Preferences"
      subtitle="Manage your profile, downloads, permissions & support"
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
      >
        <View className="mx-auto w-full max-w-3xl">
          {/* User Identity Card */}
          <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1 flex-row items-center gap-3.5">
                {profile?.avatar_url ? (
                  <Image
                    source={{ uri: profile.avatar_url }}
                    style={{ width: 56, height: 56, borderRadius: 16 }}
                    resizeMode="cover"
                    className="h-14 w-14 rounded-2xl bg-slate-200"
                  />
                ) : (
                  <View className="h-14 w-14 items-center justify-center rounded-2xl bg-brand-crimson">
                    <Text className="text-lg font-extrabold text-white">
                      {initials}
                    </Text>
                  </View>
                )}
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

              <Pressable
                onPress={() => router.push('/edit-profile' as Href)}
                className="rounded-xl border border-brand-border bg-slate-50 px-3.5 py-2"
              >
                <Text className="text-xs font-extrabold text-brand-ink">
                  Edit
                </Text>
              </Pressable>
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
            {[
              {
                title: 'Edit Profile & Photo',
                subtitle: 'Update full name, phone number & profile picture',
                href: '/edit-profile',
                icon: UserCheck,
                bg: 'bg-indigo-50',
                color: '#4F46E5',
              },
              {
                title: 'Offline Downloads & PDFs',
                subtitle: 'Manage saved notes for offline study',
                href: '/(tabs)/notes',
                icon: Download,
                bg: 'bg-emerald-50',
                color: '#059669',
              },
              {
                title: 'Free Study Material',
                subtitle: 'Access open demo classes & starter PDFs',
                href: '/free-material',
                icon: Gift,
                bg: 'bg-amber-50',
                color: '#D97706',
              },
              {
                title: 'Notifications',
                subtitle: 'Live class alerts, batch updates & notes',
                href: '/notifications',
                icon: Bell,
                bg: 'bg-red-50',
                color: '#D9232D',
                badge: unreadNotifications,
              },
              {
                title: 'Settings & App Permissions',
                subtitle: 'Notifications, camera, microphone & photos access',
                href: '/settings',
                icon: Settings,
                bg: 'bg-slate-100',
                color: '#1E293B',
              },
              {
                title: 'Connect With Us',
                subtitle: 'WhatsApp, Telegram, YouTube & official support',
                href: '/legal?tab=connect',
                icon: Globe,
                bg: 'bg-sky-50',
                color: '#0284C7',
              },
              {
                title: 'Privacy Policy & Terms',
                subtitle: 'Platform rules & data protection commitment',
                href: '/legal?tab=privacy',
                icon: Shield,
                bg: 'bg-slate-100',
                color: '#334155',
              },
            ].map((item, idx, arr) => {
              const IconComp = item.icon;
              return (
                <Pressable
                  key={item.title}
                  onPress={() => router.push(item.href as Href)}
                  className={`flex-row items-center justify-between p-4 ${
                    idx < arr.length - 1 ? 'border-b border-slate-100' : ''
                  }`}
                >
                  <View className="flex-1 flex-row items-center gap-3 pr-2">
                    <View
                      className={`h-9 w-9 items-center justify-center rounded-xl ${item.bg}`}
                    >
                      <IconComp color={item.color} size={18} />
                    </View>
                    <View className="flex-1">
                      <Text className="text-sm font-extrabold text-brand-ink">
                        {item.title}
                      </Text>
                      <Text className="text-[11px] text-brand-muted">
                        {item.subtitle}
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row items-center gap-2">
                    {item.badge && item.badge > 0 ? (
                      <View className="rounded-full bg-brand-crimson px-2 py-0.5">
                        <Text className="text-[10px] font-extrabold text-white">
                          {item.badge}
                        </Text>
                      </View>
                    ) : null}
                    <ChevronRight color="#94A3B8" size={18} />
                  </View>
                </Pressable>
              );
            })}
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
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}
