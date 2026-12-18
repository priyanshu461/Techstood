import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  ExternalLink,
  Globe,
  Mail,
  MessageCircle,
  Send,
  Shield,
  Youtube,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { supabase } from '@/lib/supabase';
import { openSafeExternalUrl } from '@/lib/urlSafety';
import type { AppSettings } from '@/types';

const DEFAULT_PRIVACY =
  'TechStood respects your privacy. Account details, enrollment history, and live attendance records are encrypted in transit and stored securely to deliver your courses, issue study materials, and protect anti-piracy rights.';

const DEFAULT_TERMS =
  'Course enrollments grant a single-user, non-transferable license for personal exam preparation. Screen recording, sharing credentials, or redistributing protected video streams and PDFs is strictly prohibited.';

export default function LegalAndConnectScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState<'connect' | 'privacy' | 'terms'>(
    params.tab === 'privacy'
      ? 'privacy'
      : params.tab === 'terms'
        ? 'terms'
        : 'connect',
  );
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSettings = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('app_settings')
        .select('*')
        .eq('id', 'default')
        .maybeSingle<AppSettings>();
      setSettings(data ?? null);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadSettings();
    }, [loadSettings]),
  );

  const openExternal = async (url: string | null | undefined) => {
    await openSafeExternalUrl(url);
  };

  const socialChannels = [
    {
      label: 'Official WhatsApp Support',
      value: settings?.whatsapp_url,
      icon: MessageCircle,
      color: '#16A34A',
      bg: 'bg-emerald-50',
    },
    {
      label: 'Telegram Study Channel',
      value: settings?.telegram_url,
      icon: Send,
      color: '#0284C7',
      bg: 'bg-sky-50',
    },
    {
      label: 'YouTube Learning Channel',
      value: settings?.youtube_url,
      icon: Youtube,
      color: '#DC2626',
      bg: 'bg-red-50',
    },
    {
      label: 'Instagram Community',
      value: settings?.instagram_url,
      icon: Globe,
      color: '#DB2777',
      bg: 'bg-pink-50',
    },
    {
      label: 'Official Website',
      value: settings?.website_url,
      icon: Globe,
      color: '#4F46E5',
      bg: 'bg-indigo-50',
    },
  ].filter((item) => Boolean(item.value));

  return (
    <ResponsiveShell
      title="Connect & Legal"
      subtitle="Official support channels, privacy policy & terms"
      rightSlot={
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl bg-slate-100"
        >
          <ArrowLeft color="#0F172A" size={18} />
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View className="mx-auto w-full max-w-3xl">
          <View className="flex-row gap-2">
            {(
              [
                ['connect', 'Connect With Us'],
                ['privacy', 'Privacy Policy'],
                ['terms', 'Terms of Service'],
              ] as const
            ).map(([id, label]) => (
              <Pressable
                key={id}
                onPress={() => setActiveTab(id)}
                className={`flex-1 items-center rounded-xl py-2.5 ${
                  activeTab === id ? 'bg-brand-crimson' : 'bg-white border border-slate-200'
                }`}
              >
                <Text
                  className={`text-xs font-extrabold ${
                    activeTab === id ? 'text-white' : 'text-slate-700'
                  }`}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>

          {loading ? (
            <View className="items-center py-12">
              <ActivityIndicator color="#D9232D" />
            </View>
          ) : activeTab === 'connect' ? (
            <View className="mt-4 rounded-3xl border border-slate-200 bg-white p-5">
              <Text className="text-base font-extrabold text-brand-ink">
                {settings?.platform_name || 'TechStood Learning'}
              </Text>
              <Text className="mt-1 text-xs text-slate-500">
                {settings?.tagline || 'Reach our support and student community channels.'}
              </Text>

              {settings?.support_email ? (
                <Pressable
                  onPress={() => openExternal(`mailto:${settings.support_email}`)}
                  className="mt-4 flex-row items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3.5"
                >
                  <View className="flex-row items-center gap-3">
                    <View className="h-9 w-9 items-center justify-center rounded-xl bg-white">
                      <Mail color="#D9232D" size={17} />
                    </View>
                    <View>
                      <Text className="text-xs font-extrabold text-brand-ink">
                        Support Email
                      </Text>
                      <Text className="text-[11px] text-slate-500">
                        {settings.support_email}
                      </Text>
                    </View>
                  </View>
                  <ExternalLink color="#64748B" size={15} />
                </Pressable>
              ) : null}

              <View className="mt-3 gap-2.5">
                {socialChannels.length === 0 ? (
                  <Text className="text-xs text-slate-500">
                    Admin has not added external social URLs yet. Configure them
                    in Admin Console -&gt; Site & Links.
                  </Text>
                ) : (
                  socialChannels.map((channel) => {
                    const IconComp = channel.icon;
                    return (
                      <Pressable
                        key={channel.label}
                        onPress={() => openExternal(channel.value)}
                        className="flex-row items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3.5"
                      >
                        <View className="flex-row items-center gap-3">
                          <View
                            className={`h-9 w-9 items-center justify-center rounded-xl ${channel.bg}`}
                          >
                            <IconComp color={channel.color} size={17} />
                          </View>
                          <View>
                            <Text className="text-xs font-extrabold text-brand-ink">
                              {channel.label}
                            </Text>
                            <Text
                              numberOfLines={1}
                              className="text-[11px] text-slate-500"
                            >
                              {channel.value}
                            </Text>
                          </View>
                        </View>
                        <ExternalLink color="#64748B" size={15} />
                      </Pressable>
                    );
                  })
                )}
              </View>
            </View>
          ) : activeTab === 'privacy' ? (
            <View className="mt-4 rounded-3xl border border-slate-200 bg-white p-5">
              <View className="flex-row items-center gap-2">
                <Shield color="#D9232D" size={18} />
                <Text className="text-base font-extrabold text-brand-ink">
                  Privacy Policy
                </Text>
              </View>
              <Text className="mt-3 text-xs leading-6 text-slate-700">
                {settings?.privacy_policy || DEFAULT_PRIVACY}
              </Text>
            </View>
          ) : (
            <View className="mt-4 rounded-3xl border border-slate-200 bg-white p-5">
              <View className="flex-row items-center gap-2">
                <Shield color="#D9232D" size={18} />
                <Text className="text-base font-extrabold text-brand-ink">
                  Terms of Service
                </Text>
              </View>
              <Text className="mt-3 text-xs leading-6 text-slate-700">
                {settings?.terms_of_service || DEFAULT_TERMS}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </ResponsiveShell>
  );
}
