import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  CheckCheck,
  ClipboardCheck,
  Megaphone,
  MessageCircleQuestion,
  Radio,
  Video,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { NotificationItem, NotificationType } from '@/types';

const getNotificationIcon = (type: NotificationType) => {
  switch (type) {
    case 'live_started':
      return { icon: Radio, bg: 'bg-red-50', color: '#D9232D' };
    case 'new_lecture':
      return { icon: Video, bg: 'bg-indigo-50', color: '#1E293B' };
    case 'batch_assigned':
      return { icon: BookOpen, bg: 'bg-amber-50', color: '#B45309' };
    case 'doubt_answered':
      return { icon: MessageCircleQuestion, bg: 'bg-emerald-50', color: '#059669' };
    case 'mock_test':
      return { icon: ClipboardCheck, bg: 'bg-purple-50', color: '#7C3AED' };
    default:
      return { icon: Megaphone, bg: 'bg-emerald-50', color: '#059669' };
  }
};

export default function NotificationsScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const refreshUnreadNotifications = useAuthStore(
    (s) => s.refreshUnreadNotifications,
  );

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!profile?.id) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const { data } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60);

      setItems((data as NotificationItem[]) ?? []);
      await refreshUnreadNotifications(profile.id);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.id, refreshUnreadNotifications]);

  useEffect(() => {
    loadNotifications();

    if (!profile?.id) return;
    const channel = supabase
      .channel(`notifications-feed-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
        },
        () => {
          loadNotifications();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadNotifications, profile?.id]);

  const handleMarkAllRead = async () => {
    if (!profile?.id) return;
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', profile.id)
      .eq('is_read', false);

    setItems((prev) => prev.map((item) => ({ ...item, is_read: true })));
    await refreshUnreadNotifications(profile.id);
  };

  const handlePressItem = async (item: NotificationItem) => {
    if (!item.is_read && item.user_id === profile?.id) {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', item.id);
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, is_read: true } : row,
        ),
      );
      if (profile?.id) {
        refreshUnreadNotifications(profile.id);
      }
    }

    if (item.course_id) {
      router.push(`/course/${item.course_id}`);
    }
  };

  const unreadCount = items.filter((i) => !i.is_read).length;

  return (
    <ScreenSafeArea
      className="flex-1 bg-brand-paper"
      edges={['top', 'bottom']}
    >
      <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3.5">
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => router.back()}
            className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
          >
            <ArrowLeft color="#0F172A" size={18} />
          </Pressable>
          <View>
            <Text className="text-lg font-extrabold text-brand-ink">
              Notifications
            </Text>
            <Text className="text-[11px] font-semibold text-brand-muted">
              {unreadCount > 0 ? `${unreadCount} unread alerts` : 'All caught up'}
            </Text>
          </View>
        </View>

        {unreadCount > 0 ? (
          <Pressable
            onPress={handleMarkAllRead}
            className="flex-row items-center gap-1 rounded-xl bg-red-50 px-3 py-2"
          >
            <CheckCheck color="#D9232D" size={14} />
            <Text className="text-xs font-extrabold text-brand-crimson">
              Mark Read
            </Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 36 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadNotifications();
            }}
            tintColor="#D9232D"
          />
        }
      >
        {loading ? (
          <View className="items-center py-12">
            <ActivityIndicator size="large" color="#D9232D" />
          </View>
        ) : items.length === 0 ? (
          <View className="items-center rounded-3xl border border-brand-border bg-white p-8">
            <Bell color="#94A3B8" size={34} />
            <Text className="mt-3 text-base font-extrabold text-brand-ink">
              No Notifications Yet
            </Text>
            <Text className="mt-1 text-center text-xs text-brand-muted">
              Live class alerts, new lectures, and batch assignments will appear
              here in real time.
            </Text>
          </View>
        ) : (
          items.map((item) => {
            const meta = getNotificationIcon(item.type);
            const Icon = meta.icon;
            return (
              <Pressable
                key={item.id}
                onPress={() => handlePressItem(item)}
                className={`mb-2.5 flex-row items-start gap-3 rounded-2xl border p-4 ${
                  item.is_read
                    ? 'border-brand-border bg-white'
                    : 'border-red-200 bg-red-50/40'
                }`}
              >
                <View
                  className={`h-10 w-10 items-center justify-center rounded-xl ${meta.bg}`}
                >
                  <Icon color={meta.color} size={18} />
                </View>
                <View className="flex-1">
                  <View className="flex-row items-center justify-between">
                    <Text className="flex-1 pr-2 text-sm font-extrabold text-brand-ink">
                      {item.title}
                    </Text>
                    {!item.is_read ? (
                      <View className="h-2.5 w-2.5 rounded-full bg-brand-crimson" />
                    ) : null}
                  </View>
                  <Text className="mt-1 text-xs leading-4 text-slate-700">
                    {item.message}
                  </Text>
                  <Text className="mt-1.5 text-[10px] font-semibold text-brand-muted">
                    {new Date(item.created_at).toLocaleString()}
                  </Text>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </ScreenSafeArea>
  );
}
