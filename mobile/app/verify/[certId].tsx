import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, CheckCircle2, ShieldAlert } from 'lucide-react-native';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  loadCertRegistryLocal,
  type IssuedCertificateRecord,
} from '@/lib/certificateConfig';
import { supabase } from '@/lib/supabase';

export default function VerifyCertificateScreen() {
  const { certId } = useLocalSearchParams<{ certId: string }>();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<IssuedCertificateRecord | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const cleanId = decodeURIComponent(certId || '').trim().toUpperCase();
        const [regRes, localList] = await Promise.all([
          supabase
            .from('app_settings')
            .select('tagline')
            .eq('id', 'cert_registry')
            .maybeSingle<{ tagline?: string | null }>(),
          loadCertRegistryLocal(),
        ]);

        let list = localList;
        if (regRes.data?.tagline) {
          try {
            const parsed = JSON.parse(
              regRes.data.tagline,
            ) as IssuedCertificateRecord[];
            if (Array.isArray(parsed)) list = parsed;
          } catch {
            // fallback local
          }
        }
        const match =
          list.find((item) => item.id.toUpperCase() === cleanId) ?? null;
        setRecord(match);
      } finally {
        setLoading(false);
      }
    })();
  }, [certId]);

  return (
    <ScreenSafeArea className="flex-1 bg-brand-paper" edges={['top', 'bottom']}>
      <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3">
        <Pressable
          onPress={() => router.back()}
          className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
        >
          <ArrowLeft color="#0F172A" size={18} />
        </Pressable>
        <Text className="text-sm font-extrabold text-brand-ink">
          Certificate Verification
        </Text>
        <View className="w-9" />
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 20, alignItems: 'center' }}
      >
        {loading ? (
          <ActivityIndicator size="large" color="#D9232D" />
        ) : !record ? (
          <View className="w-full max-w-md items-center rounded-3xl border border-red-200 bg-white p-8 shadow-sm">
            <ShieldAlert color="#D9232D" size={44} />
            <Text className="mt-3 text-lg font-extrabold text-brand-ink">
              Certificate Not Found
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500">
              No matching record found for ID:{' '}
              <Text className="font-extrabold">{certId}</Text>
            </Text>
          </View>
        ) : (
          <View className="w-full max-w-md rounded-3xl border border-brand-border bg-white p-6 shadow-sm">
            <View className="items-center">
              {record.status === 'valid' ? (
                <CheckCircle2 color="#059669" size={48} />
              ) : (
                <ShieldAlert color="#D9232D" size={48} />
              )}
              <View
                className={`mt-3 rounded-full px-4 py-1 ${
                  record.status === 'valid' ? 'bg-emerald-50' : 'bg-red-50'
                }`}
              >
                <Text
                  className={`text-xs font-extrabold uppercase ${
                    record.status === 'valid'
                      ? 'text-brand-success'
                      : 'text-brand-crimson'
                  }`}
                >
                  {record.status === 'valid'
                    ? 'VERIFIED & VALID'
                    : 'REVOKED CREDENTIAL'}
                </Text>
              </View>
              <Text className="mt-3 text-xl font-extrabold text-brand-ink">
                {record.studentName}
              </Text>
              <Text className="mt-0.5 text-sm font-semibold text-brand-indigo">
                {record.title}
              </Text>
            </View>

            <View className="mt-5 gap-2.5 rounded-2xl bg-slate-50 p-4">
              <View className="flex-row justify-between">
                <Text className="text-xs text-slate-500">Certificate ID</Text>
                <Text className="text-xs font-extrabold text-brand-ink">
                  {record.id}
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-xs text-slate-500">Type</Text>
                <Text className="text-xs font-extrabold uppercase text-brand-ink">
                  {record.type}
                </Text>
              </View>
              {record.duration ? (
                <View className="flex-row justify-between">
                  <Text className="text-xs text-slate-500">Duration</Text>
                  <Text className="text-xs font-bold text-brand-ink">
                    {record.duration}
                  </Text>
                </View>
              ) : null}
              <View className="flex-row justify-between">
                <Text className="text-xs text-slate-500">Issued Date</Text>
                <Text className="text-xs font-bold text-brand-ink">
                  {record.issueDate}
                </Text>
              </View>
              {record.projectTitle ? (
                <View className="flex-row justify-between">
                  <Text className="text-xs text-slate-500">Project</Text>
                  <Text className="text-xs font-bold text-brand-ink">
                    {record.projectTitle}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        )}
      </ScrollView>
    </ScreenSafeArea>
  );
}
