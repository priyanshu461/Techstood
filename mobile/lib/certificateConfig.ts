import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export type CertificateThemeId =
  | 'royal_navy'
  | 'crimson_gold'
  | 'emerald_prestige';

export interface RhsLogoItem {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  active: boolean;
}

export interface CustomCertField {
  label: string;
  value: string;
}

export type CertPronouns = 'neutral' | 'he' | 'she' | 'they';

export interface IssuedCertificateRecord {
  id: string; // e.g. TS-INT-2026-001 or TS-CRS-2026-001
  type: 'course' | 'internship';
  studentId?: string;
  studentName: string;
  guardianName?: string;
  college?: string;
  email?: string;
  phone?: string;
  pronouns?: CertPronouns;
  courseId?: string;
  title: string; // Course name or Internship Role/Domain
  startDate?: string;
  endDate?: string;
  duration?: string;
  issueDate: string;
  projectTitle?: string;
  technologies?: string[];
  summary?: string;
  grade?: string;
  remarks?: string;
  customFields?: CustomCertField[];
  rhsLogoCode?: string; // matches RhsLogoItem.code or 'none'
  status: 'valid' | 'revoked';
  scorePercent?: number;
  directorName?: string;
  directorTitle?: string;
  directorSignatureUrl?: string;
  facultyName?: string;
  facultyTitle?: string;
  facultySignatureUrl?: string;
  createdAt: string;
}

export interface CertificateTemplateConfig {
  theme: CertificateThemeId;
  instituteName: string;
  subtitle: string;
  bodyTemplate: string;
  sealText: string;
  directorName: string;
  directorTitle: string;
  directorSignatureUrl: string;
  facultyName: string;
  facultyTitle: string;
  facultySignatureUrl: string;
  logoUrl: string;
  rhsLogos: RhsLogoItem[];
}

export const DEFAULT_RHS_LOGOS: RhsLogoItem[] = [
  {
    id: 'rhs_iso',
    code: 'ISO',
    title: 'ISO 9001:2015',
    subtitle: 'Quality Certified',
    imageUrl: '',
    active: true,
  },
  {
    id: 'rhs_msme',
    code: 'MSME',
    title: 'MSME Registered',
    subtitle: 'Govt. of India',
    imageUrl: '',
    active: true,
  },
  {
    id: 'rhs_skill',
    code: 'SKILL',
    title: 'Skill India',
    subtitle: 'Training Partner',
    imageUrl: '',
    active: true,
  },
];

export const CERTIFICATE_THEMES: Record<
  CertificateThemeId,
  { label: string; primary: string; accent: string; bg: string; border: string }
> = {
  royal_navy: {
    label: 'Royal Navy & Gold',
    primary: '#0F172A',
    accent: '#C69214',
    bg: '#FFFCF5',
    border: '#1E293B',
  },
  crimson_gold: {
    label: 'Crimson Heritage',
    primary: '#991B1B',
    accent: '#D97706',
    bg: '#FFFBF7',
    border: '#7F1D1D',
  },
  emerald_prestige: {
    label: 'Emerald Prestige',
    primary: '#064E3B',
    accent: '#B45309',
    bg: '#F8FFFB',
    border: '#065F46',
  },
};

export const DEFAULT_CERTIFICATE_CONFIG: CertificateTemplateConfig = {
  theme: 'royal_navy',
  instituteName: 'TECHSTOOD INSTITUTE',
  subtitle: 'CERTIFICATE OF EXCELLENCE & COMPLETION',
  bodyTemplate:
    'has successfully completed the batch curriculum and passed the official Certification Test for',
  sealText: 'VERIFIED OFFICIAL',
  directorName: 'Director of Academics',
  directorTitle: 'TechStood Learning',
  directorSignatureUrl: '',
  facultyName: 'Lead Batch Faculty',
  facultyTitle: 'Course Mentor',
  facultySignatureUrl: '',
  logoUrl: '',
  rhsLogos: DEFAULT_RHS_LOGOS,
};

const CERT_CONFIG_CACHE_KEY = 'techstood_cert_template_v1';
const CERT_REGISTRY_CACHE_KEY = 'techstood_cert_registry_v1';
const CERT_TAG_RE = /\[CERT_CFG\]([\s\S]*?)\[\/CERT_CFG\]/i;

export const VERIFY_BASE_URL = 'https://techstood.onrender.com/verify/';

export const extractCertConfigFromSettings = (
  tagline?: string | null,
): CertificateTemplateConfig => {
  if (!tagline) return DEFAULT_CERTIFICATE_CONFIG;
  const match = tagline.match(CERT_TAG_RE);
  if (!match?.[1]) return DEFAULT_CERTIFICATE_CONFIG;
  try {
    const parsed = JSON.parse(match[1]) as Partial<CertificateTemplateConfig>;
    return {
      ...DEFAULT_CERTIFICATE_CONFIG,
      ...parsed,
      rhsLogos:
        Array.isArray(parsed.rhsLogos) && parsed.rhsLogos.length > 0
          ? parsed.rhsLogos
          : DEFAULT_RHS_LOGOS,
      theme:
        parsed.theme && parsed.theme in CERTIFICATE_THEMES
          ? parsed.theme
          : DEFAULT_CERTIFICATE_CONFIG.theme,
    };
  } catch {
    return DEFAULT_CERTIFICATE_CONFIG;
  }
};

export const stripCertConfigTag = (tagline?: string | null): string =>
  (tagline ?? '').replace(CERT_TAG_RE, '').trim();

export const embedCertConfigInTagline = (
  cleanTagline: string,
  config: CertificateTemplateConfig,
): string => {
  const base = stripCertConfigTag(cleanTagline);
  return `${base}\n[CERT_CFG]${JSON.stringify(config)}[/CERT_CFG]`.trim();
};

export const saveCertConfigLocal = async (
  config: CertificateTemplateConfig,
): Promise<void> => {
  await AsyncStorage.setItem(
    CERT_CONFIG_CACHE_KEY,
    JSON.stringify(config),
  ).catch(() => undefined);
};

export const loadCertConfigLocal =
  async (): Promise<CertificateTemplateConfig | null> => {
    try {
      const raw = await AsyncStorage.getItem(CERT_CONFIG_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<CertificateTemplateConfig>;
      return {
        ...DEFAULT_CERTIFICATE_CONFIG,
        ...parsed,
        rhsLogos:
          Array.isArray(parsed.rhsLogos) && parsed.rhsLogos.length > 0
            ? parsed.rhsLogos
            : DEFAULT_RHS_LOGOS,
      };
    } catch {
      return null;
    }
  };

export const saveCertRegistryLocal = async (
  records: IssuedCertificateRecord[],
): Promise<void> => {
  await AsyncStorage.setItem(
    CERT_REGISTRY_CACHE_KEY,
    JSON.stringify(records),
  ).catch(() => undefined);
};

export const loadCertRegistryLocal = async (): Promise<
  IssuedCertificateRecord[]
> => {
  try {
    const raw = await AsyncStorage.getItem(CERT_REGISTRY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as IssuedCertificateRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const generateCertificateId = (
  type: 'course' | 'internship',
  existingCount = 0,
): string => {
  const year = new Date().getFullYear();
  const prefix = type === 'internship' ? 'TS-INT' : 'TS-CRS';
  const seq = String(existingCount + 1).padStart(3, '0');
  const rand = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `${prefix}-${year}-${seq}${rand}`;
};

const escapeHtml = (input: string): string =>
  input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const getPronounWords = (pronouns?: CertPronouns) => {
  if (pronouns === 'he') return { subj: 'he', obj: 'his' };
  if (pronouns === 'she') return { subj: 'she', obj: 'her' };
  return { subj: 'they', obj: 'their' };
};

export interface RenderCertificateParams {
  config: CertificateTemplateConfig;
  studentName: string;
  courseTitle: string;
  testTitle: string;
  scorePercent?: number;
  issueDate: string;
  certificateId: string;
  type?: 'course' | 'internship';
  duration?: string;
  projectTitle?: string;
  technologies?: string[];
  summary?: string;
  grade?: string;
  pronouns?: CertPronouns;
  rhsLogoCode?: string;
  customFields?: CustomCertField[];
  directorName?: string;
  directorTitle?: string;
  directorSignatureUrl?: string;
  facultyName?: string;
  facultyTitle?: string;
  facultySignatureUrl?: string;
}

export const buildCertificateHtml = (p: RenderCertificateParams): string => {
  const theme =
    CERTIFICATE_THEMES[p.config.theme] ?? CERTIFICATE_THEMES.royal_navy;
  const student = escapeHtml(p.studentName || 'Learner');
  const course = escapeHtml(p.courseTitle || 'TechStood Program');
  const test = escapeHtml(p.testTitle || 'Certification Exam');
  const inst = escapeHtml(p.config.instituteName);
  const sub =
    p.type === 'internship'
      ? 'INTERNSHIP CERTIFICATE OF COMPLETION'
      : escapeHtml(p.config.subtitle);
  const pn = getPronounWords(p.pronouns);
  const body =
    p.type === 'internship'
      ? `has successfully completed the Internship Program in`
      : escapeHtml(p.config.bodyTemplate);
  const seal = escapeHtml(p.config.sealText);
  const dirName = escapeHtml(p.directorName || p.config.directorName);
  const dirTitle = escapeHtml(p.directorTitle || p.config.directorTitle);
  const dirSigUrl = p.directorSignatureUrl ?? p.config.directorSignatureUrl;
  const facName = escapeHtml(p.facultyName || p.config.facultyName);
  const facTitle = escapeHtml(p.facultyTitle || p.config.facultyTitle);
  const facSigUrl = p.facultySignatureUrl ?? p.config.facultySignatureUrl;
  const certId = escapeHtml(p.certificateId);
  const verifyUrl = `${VERIFY_BASE_URL}${encodeURIComponent(p.certificateId)}`;
  const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(verifyUrl)}`;

  const selectedRhs =
    p.rhsLogoCode && p.rhsLogoCode !== 'none'
      ? p.config.rhsLogos.find(
          (l) => l.code === p.rhsLogoCode && l.active !== false,
        )
      : p.config.rhsLogos.find((l) => l.active !== false);

  const rhsHtml =
    selectedRhs && p.rhsLogoCode !== 'none'
      ? selectedRhs.imageUrl
        ? `<img src="${escapeHtml(selectedRhs.imageUrl)}" style="height:46px;object-fit:contain;" />`
        : `<div style="border:1.5px solid ${theme.accent};border-radius:10px;padding:6px 10px;text-align:center;font-family:-apple-system,Segoe UI,sans-serif;">
            <div style="font-size:11px;font-weight:900;color:${theme.primary};">${escapeHtml(selectedRhs.title)}</div>
            <div style="font-size:8px;color:#64748b;">${escapeHtml(selectedRhs.subtitle)}</div>
           </div>`
      : '';

  const dirSigHtml = dirSigUrl
    ? `<img src="${escapeHtml(dirSigUrl)}" style="height:42px;object-fit:contain;margin-bottom:4px;" />`
    : `<div style="height:36px;font-family:Georgia,serif;font-style:italic;font-size:21px;color:${theme.primary};line-height:36px;">${dirName}</div>`;

  const facSigHtml = facSigUrl
    ? `<img src="${escapeHtml(facSigUrl)}" style="height:42px;object-fit:contain;margin-bottom:4px;" />`
    : `<div style="height:36px;font-family:Georgia,serif;font-style:italic;font-size:21px;color:${theme.primary};line-height:36px;">${facName}</div>`;

  const sideFactsHtml =
    p.type === 'internship'
      ? `<div style="width:190px;text-align:left;border-right:1.5px solid #e2e8f0;padding-right:18px;font-family:-apple-system,Segoe UI,sans-serif;flex-shrink:0;">
          ${p.duration ? `<div style="margin-bottom:12px;"><div style="font-size:9px;font-weight:800;color:${theme.accent};text-transform:uppercase;">Duration</div><div style="font-size:11px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(p.duration)}</div></div>` : ''}
          <div style="margin-bottom:12px;"><div style="font-size:9px;font-weight:800;color:${theme.accent};text-transform:uppercase;">Domain</div><div style="font-size:11px;font-weight:700;color:#0f172a;margin-top:2px;">${course}</div></div>
          ${p.technologies && p.technologies.length > 0 ? `<div style="margin-bottom:12px;"><div style="font-size:9px;font-weight:800;color:${theme.accent};text-transform:uppercase;">Technologies</div><div style="font-size:10px;color:#334155;margin-top:2px;line-height:1.4;">${escapeHtml(p.technologies.join(', '))}</div></div>` : ''}
          ${p.projectTitle ? `<div style="margin-bottom:12px;"><div style="font-size:9px;font-weight:800;color:${theme.accent};text-transform:uppercase;">Project</div><div style="font-size:11px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(p.projectTitle)}</div></div>` : ''}
          ${p.grade ? `<div style="margin-bottom:12px;"><div style="font-size:9px;font-weight:800;color:${theme.accent};text-transform:uppercase;">Grade</div><div style="font-size:11px;font-weight:800;color:${theme.primary};margin-top:2px;">${escapeHtml(p.grade)}</div></div>` : ''}
          <div style="margin-top:16px;text-align:center;">
            <img src="${qrImgUrl}" style="width:76px;height:76px;border:1px solid #cbd5e1;padding:3px;background:#fff;border-radius:6px;" />
            <div style="font-size:8px;font-weight:700;color:#475569;margin-top:4px;">Scan to Verify</div>
          </div>
         </div>`
      : '';

  const customLine =
    p.customFields && p.customFields.length > 0
      ? `<div style="margin-top:8px;font-family:-apple-system,Segoe UI,sans-serif;font-size:10px;color:#475569;">${p.customFields
          .filter((f) => f.label && f.value)
          .map(
            (f) =>
              `<span style="margin:0 8px;"><strong>${escapeHtml(f.label)}:</strong> ${escapeHtml(f.value)}</span>`,
          )
          .join('')}</div>`
      : '';

  const scoreBadge =
    typeof p.scorePercent === 'number' && p.type !== 'internship'
      ? `<div class="score">${test} • SCORE: ${Math.max(0, Math.min(100, Math.round(p.scorePercent)))}%</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Certificate ${certId}</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  body { margin:0; padding:24px; background:#e2e8f0; display:flex; justify-content:center; align-items:center; min-height:100vh; font-family:Georgia, "Times New Roman", serif; }
  .sheet { width:1040px; min-height:690px; background:${theme.bg}; border:14px solid ${theme.primary}; padding:14px; box-sizing:border-box; box-shadow:0 24px 60px rgba(15,23,42,.22); }
  .inner { border:3px double ${theme.accent}; padding:30px 40px; height:100%; box-sizing:border-box; position:relative; }
  .topbar { display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; }
  .inst { font-family:-apple-system,Segoe UI,sans-serif; font-size:15px; font-weight:900; letter-spacing:3px; color:${theme.primary}; text-transform:uppercase; }
  .layout { display:flex; gap:24px; align-items:stretch; }
  .main { flex:1; text-align:center; }
  .sub { font-family:-apple-system,Segoe UI,sans-serif; font-size:12px; letter-spacing:3px; color:${theme.accent}; font-weight:800; margin-top:4px; }
  .present { font-size:15px; color:#475569; margin-top:20px; font-style:italic; }
  .name { font-size:46px; color:${theme.primary}; font-weight:700; margin:10px 0 8px; border-bottom:2px solid ${theme.accent}; display:inline-block; padding:0 32px 6px; }
  .desc { font-family:-apple-system,Segoe UI,sans-serif; font-size:13px; color:#334155; max-width:600px; margin:14px auto 8px; line-height:1.55; }
  .course { font-size:25px; font-weight:700; color:${theme.primary}; margin:6px 0; }
  .summary { font-family:-apple-system,Segoe UI,sans-serif; font-size:11px; color:#475569; max-width:560px; margin:10px auto 0; line-height:1.5; }
  .score { display:inline-block; margin-top:10px; background:${theme.primary}; color:#fff; font-family:-apple-system,Segoe UI,sans-serif; font-size:11px; font-weight:800; padding:6px 16px; border-radius:999px; letter-spacing:1px; }
  .sigs { display:flex; justify-content:space-between; align-items:flex-end; margin-top:36px; padding:0 12px; gap:16px; }
  .sig-col { width:200px; text-align:center; }
  .sig-line { border-top:1.5px solid #94a3b8; margin-top:6px; padding-top:6px; font-family:-apple-system,Segoe UI,sans-serif; }
  .sig-name { font-size:12px; font-weight:800; color:${theme.primary}; }
  .sig-title { font-size:10px; color:#64748b; }
  .seal { width:84px; height:84px; border-radius:50%; border:3px double ${theme.accent}; background:#fff; display:flex; flex-direction:column; align-items:center; justify-content:center; font-family:-apple-system,Segoe UI,sans-serif; font-size:8px; font-weight:900; color:${theme.accent}; letter-spacing:1px; text-align:center; padding:6px; box-sizing:border-box; }
  .meta { margin-top:22px; display:flex; justify-content:space-between; align-items:center; font-family:-apple-system,Segoe UI,sans-serif; font-size:10px; color:#64748b; border-top:1px solid #e2e8f0; padding-top:10px; }
  @media print { body { background:#fff; padding:0; } .sheet { box-shadow:none; width:100%; height:100vh; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="inner">
      <div class="topbar">
        <div class="inst">${inst}</div>
        ${rhsHtml}
      </div>
      <div class="layout">
        ${sideFactsHtml}
        <div class="main">
          <div class="sub">${sub}</div>
          <div class="present">This is proudly presented to</div>
          <div class="name">${student}</div>
          <div class="desc">${body}</div>
          <div class="course">${course}</div>
          ${p.summary ? `<div class="summary">${escapeHtml(p.summary)}</div>` : p.type === 'internship' ? `<div class="summary">During the internship period, ${pn.subj} demonstrated strong dedication, technical competence, and professionalism. We wish ${pn.obj === 'his' ? 'him' : pn.obj === 'her' ? 'her' : 'them'} great success in future endeavors.</div>` : ''}
          ${scoreBadge}
          ${customLine}
          <div class="sigs">
            <div class="sig-col">
              ${dirSigHtml}
              <div class="sig-line">
                <div class="sig-name">${dirName}</div>
                <div class="sig-title">${dirTitle}</div>
              </div>
            </div>
            <div class="seal">${seal}<br/><span style="font-size:15px;margin-top:2px;">★</span></div>
            <div class="sig-col">
              ${facSigHtml}
              <div class="sig-line">
                <div class="sig-name">${facName}</div>
                <div class="sig-title">${facTitle}</div>
              </div>
            </div>
          </div>
        </div>
        ${p.type !== 'internship' ? `<div style="width:94px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;font-family:-apple-system,Segoe UI,sans-serif;">
          <img src="${qrImgUrl}" style="width:74px;height:74px;border:1px solid #cbd5e1;padding:3px;background:#fff;border-radius:6px;" />
          <div style="font-size:8px;font-weight:700;color:#475569;margin-top:4px;text-align:center;">Scan to Verify</div>
        </div>` : ''}
      </div>
      <div class="meta">
        <span>Certificate ID: <strong>${certId}</strong></span>
        <span>Verify: ${escapeHtml(verifyUrl)}</span>
        <span>Issued on: <strong>${escapeHtml(p.issueDate)}</strong></span>
      </div>
    </div>
  </div>
</body>
</html>`;
};

export const downloadOrShareCertificate = async (
  params: RenderCertificateParams,
): Promise<void> => {
  const html = buildCertificateHtml(params);
  const safeId = params.certificateId.replace(/[^a-zA-Z0-9_-]/g, '_');

  if (Platform.OS === 'web') {
    const win =
      typeof window !== 'undefined' ? window.open('', '_blank') : null;
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      setTimeout(() => win.print(), 350);
      return;
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TechStood_Certificate_${safeId}.html`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const fileUri = `${FileSystem.cacheDirectory ?? FileSystem.documentDirectory}TechStood_Certificate_${safeId}.html`;
  await FileSystem.writeAsStringAsync(fileUri, html, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/html',
      dialogTitle: `Download Certificate ${params.certificateId}`,
    });
  }
};
