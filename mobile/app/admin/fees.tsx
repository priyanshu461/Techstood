import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Download, IndianRupee, Search, Users } from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { downloadOrShareInvoice } from '@/lib/invoiceGenerator';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course } from '@/types';

interface FeeEnrollmentRow {
  id: string;
  user_id: string;
  course_id: string;
  enrolled_at: string;
  expires_at?: string | null;
  status: string;
  paid_amount?: number | null;
  coupon_code?: string | null;
  student?: { full_name?: string | null; email?: string | null } | null;
  course?: Pick<Course, 'id' | 'title' | 'price'> | null;
}

const FISCAL_MONTHS = [
  { idx: 3, label: 'Apr' },
  { idx: 4, label: 'May' },
  { idx: 5, label: 'Jun' },
  { idx: 6, label: 'Jul' },
  { idx: 7, label: 'Aug' },
  { idx: 8, label: 'Sep' },
  { idx: 9, label: 'Oct' },
  { idx: 10, label: 'Nov' },
  { idx: 11, label: 'Dec' },
  { idx: 0, label: 'Jan' },
  { idx: 1, label: 'Feb' },
  { idx: 2, label: 'Mar' },
] as const;

export default function AdminFeesScreen() {
  const profile = useAuthStore((s) => s.profile);
  const [rows, setRows] = useState<FeeEnrollmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');

  const loadFees = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('enrollments')
        .select(
          'id, user_id, course_id, enrolled_at, expires_at, status, paid_amount, coupon_code, student:profiles!enrollments_user_id_fkey(full_name, email), course:courses!enrollments_course_id_fkey(id, title, price)',
        )
        .order('enrolled_at', { ascending: false })
        .limit(500);

      if (error) {
        // Safe fallback if optional columns aren't present
        const fb = await supabase
          .from('enrollments')
          .select(
            'id, user_id, course_id, enrolled_at, status, course:courses(id, title, price)',
          )
          .order('enrolled_at', { ascending: false })
          .limit(500);
        setRows((fb.data as unknown as FeeEnrollmentRow[]) ?? []);
      } else {
        setRows((data as unknown as FeeEnrollmentRow[]) ?? []);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadFees();
  }, [loadFees]);

  const courseOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      if (r.course?.id) map.set(r.course.id, r.course.title);
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [rows]);

  const stats = useMemo(() => {
    let totalExpected = 0;
    let totalCollected = 0;
    let paidCount = 0;
    const byMonth: Record<number, number> = {};

    for (const r of rows) {
      const price = Math.max(0, Number(r.course?.price ?? 0));
      const paid =
        typeof r.paid_amount === 'number'
          ? Math.max(0, r.paid_amount)
          : price;
      totalExpected += price;
      totalCollected += paid;
      if (paid > 0 || price === 0) paidCount++;

      const m = new Date(r.enrolled_at).getMonth();
      byMonth[m] = (byMonth[m] ?? 0) + paid;
    }

    const pending = Math.max(0, totalExpected - totalCollected);
    const pct =
      totalExpected > 0
        ? Math.min(100, Math.round((totalCollected / totalExpected) * 100))
        : 100;
    const maxMonth = Math.max(1, ...Object.values(byMonth));

    return {
      totalExpected,
      totalCollected,
      pending,
      paidCount,
      pct,
      byMonth,
      maxMonth,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (courseFilter !== 'all' && r.course_id !== courseFilter) return false;
      if (q) {
        const sName = (r.student?.full_name ?? '').toLowerCase();
        const sEmail = (r.student?.email ?? '').toLowerCase();
        const cName = (r.course?.title ?? '').toLowerCase();
        if (!sName.includes(q) && !sEmail.includes(q) && !cName.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [courseFilter, rows, searchQuery]);

  if (profile?.role !== 'admin') {
    return (
      <ResponsiveShell title="Fee & Revenue Center">
        <View className="flex-1 items-center justify-center p-8">
          <Text className="text-base font-extrabold text-brand-ink">
            Admin Access Only
          </Text>
        </View>
      </ResponsiveShell>
    );
  }

  return (
    <ResponsiveShell
      title="Fee & Revenue Center"
      subtitle="Live course enrollments, collections & downloadable receipts"
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadFees();
            }}
            tintColor="#D9232D"
          />
        }
      >
        <View className="mx-auto w-full max-w-6xl gap-4">
          {/* KPI Cards */}
          <View className="flex-row flex-wrap gap-3">
            {[
              {
                label: 'Total Expected',
                value: `₹${stats.totalExpected.toLocaleString('en-IN')}`,
                sub: 'Curriculum list value',
                color: '#1D4ED8',
                bg: '#EFF6FF',
              },
              {
                label: 'Total Collected',
                value: `₹${stats.totalCollected.toLocaleString('en-IN')}`,
                sub: `${stats.pct}% collected`,
                color: '#059669',
                bg: '#ECFDF5',
              },
              {
                label: 'Discounts / Pending',
                value: `₹${stats.pending.toLocaleString('en-IN')}`,
                sub: 'Coupons & remaining',
                color: '#B45309',
                bg: '#FFFBEB',
              },
              {
                label: 'Active Enrollments',
                value: String(rows.length),
                sub: `${stats.paidCount} confirmed`,
                color: '#0F172A',
                bg: '#FFFFFF',
              },
            ].map((k) => (
              <View
                key={k.label}
                style={{ backgroundColor: k.bg }}
                className="min-w-[160px] flex-1 rounded-2xl border border-brand-border p-4 shadow-sm"
              >
                <Text className="text-[10px] font-extrabold uppercase text-slate-500">
                  {k.label}
                </Text>
                <Text
                  style={{ color: k.color }}
                  className="mt-1 text-2xl font-extrabold"
                >
                  {k.value}
                </Text>
                <Text className="mt-0.5 text-[11px] font-semibold text-slate-500">
                  {k.sub}
                </Text>
              </View>
            ))}
          </View>

          {/* 12-Month Collection Timeline */}
          <View className="rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
            <View className="mb-3 flex-row items-center justify-between">
              <View>
                <Text className="text-sm font-extrabold text-brand-ink">
                  Monthly Fee Collection Timeline (Apr – Mar)
                </Text>
                <Text className="text-[11px] text-brand-muted">
                  Live totals calculated from active Supabase enrollments
                </Text>
              </View>
              <IndianRupee color="#059669" size={18} />
            </View>

            <View className="flex-row flex-wrap gap-2">
              {FISCAL_MONTHS.map((m) => {
                const amt = stats.byMonth[m.idx] ?? 0;
                const widthPct = Math.round((amt / stats.maxMonth) * 100);
                return (
                  <View
                    key={m.label}
                    className="min-w-[92px] flex-1 rounded-xl border border-slate-100 bg-slate-50 p-2.5"
                  >
                    <Text className="text-center text-[10px] font-extrabold text-slate-500">
                      {m.label}
                    </Text>
                    <View className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <View
                        style={{
                          width: `${amt > 0 ? Math.max(8, widthPct) : 0}%`,
                        }}
                        className="h-full rounded-full bg-emerald-600"
                      />
                    </View>
                    <Text className="mt-1.5 text-center text-[11px] font-extrabold text-brand-ink">
                      ₹{amt.toLocaleString('en-IN')}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Search & Filter */}
          <View className="rounded-2xl border border-brand-border bg-white p-3.5 shadow-sm">
            <View className="flex-row items-center rounded-xl border border-brand-border bg-slate-50 px-3">
              <Search color="#64748B" size={16} />
              <TextInput
                className="ml-2 flex-1 py-2 text-sm font-medium text-brand-ink"
                placeholder="Search student name, email, or batch..."
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="mt-2.5"
              contentContainerStyle={{ gap: 6 }}
            >
              <Pressable
                onPress={() => setCourseFilter('all')}
                className={`rounded-full border px-3 py-1 ${
                  courseFilter === 'all'
                    ? 'border-brand-indigo bg-brand-indigo'
                    : 'border-brand-border bg-slate-50'
                }`}
              >
                <Text
                  className={`text-[11px] font-bold ${
                    courseFilter === 'all' ? 'text-white' : 'text-slate-700'
                  }`}
                >
                  All Courses
                </Text>
              </Pressable>
              {courseOptions.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setCourseFilter(c.id)}
                  className={`rounded-full border px-3 py-1 ${
                    courseFilter === c.id
                      ? 'border-brand-indigo bg-brand-indigo'
                      : 'border-brand-border bg-slate-50'
                  }`}
                >
                  <Text
                    className={`text-[11px] font-bold ${
                      courseFilter === c.id ? 'text-white' : 'text-slate-700'
                    }`}
                  >
                    {c.title}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          {/* Student Fee Records */}
          {loading ? (
            <View className="items-center py-12">
              <ActivityIndicator size="large" color="#D9232D" />
            </View>
          ) : filteredRows.length === 0 ? (
            <View className="items-center rounded-3xl border border-brand-border bg-white p-10">
              <Users color="#94A3B8" size={32} />
              <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                No Fee Records Found
              </Text>
            </View>
          ) : (
            <View className="gap-2.5">
              {filteredRows.map((r) => {
                const price = Math.max(0, Number(r.course?.price ?? 0));
                const paid =
                  typeof r.paid_amount === 'number'
                    ? Math.max(0, r.paid_amount)
                    : price;
                const dateLabel = new Date(r.enrolled_at).toLocaleDateString(
                  'en-IN',
                  { day: 'numeric', month: 'short', year: 'numeric' },
                );
                const invNo = `TS-${r.id.slice(0, 8).toUpperCase()}`;

                return (
                  <View
                    key={r.id}
                    className="flex-row flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                  >
                    <View className="min-w-[200px] flex-1">
                      <Text className="text-sm font-extrabold text-brand-ink">
                        {r.student?.full_name || 'Enrolled Learner'}
                      </Text>
                      <Text className="text-[11px] text-slate-500">
                        {r.student?.email || r.user_id.slice(0, 8)} •{' '}
                        {r.course?.title || 'Batch'}
                      </Text>
                      <Text className="mt-0.5 text-[10px] font-bold text-slate-400">
                        {invNo} • {dateLabel}
                        {r.coupon_code ? ` • Coupon: ${r.coupon_code}` : ''}
                      </Text>
                    </View>

                    <View className="flex-row items-center gap-3">
                      <View className="items-end">
                        <Text className="text-sm font-extrabold text-brand-success">
                          {paid === 0
                            ? 'FREE'
                            : `₹${paid.toLocaleString('en-IN')}`}
                        </Text>
                        <Text className="text-[10px] text-slate-400">
                          List: ₹{price.toLocaleString('en-IN')}
                        </Text>
                      </View>

                      <Pressable
                        onPress={() => {
                          void downloadOrShareInvoice({
                            invoiceNumber: invNo,
                            studentName:
                              r.student?.full_name || 'TechStood Learner',
                            studentEmail: r.student?.email ?? undefined,
                            courseTitle: r.course?.title || 'Batch',
                            amountPaid: paid,
                            validityLabel: 'Course Enrollment',
                            purchasedDate: dateLabel,
                            paymentStatus: paid === 0 ? 'FREE' : 'PAID',
                          }).catch((err) =>
                            Alert.alert(
                              'Error',
                              err instanceof Error
                                ? err.message
                                : 'Could not export receipt.',
                            ),
                          );
                        }}
                        className="flex-row items-center gap-1 rounded-xl bg-slate-100 px-3 py-2"
                      >
                        <Download color="#0F172A" size={13} />
                        <Text className="text-[11px] font-extrabold text-brand-ink">
                          Receipt
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}
