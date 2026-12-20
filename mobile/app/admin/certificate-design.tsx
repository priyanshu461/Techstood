import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Award, CheckCircle2, Save } from 'lucide-react-native';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  CERTIFICATE_THEMES,
  DEFAULT_CERTIFICATE_CONFIG,
  embedCertConfigInTagline,
  extractCertConfigFromSettings,
  saveCertConfigLocal,
  type CertificateTemplateConfig,
  type CertificateThemeId,
} from '@/lib/certificateConfig';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export default function AdminCertificateDesignScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [baseTagline, setBaseTagline] = useState('');
  const [config, setConfig] = useState<CertificateTemplateConfig>(
    DEFAULT_CERTIFICATE_CONFIG,
  );

  useEffect(() => {
    void (async () => {
      try {
        const { data } = await supabase
          .from('app_settings')
          .select('tagline')
          .eq('id', 'default')
          .maybeSingle<{ tagline?: string | null }>();
        setBaseTagline(data?.tagline ?? '');
        setConfig(extractCertConfigFromSettings(data?.tagline));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (profile?.role !== 'admin') {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-brand-paper p-6">
        <Text className="text-base font-extrabold text-brand-ink">
          Admin Access Only
        </Text>
        <Pressable
          onPress={() => router.back()}
          className="mt-4 rounded-xl bg-brand-crimson px-5 py-2.5"
        >
          <Text className="text-xs font-extrabold text-white">Go Back</Text>
        </Pressable>
      </ScreenSafeArea>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      const nextTagline = embedCertConfigInTagline(baseTagline, config);
      const { error } = await supabase
        .from('app_settings')
        .upsert({ id: 'default', tagline: nextTagline }, { onConflict: 'id' });
      await saveCertConfigLocal(config);
      if (error) {
        Alert.alert(
          'Saved Locally',
          `Remote sync failed (${error.message}), but template is saved locally.`,
        );
      } else {
        setBaseTagline(nextTagline);
        Alert.alert(
          'Certificate Template Saved',
          'All newly viewed & downloaded certificates now use this design and signatures.',
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const activeTheme =
    CERTIFICATE_THEMES[config.theme] ?? CERTIFICATE_THEMES.royal_navy;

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
          Admin Certificate Designer
        </Text>
        <Pressable
          disabled={saving}
          onPress={() => void handleSave()}
          className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-2"
        >
          <Save color="#FFFFFF" size={13} />
          <Text className="text-xs font-extrabold text-white">
            {saving ? 'Saving' : 'Save'}
          </Text>
        </Pressable>
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#D9232D" />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        >
          <View className="mx-auto w-full max-w-2xl gap-4">
            {/* Mini Live Preview */}
            <View
              style={{
                borderColor: activeTheme.primary,
                backgroundColor: activeTheme.bg,
              }}
              className="rounded-2xl border-4 p-2 shadow-sm"
            >
              <View
                style={{ borderColor: activeTheme.accent }}
                className="items-center rounded-xl border-2 px-4 py-5"
              >
                <Award color={activeTheme.accent} size={22} />
                <Text
                  style={{ color: activeTheme.primary }}
                  className="mt-1 text-center text-[11px] font-black tracking-[2px]"
                >
                  {config.instituteName}
                </Text>
                <Text
                  style={{ color: activeTheme.accent }}
                  className="text-center text-[9px] font-extrabold tracking-widest"
                >
                  {config.subtitle}
                </Text>
                <Text className="mt-2 text-lg font-extrabold text-brand-ink">
                  Student Name
                </Text>
                <Text className="mt-1 text-center text-[10px] text-slate-600">
                  {config.bodyTemplate}
                </Text>
                <View className="mt-3 w-full flex-row justify-between border-t border-slate-200 pt-2">
                  <Text className="text-[9px] font-bold text-slate-600">
                    {config.directorName}
                  </Text>
                  <Text
                    style={{ color: activeTheme.accent }}
                    className="text-[9px] font-black"
                  >
                    {config.sealText}
                  </Text>
                  <Text className="text-[9px] font-bold text-slate-600">
                    {config.facultyName}
                  </Text>
                </View>
              </View>
            </View>

            {/* Theme Presets */}
            <View className="rounded-2xl border border-brand-border bg-white p-4">
              <Text className="mb-2 text-xs font-extrabold uppercase text-brand-muted">
                Design Theme
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {(Object.keys(CERTIFICATE_THEMES) as CertificateThemeId[]).map(
                  (id) => {
                    const t = CERTIFICATE_THEMES[id];
                    const active = config.theme === id;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => setConfig((c) => ({ ...c, theme: id }))}
                        style={{
                          borderColor: active ? t.primary : '#E2E8F0',
                          backgroundColor: active ? t.bg : '#F8FAFC',
                        }}
                        className="flex-row items-center gap-1.5 rounded-xl border-2 px-3 py-2"
                      >
                        {active ? (
                          <CheckCircle2 color={t.primary} size={13} />
                        ) : null}
                        <Text className="text-xs font-extrabold text-brand-ink">
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  },
                )}
              </View>
            </View>

            {/* Text & Content */}
            <View className="gap-3 rounded-2xl border border-brand-border bg-white p-4">
              <Text className="text-xs font-extrabold uppercase text-brand-muted">
                Certificate Content
              </Text>
              {(
                [
                  ['Institute Name', 'instituteName'],
                  ['Subtitle', 'subtitle'],
                  ['Body Line', 'bodyTemplate'],
                  ['Seal Badge Text', 'sealText'],
                ] as const
              ).map(([label, key]) => (
                <View key={key}>
                  <Text className="mb-1 text-[11px] font-bold text-slate-600">
                    {label}
                  </Text>
                  <TextInput
                    value={config[key]}
                    onChangeText={(v) => setConfig((c) => ({ ...c, [key]: v }))}
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-xs font-semibold text-brand-ink"
                  />
                </View>
              ))}
            </View>

            {/* Signatories & Signature Images */}
            <View className="gap-3 rounded-2xl border border-brand-border bg-white p-4">
              <Text className="text-xs font-extrabold uppercase text-brand-muted">
                Signatures & Authority
              </Text>
              {(
                [
                  ['Director Name', 'directorName'],
                  ['Director Title', 'directorTitle'],
                  ['Director Signature Image URL (HTTPS)', 'directorSignatureUrl'],
                  ['Faculty Name', 'facultyName'],
                  ['Faculty Title', 'facultyTitle'],
                  ['Faculty Signature Image URL (HTTPS)', 'facultySignatureUrl'],
                ] as const
              ).map(([label, key]) => (
                <View key={key}>
                  <Text className="mb-1 text-[11px] font-bold text-slate-600">
                    {label}
                  </Text>
                  <TextInput
                    value={config[key]}
                    onChangeText={(v) => setConfig((c) => ({ ...c, [key]: v }))}
                    placeholder={
                      key.includes('Url') ? 'https://.../signature.png' : undefined
                    }
                    placeholderTextColor="#94A3B8"
                    autoCapitalize={key.includes('Url') ? 'none' : 'sentences'}
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-xs font-semibold text-brand-ink"
                  />
                </View>
              ))}
            </View>

            <Pressable
              disabled={saving}
              onPress={() => void handleSave()}
              className="items-center rounded-2xl bg-brand-crimson py-3.5"
            >
              <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                {saving ? 'Saving Template...' : 'Save Certificate Design'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      )}
    </ScreenSafeArea>
  );
}
