import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import {
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import {
  CERTIFICATE_THEMES,
  DEFAULT_CERTIFICATE_CONFIG,
  downloadOrShareCertificate,
  embedCertConfigInTagline,
  extractCertConfigFromSettings,
  generateCertificateId,
  loadCertRegistryLocal,
  saveCertConfigLocal,
  saveCertRegistryLocal,
  type CertPronouns,
  type CertificateTemplateConfig,
  type CertificateThemeId,
  type IssuedCertificateRecord,
  type RhsLogoItem,
} from '@/lib/certificateConfig';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

type CenterTab = 'registry' | 'issue' | 'design';

export default function AdminCertificateCenterScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);

  const [activeTab, setActiveTab] = useState<CenterTab>('registry');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [baseTagline, setBaseTagline] = useState('');
  const [config, setConfig] = useState<CertificateTemplateConfig>(
    DEFAULT_CERTIFICATE_CONFIG,
  );
  const [registry, setRegistry] = useState<IssuedCertificateRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  // RHS Logo Add Form
  const [rhsTitle, setRhsTitle] = useState('');
  const [rhsSubtitle, setRhsSubtitle] = useState('');
  const [rhsCode, setRhsCode] = useState('');
  const [rhsImageUrl, setRhsImageUrl] = useState('');

  // Section A-D Internship / Custom Certificate Builder
  const [certType, setCertType] = useState<'internship' | 'course'>(
    'internship',
  );
  const [studentName, setStudentName] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [college, setCollege] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [pronouns, setPronouns] = useState<CertPronouns>('neutral');
  const [roleTitle, setRoleTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [duration, setDuration] = useState('1 Month');
  const [issueDate, setIssueDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [projectTitle, setProjectTitle] = useState('');
  const [technologiesText, setTechnologiesText] = useState('');
  const [grade, setGrade] = useState('');
  const [summary, setSummary] = useState('');
  const [certIdInput, setCertIdInput] = useState(
    generateCertificateId('internship', 0),
  );
  const [selectedRhsCode, setSelectedRhsCode] = useState('ISO');
  const [customFields, setCustomFields] = useState<
    Array<{ label: string; value: string }>
  >([]);

  const loadAll = useCallback(async () => {
    try {
      const [cfgRes, regRes, localReg] = await Promise.all([
        supabase
          .from('app_settings')
          .select('tagline')
          .eq('id', 'default')
          .maybeSingle<{ tagline?: string | null }>(),
        supabase
          .from('app_settings')
          .select('tagline')
          .eq('id', 'cert_registry')
          .maybeSingle<{ tagline?: string | null }>(),
        loadCertRegistryLocal(),
      ]);

      setBaseTagline(cfgRes.data?.tagline ?? '');
      const parsedCfg = extractCertConfigFromSettings(cfgRes.data?.tagline);
      setConfig(parsedCfg);

      let nextReg: IssuedCertificateRecord[] = localReg;
      if (regRes.data?.tagline) {
        try {
          const parsed = JSON.parse(
            regRes.data.tagline,
          ) as IssuedCertificateRecord[];
          if (Array.isArray(parsed)) nextReg = parsed;
        } catch {
          // keep localReg
        }
      }
      setRegistry(nextReg);
      setCertIdInput(generateCertificateId('internship', nextReg.length));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const persistRegistry = async (next: IssuedCertificateRecord[]) => {
    setRegistry(next);
    await saveCertRegistryLocal(next);
    await supabase
      .from('app_settings')
      .upsert(
        { id: 'cert_registry', tagline: JSON.stringify(next) },
        { onConflict: 'id' },
      );
  };

  const handleSaveDesign = async (overrideCfg?: CertificateTemplateConfig) => {
    const target = overrideCfg ?? config;
    setSaving(true);
    try {
      const nextTagline = embedCertConfigInTagline(baseTagline, target);
      const { error } = await supabase
        .from('app_settings')
        .upsert({ id: 'default', tagline: nextTagline }, { onConflict: 'id' });
      await saveCertConfigLocal(target);
      if (!overrideCfg) {
        Alert.alert(
          error ? 'Saved Locally' : 'Saved Live',
          error
            ? `Sync note: ${error.message}`
            : 'Certificate design, themes & RHS logos updated globally.',
        );
      }
      if (!error) setBaseTagline(nextTagline);
    } finally {
      setSaving(false);
    }
  };

  const handleAddRhsLogo = async () => {
    if (!rhsTitle.trim()) {
      Alert.alert('Missing Title', 'Enter a logo title (e.g. MSME, ISO).');
      return;
    }
    const code = (rhsCode.trim() || rhsTitle.trim())
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10);
    const nextLogo: RhsLogoItem = {
      id: `rhs_${Date.now()}`,
      code,
      title: rhsTitle.trim(),
      subtitle: rhsSubtitle.trim() || 'Official Partner',
      imageUrl: rhsImageUrl.trim(),
      active: true,
    };
    const nextCfg = { ...config, rhsLogos: [...config.rhsLogos, nextLogo] };
    setConfig(nextCfg);
    setRhsTitle('');
    setRhsSubtitle('');
    setRhsCode('');
    setRhsImageUrl('');
    await handleSaveDesign(nextCfg);
  };

  const handleIssueCertificate = async () => {
    if (!studentName.trim() || !roleTitle.trim()) {
      Alert.alert(
        'Missing Fields',
        'Please enter Full Name and Role / Course Title.',
      );
      return;
    }
    setSaving(true);
    try {
      const finalId =
        certIdInput.trim() || generateCertificateId(certType, registry.length);
      const techs = technologiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const record: IssuedCertificateRecord = {
        id: finalId,
        type: certType,
        studentName: studentName.trim(),
        guardianName: guardianName.trim() || undefined,
        college: college.trim() || undefined,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        pronouns,
        title: roleTitle.trim(),
        startDate: startDate.trim() || undefined,
        endDate: endDate.trim() || undefined,
        duration: duration.trim() || undefined,
        issueDate: issueDate.trim() || new Date().toISOString().slice(0, 10),
        projectTitle: projectTitle.trim() || undefined,
        technologies: techs.length > 0 ? techs : undefined,
        summary: summary.trim() || undefined,
        grade: grade.trim() || undefined,
        customFields: customFields.filter((f) => f.label && f.value),
        rhsLogoCode: selectedRhsCode,
        status: 'valid',
        directorName: config.directorName,
        directorTitle: config.directorTitle,
        directorSignatureUrl: config.directorSignatureUrl,
        facultyName: config.facultyName,
        facultyTitle: config.facultyTitle,
        facultySignatureUrl: config.facultySignatureUrl,
        createdAt: new Date().toISOString(),
      };

      const nextReg = [
        record,
        ...registry.filter((item) => item.id !== record.id),
      ];
      await persistRegistry(nextReg);

      Alert.alert(
        'Certificate Issued!',
        `Certificate ${record.id} saved and QR verification is active.`,
      );
      setCertIdInput(generateCertificateId(certType, nextReg.length));
      setActiveTab('registry');
    } finally {
      setSaving(false);
    }
  };

  const filteredRegistry = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return registry;
    return registry.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.studentName.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q),
    );
  }, [registry, searchQuery]);

  if (profile?.role !== 'admin') {
    return (
      <ResponsiveShell title="Certificate Center">
        <View className="flex-1 items-center justify-center p-8">
          <Text className="text-base font-extrabold text-brand-ink">
            Admin Access Only
          </Text>
        </View>
      </ResponsiveShell>
    );
  }

  const activeTheme =
    CERTIFICATE_THEMES[config.theme] ?? CERTIFICATE_THEMES.royal_navy;

  return (
    <ResponsiveShell
      title="Certificate Center"
      subtitle="Issue internship & course certificates, manage RHS logos & QR verification"
    >
      {/* Top Tabs */}
      <View className="border-b border-brand-border bg-white px-4 py-2.5">
        <View className="mx-auto flex-row gap-2 max-w-6xl w-full">
          {(
            [
              { id: 'registry', label: `Registry (${registry.length})` },
              { id: 'issue', label: '+ Issue Certificate' },
              { id: 'design', label: 'RHS Logos & Design' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                className={`flex-1 items-center rounded-xl border py-2 ${
                  active
                    ? 'border-brand-crimson bg-brand-crimson'
                    : 'border-brand-border bg-slate-50'
                }`}
              >
                <Text
                  numberOfLines={1}
                  className={`text-[11px] font-extrabold ${
                    active ? 'text-white' : 'text-brand-ink'
                  }`}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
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
          <View className="mx-auto w-full max-w-6xl gap-4">
            {/* TAB 1: CERTIFICATE REGISTRY */}
            {activeTab === 'registry' ? (
              <>
                <View className="flex-row flex-wrap gap-3">
                  {[
                    {
                      label: 'Total Issued',
                      val: registry.length,
                      color: '#0F172A',
                    },
                    {
                      label: 'Internship Certs',
                      val: registry.filter((r) => r.type === 'internship')
                        .length,
                      color: '#1D4ED8',
                    },
                    {
                      label: 'Valid Active',
                      val: registry.filter((r) => r.status === 'valid').length,
                      color: '#059669',
                    },
                    {
                      label: 'Active RHS Logos',
                      val: config.rhsLogos.filter((l) => l.active).length,
                      color: '#B45309',
                    },
                  ].map((k) => (
                    <View
                      key={k.label}
                      className="min-w-[140px] flex-1 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                    >
                      <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                        {k.label}
                      </Text>
                      <Text
                        style={{ color: k.color }}
                        className="mt-1 text-2xl font-extrabold"
                      >
                        {k.val}
                      </Text>
                    </View>
                  ))}
                </View>

                <View className="flex-row items-center rounded-2xl border border-brand-border bg-white px-3.5 shadow-sm">
                  <Search color="#64748B" size={16} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Search by student name, course/domain, or certificate ID..."
                    placeholderTextColor="#94A3B8"
                    className="ml-2 flex-1 py-2.5 text-sm font-medium text-brand-ink"
                  />
                </View>

                {filteredRegistry.length === 0 ? (
                  <View className="items-center rounded-3xl border border-brand-border bg-white p-10">
                    <Award color="#94A3B8" size={36} />
                    <Text className="mt-3 text-base font-extrabold text-brand-ink">
                      No Issued Certificates Yet
                    </Text>
                    <Pressable
                      onPress={() => setActiveTab('issue')}
                      className="mt-4 rounded-xl bg-brand-crimson px-5 py-2.5"
                    >
                      <Text className="text-xs font-extrabold text-white">
                        + Issue First Certificate
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  filteredRegistry.map((rec) => (
                    <View
                      key={rec.id}
                      className="rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                    >
                      <View className="flex-row flex-wrap items-start justify-between gap-3">
                        <View className="min-w-[200px] flex-1">
                          <View className="flex-row flex-wrap items-center gap-1.5">
                            <View className="rounded-full bg-indigo-50 px-2.5 py-0.5">
                              <Text className="text-[10px] font-extrabold uppercase text-brand-indigo">
                                {rec.id}
                              </Text>
                            </View>
                            <View className="rounded-full bg-amber-50 px-2 py-0.5">
                              <Text className="text-[9px] font-extrabold uppercase text-amber-800">
                                {rec.type}
                              </Text>
                            </View>
                            <View
                              className={`rounded-full px-2 py-0.5 ${
                                rec.status === 'valid'
                                  ? 'bg-emerald-50'
                                  : 'bg-red-50'
                              }`}
                            >
                              <Text
                                className={`text-[9px] font-extrabold uppercase ${
                                  rec.status === 'valid'
                                    ? 'text-brand-success'
                                    : 'text-brand-crimson'
                                }`}
                              >
                                {rec.status}
                              </Text>
                            </View>
                          </View>
                          <Text className="mt-1.5 text-base font-extrabold text-brand-ink">
                            {rec.studentName}
                          </Text>
                          <Text className="text-xs font-semibold text-slate-600">
                            {rec.title} • Issued {rec.issueDate}
                          </Text>
                        </View>

                        <View className="flex-row flex-wrap items-center gap-1.5">
                          <Pressable
                            onPress={() =>
                              void downloadOrShareCertificate({
                                config,
                                studentName: rec.studentName,
                                courseTitle: rec.title,
                                testTitle:
                                  rec.type === 'internship'
                                    ? 'Internship Program'
                                    : 'Certification Exam',
                                scorePercent: rec.scorePercent,
                                issueDate: rec.issueDate,
                                certificateId: rec.id,
                                type: rec.type,
                                duration: rec.duration,
                                projectTitle: rec.projectTitle,
                                technologies: rec.technologies,
                                summary: rec.summary,
                                grade: rec.grade,
                                pronouns: rec.pronouns,
                                rhsLogoCode: rec.rhsLogoCode,
                                customFields: rec.customFields,
                              })
                            }
                            className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-2"
                          >
                            <Download color="#FFFFFF" size={13} />
                            <Text className="text-[11px] font-extrabold text-white">
                              PDF
                            </Text>
                          </Pressable>

                          <Pressable
                            onPress={() =>
                              router.push(`/verify/${rec.id}` as Href)
                            }
                            className="flex-row items-center gap-1 rounded-xl bg-slate-100 px-3 py-2"
                          >
                            <ExternalLink color="#0F172A" size={13} />
                            <Text className="text-[11px] font-extrabold text-brand-ink">
                              Verify
                            </Text>
                          </Pressable>

                          <Pressable
                            onPress={() => {
                              const next = registry.map((r) =>
                                r.id === rec.id
                                  ? {
                                      ...r,
                                      status:
                                        r.status === 'valid'
                                          ? ('revoked' as const)
                                          : ('valid' as const),
                                    }
                                  : r,
                              );
                              void persistRegistry(next);
                            }}
                            className="rounded-xl border border-brand-border px-2.5 py-2"
                          >
                            <Text className="text-[10px] font-extrabold text-slate-600">
                              {rec.status === 'valid' ? 'Revoke' : 'Restore'}
                            </Text>
                          </Pressable>

                          <Pressable
                            onPress={() =>
                              void persistRegistry(
                                registry.filter((r) => r.id !== rec.id),
                              )
                            }
                            className="h-8 w-8 items-center justify-center rounded-xl bg-red-50"
                          >
                            <Trash2 color="#D9232D" size={14} />
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  ))
                )}
              </>
            ) : null}

            {/* TAB 2: ISSUE DYNAMIC INTERNSHIP / COURSE CERTIFICATE */}
            {activeTab === 'issue' ? (
              <View className="gap-4">
                <View className="rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <Text className="mb-2 text-xs font-extrabold uppercase text-brand-indigo">
                    Certificate Type
                  </Text>
                  <View className="flex-row gap-2">
                    {(['internship', 'course'] as const).map((t) => (
                      <Pressable
                        key={t}
                        onPress={() => {
                          setCertType(t);
                          setCertIdInput(
                            generateCertificateId(t, registry.length),
                          );
                        }}
                        className={`flex-1 items-center rounded-xl border py-2.5 ${
                          certType === t
                            ? 'border-brand-indigo bg-brand-indigo'
                            : 'border-brand-border bg-slate-50'
                        }`}
                      >
                        <Text
                          className={`text-xs font-extrabold uppercase ${
                            certType === t ? 'text-white' : 'text-brand-ink'
                          }`}
                        >
                          {t === 'internship'
                            ? 'Internship Certificate'
                            : 'Course Certificate'}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                {/* Section A */}
                <View className="gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                    Section A: Student / Intern Details
                  </Text>
                  <TextInput
                    value={studentName}
                    onChangeText={setStudentName}
                    placeholder="Full Name *"
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-semibold"
                  />
                  <View className="flex-row gap-2">
                    <TextInput
                      value={guardianName}
                      onChangeText={setGuardianName}
                      placeholder="Guardian Name"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                    <TextInput
                      value={college}
                      onChangeText={setCollege}
                      placeholder="College / Org"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                  </View>
                  <View className="flex-row gap-2">
                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder="Email"
                      autoCapitalize="none"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                    <TextInput
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="Phone"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                  </View>
                  <View className="flex-row gap-1.5">
                    {(
                      [
                        ['neutral', 'Neutral'],
                        ['he', 'He/Him'],
                        ['she', 'She/Her'],
                        ['they', 'They/Them'],
                      ] as const
                    ).map(([id, label]) => (
                      <Pressable
                        key={id}
                        onPress={() => setPronouns(id)}
                        className={`flex-1 items-center rounded-lg py-2 ${
                          pronouns === id ? 'bg-brand-indigo' : 'bg-slate-100'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-extrabold ${
                            pronouns === id ? 'text-white' : 'text-slate-700'
                          }`}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                {/* Section B */}
                <View className="gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                    Section B: Role, Project & Timeline
                  </Text>
                  <TextInput
                    value={roleTitle}
                    onChangeText={setRoleTitle}
                    placeholder={
                      certType === 'internship'
                        ? 'Internship Role / Domain * (e.g. Frontend Development)'
                        : 'Course Title *'
                    }
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-semibold"
                  />
                  <View className="flex-row gap-2">
                    <TextInput
                      value={startDate}
                      onChangeText={setStartDate}
                      placeholder="Start (YYYY-MM-DD)"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                    <TextInput
                      value={endDate}
                      onChangeText={setEndDate}
                      placeholder="End (YYYY-MM-DD)"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                  </View>
                  <View className="flex-row gap-2">
                    <TextInput
                      value={duration}
                      onChangeText={setDuration}
                      placeholder="Duration (e.g. 6 Months)"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                    <TextInput
                      value={issueDate}
                      onChangeText={setIssueDate}
                      placeholder="Issue Date"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                  </View>
                  <TextInput
                    value={projectTitle}
                    onChangeText={setProjectTitle}
                    placeholder="Project Title (optional)"
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                  />
                  <TextInput
                    value={technologiesText}
                    onChangeText={setTechnologiesText}
                    placeholder="Technologies (comma separated: React.js, Node.js, TypeScript)"
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                  />
                  <TextInput
                    value={grade}
                    onChangeText={setGrade}
                    placeholder="Performance / Grade (e.g. A+ / Outstanding)"
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                  />
                  <TextInput
                    value={summary}
                    onChangeText={setSummary}
                    placeholder="Work summary / commendation note (optional)"
                    multiline
                    className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                  />
                </View>

                {/* Section C: Custom Fields */}
                <View className="gap-2 rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                      Section C: Custom Fields ({customFields.length})
                    </Text>
                    <Pressable
                      onPress={() =>
                        setCustomFields((prev) => [
                          ...prev,
                          { label: '', value: '' },
                        ])
                      }
                      className="rounded-lg bg-slate-100 px-2.5 py-1"
                    >
                      <Text className="text-[11px] font-extrabold text-brand-ink">
                        + Add Field
                      </Text>
                    </Pressable>
                  </View>
                  {customFields.map((f, i) => (
                    <View key={i} className="flex-row gap-2">
                      <TextInput
                        value={f.label}
                        onChangeText={(v) =>
                          setCustomFields((prev) =>
                            prev.map((x, idx) =>
                              idx === i ? { ...x, label: v } : x,
                            ),
                          )
                        }
                        placeholder="Label"
                        className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs"
                      />
                      <TextInput
                        value={f.value}
                        onChangeText={(v) =>
                          setCustomFields((prev) =>
                            prev.map((x, idx) =>
                              idx === i ? { ...x, value: v } : x,
                            ),
                          )
                        }
                        placeholder="Value"
                        className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs"
                      />
                    </View>
                  ))}
                </View>

                {/* Section D: ID & RHS Logo */}
                <View className="gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                    Section D: Verification ID & RHS Header Logo
                  </Text>
                  <View className="flex-row gap-2">
                    <TextInput
                      value={certIdInput}
                      onChangeText={setCertIdInput}
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-extrabold"
                    />
                    <Pressable
                      onPress={() =>
                        setCertIdInput(
                          generateCertificateId(certType, registry.length),
                        )
                      }
                      className="justify-center rounded-xl bg-slate-100 px-3"
                    >
                      <Text className="text-[11px] font-extrabold text-brand-ink">
                        Auto ID
                      </Text>
                    </Pressable>
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {config.rhsLogos
                      .filter((l) => l.active)
                      .map((l) => (
                        <Pressable
                          key={l.id}
                          onPress={() => setSelectedRhsCode(l.code)}
                          className={`rounded-xl border px-3 py-2 ${
                            selectedRhsCode === l.code
                              ? 'border-brand-indigo bg-brand-indigo'
                              : 'border-brand-border bg-slate-50'
                          }`}
                        >
                          <Text
                            className={`text-xs font-extrabold ${
                              selectedRhsCode === l.code
                                ? 'text-white'
                                : 'text-brand-ink'
                            }`}
                          >
                            {l.code}
                          </Text>
                        </Pressable>
                      ))}
                    <Pressable
                      onPress={() => setSelectedRhsCode('none')}
                      className={`rounded-xl border px-3 py-2 ${
                        selectedRhsCode === 'none'
                          ? 'border-brand-indigo bg-brand-indigo'
                          : 'border-brand-border bg-slate-50'
                      }`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          selectedRhsCode === 'none'
                            ? 'text-white'
                            : 'text-brand-ink'
                        }`}
                      >
                        None
                      </Text>
                    </Pressable>
                  </View>

                  <View className="mt-2 flex-row gap-2">
                    <Pressable
                      disabled={saving}
                      onPress={() => void handleIssueCertificate()}
                      className="flex-1 items-center rounded-xl bg-brand-indigo py-3.5"
                    >
                      <Text className="text-xs font-extrabold uppercase text-white">
                        {saving ? 'Issuing...' : 'Generate & Issue Certificate'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        void downloadOrShareCertificate({
                          config,
                          studentName: studentName || 'Intern Name',
                          courseTitle: roleTitle || 'Program Domain',
                          testTitle:
                            certType === 'internship'
                              ? 'Internship Program'
                              : 'Certification Exam',
                          issueDate,
                          certificateId: certIdInput,
                          type: certType,
                          duration,
                          projectTitle,
                          technologies: technologiesText
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                          summary,
                          grade,
                          pronouns,
                          rhsLogoCode: selectedRhsCode,
                          customFields,
                        })
                      }
                      className="items-center justify-center rounded-xl bg-brand-crimson px-4 py-3.5"
                    >
                      <Text className="text-xs font-extrabold uppercase text-white">
                        PDF
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : null}

            {/* TAB 3: RHS LOGO MANAGEMENT & TEMPLATE DESIGN */}
            {activeTab === 'design' ? (
              <View className="gap-4">
                {/* Live Theme Mini Preview */}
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
                      Learner Name
                    </Text>
                  </View>
                </View>

                {/* RHS Logo Management */}
                <View className="gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <Text className="text-xs font-extrabold uppercase text-brand-indigo">
                    RHS Logo Management ({config.rhsLogos.length})
                  </Text>
                  <View className="flex-row gap-2">
                    <TextInput
                      value={rhsTitle}
                      onChangeText={setRhsTitle}
                      placeholder="Logo Title (e.g. MSME)"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                    <TextInput
                      value={rhsCode}
                      onChangeText={setRhsCode}
                      placeholder="Code"
                      className="w-24 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                  </View>
                  <View className="flex-row gap-2">
                    <TextInput
                      value={rhsSubtitle}
                      onChangeText={setRhsSubtitle}
                      placeholder="Subtitle (e.g. Registered)"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                    <TextInput
                      value={rhsImageUrl}
                      onChangeText={setRhsImageUrl}
                      placeholder="Logo HTTPS URL (optional)"
                      autoCapitalize="none"
                      className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold"
                    />
                  </View>
                  <Pressable
                    onPress={() => void handleAddRhsLogo()}
                    className="flex-row items-center justify-center gap-1 rounded-xl bg-amber-600 py-2.5"
                  >
                    <Plus color="#FFFFFF" size={14} />
                    <Text className="text-xs font-extrabold text-white">
                      Save RHS Logo
                    </Text>
                  </Pressable>

                  <View className="flex-row flex-wrap gap-2 pt-1">
                    {config.rhsLogos.map((logo) => (
                      <View
                        key={logo.id}
                        className="min-w-[180px] flex-1 rounded-xl border border-brand-border bg-slate-50 p-3"
                      >
                        <Text className="text-xs font-extrabold text-brand-ink">
                          {logo.title}{' '}
                          <Text className="text-[10px] text-slate-400">
                            ({logo.code})
                          </Text>
                        </Text>
                        <Text className="text-[10px] text-slate-500">
                          {logo.subtitle}
                        </Text>
                        <View className="mt-2 flex-row gap-2">
                          <Pressable
                            onPress={() => {
                              const nextCfg = {
                                ...config,
                                rhsLogos: config.rhsLogos.map((l) =>
                                  l.id === logo.id
                                    ? { ...l, active: !l.active }
                                    : l,
                                ),
                              };
                              setConfig(nextCfg);
                              void handleSaveDesign(nextCfg);
                            }}
                            className="flex-row items-center gap-1 rounded-lg bg-white px-2.5 py-1 border border-brand-border"
                          >
                            {logo.active ? (
                              <Eye color="#059669" size={12} />
                            ) : (
                              <EyeOff color="#64748B" size={12} />
                            )}
                            <Text className="text-[10px] font-bold">
                              {logo.active ? 'Active' : 'Hidden'}
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              const nextCfg = {
                                ...config,
                                rhsLogos: config.rhsLogos.filter(
                                  (l) => l.id !== logo.id,
                                ),
                              };
                              setConfig(nextCfg);
                              void handleSaveDesign(nextCfg);
                            }}
                            className="rounded-lg bg-red-50 px-2.5 py-1"
                          >
                            <Text className="text-[10px] font-bold text-brand-crimson">
                              Delete
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>

                {/* Theme Presets */}
                <View className="rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <Text className="mb-2 text-xs font-extrabold uppercase text-brand-muted">
                    Theme Preset
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {(
                      Object.keys(CERTIFICATE_THEMES) as CertificateThemeId[]
                    ).map((id) => {
                      const t = CERTIFICATE_THEMES[id];
                      const active = config.theme === id;
                      return (
                        <Pressable
                          key={id}
                          onPress={() =>
                            setConfig((c) => ({ ...c, theme: id }))
                          }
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
                    })}
                  </View>
                </View>

                {/* Content & Signatures */}
                <View className="gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
                  <Text className="text-xs font-extrabold uppercase text-brand-muted">
                    Template Content & Signatures
                  </Text>
                  {(
                    [
                      ['Institute Name', 'instituteName'],
                      ['Subtitle', 'subtitle'],
                      ['Body Text', 'bodyTemplate'],
                      ['Seal Text', 'sealText'],
                      ['Director Name', 'directorName'],
                      ['Director Title', 'directorTitle'],
                      [
                        'Director Signature URL (HTTPS)',
                        'directorSignatureUrl',
                      ],
                      ['Faculty Name', 'facultyName'],
                      ['Faculty Title', 'facultyTitle'],
                      ['Faculty Signature URL (HTTPS)', 'facultySignatureUrl'],
                    ] as const
                  ).map(([label, key]) => (
                    <View key={key}>
                      <Text className="mb-1 text-[11px] font-bold text-slate-600">
                        {label}
                      </Text>
                      <TextInput
                        value={config[key]}
                        onChangeText={(v) =>
                          setConfig((c) => ({ ...c, [key]: v }))
                        }
                        autoCapitalize={
                          key.includes('Url') ? 'none' : 'sentences'
                        }
                        className="rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-semibold text-brand-ink"
                      />
                    </View>
                  ))}

                  <Pressable
                    disabled={saving}
                    onPress={() => void handleSaveDesign()}
                    className="mt-2 flex-row items-center justify-center gap-1.5 rounded-2xl bg-brand-crimson py-3.5"
                  >
                    <Save color="#FFFFFF" size={14} />
                    <Text className="text-xs font-extrabold uppercase text-white">
                      {saving ? 'Saving...' : 'Save Design Globally'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        </ScrollView>
      )}
    </ResponsiveShell>
  );
}
