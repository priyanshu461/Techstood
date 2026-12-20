import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export type CertificateThemeId = 'royal_navy' | 'crimson_gold' | 'emerald_prestige';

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
}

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
};

const CERT_CONFIG_CACHE_KEY = 'techstood_cert_template_v1';
const CERT_TAG_RE = /\[CERT_CFG\]([\s\S]*?)\[\/CERT_CFG\]/i;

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
  await AsyncStorage.setItem(CERT_CONFIG_CACHE_KEY, JSON.stringify(config)).catch(
    () => undefined,
  );
};

export const loadCertConfigLocal =
  async (): Promise<CertificateTemplateConfig | null> => {
    try {
      const raw = await AsyncStorage.getItem(CERT_CONFIG_CACHE_KEY);
      if (!raw) return null;
      return {
        ...DEFAULT_CERTIFICATE_CONFIG,
        ...(JSON.parse(raw) as Partial<CertificateTemplateConfig>),
      };
    } catch {
      return null;
    }
  };

const escapeHtml = (input: string): string =>
  input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export interface RenderCertificateParams {
  config: CertificateTemplateConfig;
  studentName: string;
  courseTitle: string;
  testTitle: string;
  scorePercent: number;
  issueDate: string;
  certificateId: string;
}

export const buildCertificateHtml = (p: RenderCertificateParams): string => {
  const theme = CERTIFICATE_THEMES[p.config.theme] ?? CERTIFICATE_THEMES.royal_navy;
  const student = escapeHtml(p.studentName || 'Learner');
  const course = escapeHtml(p.courseTitle || 'TechStood Course');
  const test = escapeHtml(p.testTitle || 'Certification Exam');
  const inst = escapeHtml(p.config.instituteName);
  const sub = escapeHtml(p.config.subtitle);
  const body = escapeHtml(p.config.bodyTemplate);
  const seal = escapeHtml(p.config.sealText);
  const dirName = escapeHtml(p.config.directorName);
  const dirTitle = escapeHtml(p.config.directorTitle);
  const facName = escapeHtml(p.config.facultyName);
  const facTitle = escapeHtml(p.config.facultyTitle);
  const certId = escapeHtml(p.certificateId);
  const pct = Math.max(0, Math.min(100, Math.round(p.scorePercent)));

  const dirSigHtml = p.config.directorSignatureUrl
    ? `<img src="${escapeHtml(p.config.directorSignatureUrl)}" style="height:44px;object-fit:contain;margin-bottom:4px;" />`
    : `<div style="height:36px;font-family:Georgia,serif;font-style:italic;font-size:22px;color:${theme.primary};line-height:36px;">${dirName}</div>`;

  const facSigHtml = p.config.facultySignatureUrl
    ? `<img src="${escapeHtml(p.config.facultySignatureUrl)}" style="height:44px;object-fit:contain;margin-bottom:4px;" />`
    : `<div style="height:36px;font-family:Georgia,serif;font-style:italic;font-size:22px;color:${theme.primary};line-height:36px;">${facName}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Certificate ${certId}</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  body { margin:0; padding:24px; background:#e2e8f0; display:flex; justify-content:center; align-items:center; min-height:100vh; font-family:Georgia, "Times New Roman", serif; }
  .sheet { width:1000px; min-height:680px; background:${theme.bg}; border:14px solid ${theme.primary}; padding:14px; box-sizing:border-box; box-shadow:0 24px 60px rgba(15,23,42,.2); }
  .inner { border:3px double ${theme.accent}; padding:42px 52px; height:100%; box-sizing:border-box; text-align:center; position:relative; }
  .inst { font-family:-apple-system,Segoe UI,sans-serif; font-size:15px; font-weight:800; letter-spacing:4px; color:${theme.primary}; text-transform:uppercase; }
  .sub { font-family:-apple-system,Segoe UI,sans-serif; font-size:11px; letter-spacing:3px; color:${theme.accent}; font-weight:800; margin-top:8px; }
  .present { font-size:16px; color:#475569; margin-top:34px; font-style:italic; }
  .name { font-size:48px; color:${theme.primary}; font-weight:700; margin:14px 0 8px; border-bottom:2px solid ${theme.accent}; display:inline-block; padding:0 36px 8px; }
  .desc { font-family:-apple-system,Segoe UI,sans-serif; font-size:15px; color:#334155; max-width:680px; margin:22px auto 12px; line-height:1.6; }
  .course { font-size:26px; font-weight:700; color:${theme.primary}; margin:8px 0; }
  .score { display:inline-block; margin-top:10px; background:${theme.primary}; color:#fff; font-family:-apple-system,Segoe UI,sans-serif; font-size:12px; font-weight:800; padding:6px 18px; border-radius:999px; letter-spacing:1px; }
  .sigs { display:flex; justify-content:space-between; align-items:flex-end; margin-top:56px; padding:0 16px; }
  .sig-col { width:220px; }
  .sig-line { border-top:1.5px solid #94a3b8; margin-top:6px; padding-top:6px; font-family:-apple-system,Segoe UI,sans-serif; }
  .sig-name { font-size:13px; font-weight:800; color:${theme.primary}; }
  .sig-title { font-size:11px; color:#64748b; }
  .seal { width:92px; height:92px; border-radius:50%; border:3px double ${theme.accent}; background:#fff; display:flex; flex-direction:column; align-items:center; justify-content:center; font-family:-apple-system,Segoe UI,sans-serif; font-size:9px; font-weight:900; color:${theme.accent}; letter-spacing:1px; text-align:center; padding:8px; box-sizing:border-box; }
  .meta { margin-top:28px; display:flex; justify-content:space-between; font-family:-apple-system,Segoe UI,sans-serif; font-size:11px; color:#64748b; border-top:1px solid #e2e8f0; padding-top:12px; }
  @media print { body { background:#fff; padding:0; } .sheet { box-shadow:none; width:100%; height:100vh; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="inner">
      <div class="inst">${inst}</div>
      <div class="sub">${sub}</div>
      <div class="present">This is proudly presented to</div>
      <div class="name">${student}</div>
      <div class="desc">${body}</div>
      <div class="course">${course}</div>
      <div class="score">${test} • SCORE: ${pct}%</div>
      <div class="sigs">
        <div class="sig-col">
          ${dirSigHtml}
          <div class="sig-line">
            <div class="sig-name">${dirName}</div>
            <div class="sig-title">${dirTitle}</div>
          </div>
        </div>
        <div class="seal">${seal}<br/><span style="font-size:16px;margin-top:2px;">★</span></div>
        <div class="sig-col">
          ${facSigHtml}
          <div class="sig-line">
            <div class="sig-name">${facName}</div>
            <div class="sig-title">${facTitle}</div>
          </div>
        </div>
      </div>
      <div class="meta">
        <span>Certificate ID: <strong>${certId}</strong></span>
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
    const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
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
