import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Award, Download, Lock } from 'lucide-react-native';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  CERTIFICATE_THEMES,
  DEFAULT_CERTIFICATE_CONFIG,
  downloadOrShareCertificate,
  extractCertConfigFromSettings,
  loadCertConfigLocal,
  type CertificateTemplateConfig,
} from '@/lib/certificateConfig';
import { supabase } from '@/lib/supabase';
import { extractTestMetadata } from '@/lib/testConfig';
import { useAuthStore } from '@/store/useAuthStore';
import type { Course, MockAttempt, MockTest } from '@/types';

export default function CourseCertificateScreen() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>();
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);

  const [loading, setLoading] = useState(true);
  const [course, setCourse] = useState<Pick<Course, 'id' | 'title'> | null>(
    null,
  );
  const [certConfig, setCertConfig] = useState<CertificateTemplateConfig>(
    DEFAULT_CERTIFICATE_CONFIG,
  );
  const [certTest, setCertTest] = useState<MockTest | null>(null);
  const [passingAttempt, setPassingAttempt] = useState<MockAttempt | null>(
    null,
  );
  const [passingPercent, setPassingPercent] = useState(60);
  const [downloading, setDownloading] = useState(false);

  const loadCertificate = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    try {
      const [courseRes, settingsRes, testsRes, localCfg] = await Promise.all([
        supabase
          .from('courses')
          .select('id, title')
          .eq('id', courseId)
          .maybeSingle<Pick<Course, 'id' | 'title'>>(),
        supabase
          .from('app_settings')
          .select('tagline')
          .eq('id', 'default')
          .maybeSingle<{ tagline?: string | null }>(),
        supabase
          .from('mock_tests')
          .select('*')
          .eq('course_id', courseId)
          .eq('is_published', true)
          .order('created_at', { ascending: false }),
        loadCertConfigLocal(),
      ]);

      setCourse(courseRes.data ?? null);
      const remoteCfg = extractCertConfigFromSettings(
        settingsRes.data?.tagline,
      );
      setCertConfig(
        settingsRes.data?.tagline?.includes('[CERT_CFG]')
          ? remoteCfg
          : localCfg ?? remoteCfg,
      );

      const allTests = (testsRes.data as MockTest[]) ?? [];
      const foundCertTest =
        allTests.find((t) => extractTestMetadata(t).isCertificationTest) ??
        null;
      setCertTest(foundCertTest);

      if (foundCertTest) {
        const meta = extractTestMetadata(foundCertTest);
        const minPct = meta.passingPercent ?? 60;
        setPassingPercent(minPct);

        if (profile?.id) {
          const { data: attempts } = await supabase
            .from('mock_attempts')
            .select('*')
            .eq('test_id', foundCertTest.id)
            .eq('user_id', profile.id)
            .order('score', { ascending: false })
            .limit(10);

          const list = (attempts as MockAttempt[]) ?? [];
          const best = list.find((a) => {
            const pct = Number(a.accuracy ?? 0);
            return pct >= minPct;
          });
          setPassingAttempt(best ?? null);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [courseId, profile?.id]);

  useEffect(() => {
    void loadCertificate();
  }, [loadCertificate]);

  const theme =
    CERTIFICATE_THEMES[certConfig.theme] ?? CERTIFICATE_THEMES.royal_navy;
  const scorePct = passingAttempt
    ? Math.round(Number(passingAttempt.accuracy ?? 0))
    : 0;
  const certId = passingAttempt
    ? `TS-${courseId?.slice(0, 6).toUpperCase()}-${passingAttempt.id.slice(0, 6).toUpperCase()}`
    : '';
  const issueDate = passingAttempt?.submitted_at
    ? new Date(passingAttempt.submitted_at).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '';

  const handleDownload = async () => {
    if (!passingAttempt || !certTest || !course) return;
    setDownloading(true);
    try {
      await downloadOrShareCertificate({
        config: certConfig,
        studentName: profile?.full_name || 'TechStood Learner',
        courseTitle: course.title,
        testTitle: certTest.title,
        scorePercent: scorePct,
        issueDate,
        certificateId: certId,
      });
    } catch (err) {
      Alert.alert(
        'Download Failed',
        err instanceof Error ? err.message : 'Could not export certificate.',
      );
    } finally {
      setDownloading(false);
    }
  };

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
          Course Certificate
        </Text>
        <View className="w-9" />
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      >
        {loading ? (
          <View className="items-center py-16">
            <ActivityIndicator size="large" color="#D9232D" />
          </View>
        ) : !certTest ? (
          <View className="items-center rounded-3xl border border-brand-border bg-white p-8">
            <Award color="#94A3B8" size={40} />
            <Text className="mt-3 text-base font-extrabold text-brand-ink">
              Certification Test Pending
            </Text>
            <Text className="mt-1 text-center text-xs text-brand-muted">
              Your batch teacher has not published the official Certification
              Test for this course yet.
            </Text>
          </View>
        ) : !passingAttempt ? (
          <View className="items-center rounded-3xl border border-brand-border bg-white p-8">
            <View className="h-14 w-14 items-center justify-center rounded-full bg-amber-50">
              <Lock color="#B45309" size={28} />
            </View>
            <Text className="mt-3 text-base font-extrabold text-brand-ink">
              Certificate Locked
            </Text>
            <Text className="mt-1 text-center text-xs text-brand-muted">
              Score at least <Text className="font-extrabold">{passingPercent}%</Text>{' '}
              in <Text className="font-extrabold">{certTest.title}</Text> to
              unlock your official verified certificate.
            </Text>
            <Pressable
              onPress={() => router.push(`/course/test/${certTest.id}`)}
              className="mt-5 rounded-xl bg-brand-crimson px-5 py-3"
            >
              <Text className="text-xs font-extrabold uppercase text-white">
                Attempt Certification Test
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* Ornate Dynamic Certificate Preview */}
            <View
              style={{
                borderColor: theme.primary,
                backgroundColor: theme.bg,
              }}
              className="mx-auto w-full max-w-2xl rounded-2xl border-[6px] p-2.5 shadow-lg"
            >
              <View
                style={{ borderColor: theme.accent }}
                className="items-center rounded-xl border-2 px-5 py-7"
              >
                <Text
                  style={{ color: theme.primary }}
                  className="text-center text-xs font-black tracking-[3px]"
                >
                  {certConfig.instituteName}
                </Text>
                <Text
                  style={{ color: theme.accent }}
                  className="mt-1 text-center text-[9px] font-extrabold tracking-[2px]"
                >
                  {certConfig.subtitle}
                </Text>

                <Text className="mt-5 text-xs italic text-slate-500">
                  This is proudly presented to
                </Text>
                <Text
                  style={{
                    color: theme.primary,
                    borderBottomColor: theme.accent,
                  }}
                  className="mt-2 border-b-2 px-4 pb-1 text-center text-2xl font-extrabold"
                >
                  {profile?.full_name || 'TechStood Learner'}
                </Text>

                <Text className="mt-4 max-w-md text-center text-xs leading-5 text-slate-600">
                  {certConfig.bodyTemplate}
                </Text>
                <Text
                  style={{ color: theme.primary }}
                  className="mt-1.5 text-center text-lg font-extrabold"
                >
                  {course?.title}
                </Text>

                <View
                  style={{ backgroundColor: theme.primary }}
                  className="mt-3 rounded-full px-4 py-1"
                >
                  <Text className="text-[10px] font-extrabold uppercase tracking-wider text-white">
                    {certTest.title} • SCORE: {scorePct}%
                  </Text>
                </View>

                <View className="mt-7 w-full flex-row items-end justify-between gap-2">
                  <View className="flex-1 items-center">
                    {certConfig.directorSignatureUrl ? (
                      <Image
                        source={{ uri: certConfig.directorSignatureUrl }}
                        style={{ width: 90, height: 30 }}
                        resizeMode="contain"
                      />
                    ) : (
                      <Text
                        style={{ color: theme.primary }}
                        className="text-sm italic"
                      >
                        {certConfig.directorName}
                      </Text>
                    )}
                    <View className="mt-1 w-full border-t border-slate-400 pt-1">
                      <Text
                        numberOfLines={1}
                        className="text-center text-[10px] font-extrabold text-brand-ink"
                      >
                        {certConfig.directorName}
                      </Text>
                      <Text
                        numberOfLines={1}
                        className="text-center text-[9px] text-slate-500"
                      >
                        {certConfig.directorTitle}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={{ borderColor: theme.accent }}
                    className="h-14 w-14 items-center justify-center rounded-full border-2 bg-white px-1"
                  >
                    <Text
                      style={{ color: theme.accent }}
                      className="text-center text-[7px] font-black"
                    >
                      {certConfig.sealText}
                    </Text>
                  </View>

                  <View className="flex-1 items-center">
                    {certConfig.facultySignatureUrl ? (
                      <Image
                        source={{ uri: certConfig.facultySignatureUrl }}
                        style={{ width: 90, height: 30 }}
                        resizeMode="contain"
                      />
                    ) : (
                      <Text
                        style={{ color: theme.primary }}
                        className="text-sm italic"
                      >
                        {certConfig.facultyName}
                      </Text>
                    )}
                    <View className="mt-1 w-full border-t border-slate-400 pt-1">
                      <Text
                        numberOfLines={1}
                        className="text-center text-[10px] font-extrabold text-brand-ink"
                      >
                        {certConfig.facultyName}
                      </Text>
                      <Text
                        numberOfLines={1}
                        className="text-center text-[9px] text-slate-500"
                      >
                        {certConfig.facultyTitle}
                      </Text>
                    </View>
                  </View>
                </View>

                <View className="mt-5 w-full flex-row justify-between border-t border-slate-200 pt-2">
                  <Text className="text-[9px] font-semibold text-slate-500">
                    ID: {certId}
                  </Text>
                  <Text className="text-[9px] font-semibold text-slate-500">
                    Issued: {issueDate}
                  </Text>
                </View>
              </View>
            </View>

            <Pressable
              disabled={downloading}
              onPress={() => void handleDownload()}
              className="mx-auto mt-5 w-full max-w-2xl flex-row items-center justify-center gap-2 rounded-2xl bg-brand-crimson py-3.5 shadow-sm"
            >
              <Download color="#FFFFFF" size={16} />
              <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                {downloading
                  ? 'Preparing Certificate...'
                  : 'Download / Print Certificate'}
              </Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </ScreenSafeArea>
  );
}
