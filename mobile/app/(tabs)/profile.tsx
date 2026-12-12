import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BarChart3,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { UserRole } from '@/types';

const ROLES: UserRole[] = ['student', 'teacher', 'admin'];

export default function ProfileScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const switchRole = useAuthStore((s) => s.switchRole);
  const signOut = useAuthStore((s) => s.signOut);

  const [switching, setSwitching] = useState(false);
  const [adminStats, setAdminStats] = useState<{
    totalCourses: number;
    totalEnrollments: number;
    totalRevenue: number;
  } | null>(null);

  useEffect(() => {
    if (profile?.role !== 'admin') {
      setAdminStats(null);
      return;
    }

    const loadAdminStats = async () => {
      const [{ count: courseCount }, { data: enrollments }] = await Promise.all([
        supabase.from('courses').select('*', { count: 'exact', head: true }),
        supabase
          .from('enrollments')
          .select('course:courses(price)')
          .eq('status', 'active'),
      ]);

      const revenue =
        (enrollments as unknown as Array<{ course: { price: number } | null }>)
          ?.reduce((sum, item) => sum + Number(item.course?.price ?? 0), 0) ??
        0;

      setAdminStats({
        totalCourses: courseCount ?? 0,
        totalEnrollments: enrollments?.length ?? 0,
        totalRevenue: revenue,
      });
    };

    loadAdminStats();
  }, [profile?.role]);

  const handleSwitchRole = async (role: UserRole) => {
    setSwitching(true);
    try {
      const result = await switchRole(role);
      if (!result.persisted) {
        Alert.alert(
          'Local Preview Switched',
          `Switched locally to ${role.toUpperCase()}. Start the backend server to persist role changes in Supabase.`,
        );
      }
    } finally {
      setSwitching(false);
    }
  };

  const initials = (profile?.full_name || profile?.email || 'U')
    .slice(0, 2)
    .toUpperCase();

  return (
    <SafeAreaView className="flex-1 bg-brand-paper" edges={['top']}>
      <View className="border-b border-brand-border bg-white px-4 py-3.5">
        <Text className="text-xl font-extrabold text-brand-ink">Profile</Text>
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
                  {profile?.role ?? 'student'}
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

        {/* Testing Role Switcher */}
        <View className="mt-4 rounded-3xl border border-amber-200 bg-white p-4 shadow-sm">
          <View className="flex-row items-center gap-1.5">
            <Sparkles color="#B45309" size={15} />
            <Text className="text-xs font-extrabold uppercase tracking-wider text-amber-800">
              Role Switcher (Testing)
            </Text>
          </View>
          <Text className="mt-1 text-xs text-brand-muted">
            Switch active role to preview Student, Teacher Studio, or Admin
            dashboards.
          </Text>

          <View className="mt-3 flex-row gap-2">
            {ROLES.map((role) => {
              const active = profile?.role === role;
              return (
                <Pressable
                  key={role}
                  disabled={switching}
                  onPress={() => handleSwitchRole(role)}
                  className={`flex-1 items-center rounded-xl border py-2.5 ${
                    active
                      ? 'border-brand-crimson bg-brand-crimson'
                      : 'border-brand-border bg-slate-50'
                  }`}
                >
                  {switching && active ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text
                      className={`text-xs font-extrabold uppercase ${
                        active ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {role}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>

          {(profile?.role === 'teacher' || profile?.role === 'admin') && (
            <Pressable
              onPress={() => router.push('/studio')}
              className="mt-3 flex-row items-center justify-center gap-2 rounded-xl bg-brand-indigo py-3"
            >
              <UserCheck color="#FFFFFF" size={16} />
              <Text className="text-xs font-extrabold uppercase text-white">
                Open Teacher Studio
              </Text>
            </Pressable>
          )}
        </View>

        {/* Admin Revenue & Enrollment Overview */}
        {profile?.role === 'admin' && adminStats ? (
          <View className="mt-4 rounded-3xl border border-brand-border bg-white p-4 shadow-sm">
            <View className="flex-row items-center gap-1.5">
              <BarChart3 color="#D9232D" size={16} />
              <Text className="text-sm font-extrabold text-brand-ink">
                Admin Platform Overview
              </Text>
            </View>
            <View className="mt-3 flex-row gap-2.5">
              <View className="flex-1 rounded-2xl bg-slate-50 p-3">
                <Text className="text-[10px] font-bold uppercase text-brand-muted">
                  Batches
                </Text>
                <Text className="mt-1 text-lg font-extrabold text-brand-ink">
                  {adminStats.totalCourses}
                </Text>
              </View>
              <View className="flex-1 rounded-2xl bg-slate-50 p-3">
                <Text className="text-[10px] font-bold uppercase text-brand-muted">
                  Enrollments
                </Text>
                <Text className="mt-1 text-lg font-extrabold text-brand-ink">
                  {adminStats.totalEnrollments}
                </Text>
              </View>
              <View className="flex-1 rounded-2xl bg-emerald-50 p-3">
                <Text className="text-[10px] font-bold uppercase text-emerald-700">
                  Revenue
                </Text>
                <Text className="mt-1 text-lg font-extrabold text-brand-success">
                  ₹{adminStats.totalRevenue.toLocaleString('en-IN')}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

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
